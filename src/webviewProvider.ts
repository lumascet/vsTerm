import * as vscode from 'vscode';
import { SerialManager } from './serialManager';
import { formatBytes, parseInput, resolveNewline, apply8BitMask, Format } from './dataFormatter';
import { AnsiParser } from './ansiParser';

interface Session {
    id: string;
    serial: SerialManager;
    ansiParser: AnsiParser;
    lastConfig: any;
    autoReconnect: boolean;
    userDisconnected: boolean;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    name: string;
}

let nextSessionId = 1;

export class VsTermViewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'vsterm.mainView';
    private view?: vscode.WebviewView;
    private sessions: Map<string, Session> = new Map();

    constructor(
        private readonly extensionUri: vscode.Uri,
        _serial: SerialManager // kept for compat, not used directly anymore
    ) {}

    resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ): void {
        this.view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')]
        };

        webviewView.webview.html = this.getHtml(webviewView.webview);

        webviewView.webview.onDidReceiveMessage(async (msg) => {
            const sid = msg.sessionId as string | undefined;
            switch (msg.command) {
                case 'createSession':
                    this.createSession(msg.name);
                    break;
                case 'closeSession':
                    if (sid) { await this.closeSession(sid); }
                    break;
                case 'renameSession':
                    if (sid) { this.renameSession(sid, msg.name); }
                    break;
                case 'listPorts':
                    await this.handleListPorts(sid);
                    break;
                case 'connect':
                    if (sid) { await this.handleConnect(sid, msg.config); }
                    break;
                case 'disconnect':
                    if (sid) { await this.handleDisconnect(sid); }
                    break;
                case 'send':
                    if (sid) { this.handleSend(sid, msg.text, msg.format, msg.newline); }
                    break;
                case 'setDTR':
                    if (sid) { this.getSession(sid)?.serial.setDTR(msg.state); }
                    break;
                case 'setRTS':
                    if (sid) { this.getSession(sid)?.serial.setRTS(msg.state); }
                    break;
                case 'resetCounters':
                    if (sid) { this.getSession(sid)?.serial.resetCounters(); }
                    break;
                case 'saveLog':
                    await this.handleSaveLog(msg.content);
                    break;
                case 'exportSequences':
                    await this.handleExportSequences(msg.sequences);
                    break;
                case 'importSequences':
                    await this.handleImportSequences();
                    break;
                case 'getConfig':
                    this.sendConfig(sid);
                    break;
                case 'autoDetectBaud':
                    if (sid) { await this.handleAutoDetectBaud(sid, msg.port); }
                    break;
            }
        });
    }

    private createSession(name?: string): Session {
        const id = 'session-' + (nextSessionId++);
        const serial = new SerialManager();
        const session: Session = {
            id,
            serial,
            ansiParser: new AnsiParser(),
            lastConfig: null,
            autoReconnect: false,
            userDisconnected: false,
            reconnectTimer: null,
            name: name || `Session ${nextSessionId - 1}`
        };
        this.sessions.set(id, session);
        this.setupSessionListeners(session);
        this.postMessage({ command: 'sessionCreated', sessionId: id, name: session.name });
        return session;
    }

    private async closeSession(id: string): Promise<void> {
        const session = this.sessions.get(id);
        if (!session) { return; }
        this.clearSessionReconnect(session);
        if (session.serial.isConnected()) {
            await session.serial.disconnect();
        }
        this.sessions.delete(id);
        this.postMessage({ command: 'sessionClosed', sessionId: id });
    }

    private renameSession(id: string, name: string): void {
        const session = this.sessions.get(id);
        if (session) {
            session.name = name;
        }
    }

    private getSession(id: string): Session | undefined {
        return this.sessions.get(id);
    }

    private setupSessionListeners(session: Session): void {
        const { id, serial, ansiParser } = session;

        serial.on('data', (data: Buffer, direction: 'rx' | 'tx') => {
            this.postMessage({
                command: 'data',
                sessionId: id,
                direction,
                raw: Array.from(data),
                timestamp: Date.now()
            });
        });

        serial.on('connected', (port: string, baud: number) => {
            ansiParser.reset();
            this.postMessage({ command: 'connected', sessionId: id, port, baud });
        });

        serial.on('disconnected', () => {
            this.postMessage({ command: 'disconnected', sessionId: id });
            if (session.autoReconnect && !session.userDisconnected && session.lastConfig) {
                this.scheduleReconnect(session);
            }
            session.userDisconnected = false;
        });

        serial.on('error', (message: string) => {
            this.postMessage({ command: 'error', sessionId: id, message });
        });

        serial.on('lineStatus', (status: any) => {
            this.postMessage({ command: 'lineStatus', sessionId: id, status });
        });

        serial.on('counters', (rx: number, tx: number) => {
            this.postMessage({ command: 'counters', sessionId: id, rx, tx });
        });
    }

    private async handleListPorts(sid?: string): Promise<void> {
        try {
            // Use any session's serial or create a temporary one
            const anySerial = this.sessions.values().next().value?.serial ?? new SerialManager();
            const ports = await anySerial.listPorts();
            this.postMessage({ command: 'portList', sessionId: sid, ports });
        } catch (e: any) {
            this.postMessage({ command: 'error', sessionId: sid, message: e.message });
        }
    }

    private async handleConnect(sid: string, config: any): Promise<void> {
        const session = this.getSession(sid);
        if (!session) { return; }
        session.autoReconnect = !!config.autoReconnect;
        session.userDisconnected = false;
        this.clearSessionReconnect(session);
        const serialConfig = {
            path: config.port,
            baudRate: parseInt(config.baudRate),
            dataBits: parseInt(config.dataBits) as 5 | 6 | 7 | 8,
            stopBits: parseFloat(config.stopBits) as 1 | 1.5 | 2,
            parity: config.parity,
            rtscts: config.flowControl === 'RTS/CTS',
            xon: config.flowControl === 'XON/XOFF',
            xoff: config.flowControl === 'XON/XOFF',
            dtr: config.dtr,
            rts: config.rts
        };
        session.lastConfig = serialConfig;
        try {
            await session.serial.connect(serialConfig);
        } catch (e: any) {
            this.postMessage({ command: 'error', sessionId: sid, message: e.message });
        }
    }

    private async handleAutoDetectBaud(sid: string, port: string): Promise<void> {
        const session = this.getSession(sid);
        if (!session) { return; }
        if (!port) {
            this.postMessage({ command: 'error', sessionId: sid, message: 'Select a port first' });
            return;
        }
        this.postMessage({ command: 'autoDetectStart', sessionId: sid });
        try {
            const rate = await session.serial.autoDetectBaudRate(port);
            this.postMessage({ command: 'autoDetectResult', sessionId: sid, baudRate: rate });
        } catch (e: any) {
            this.postMessage({ command: 'autoDetectResult', sessionId: sid, baudRate: null, error: e.message });
        }
    }

    private async handleDisconnect(sid: string): Promise<void> {
        const session = this.getSession(sid);
        if (!session) { return; }
        session.userDisconnected = true;
        this.clearSessionReconnect(session);
        await session.serial.disconnect();
    }

    private scheduleReconnect(session: Session): void {
        this.clearSessionReconnect(session);
        this.postMessage({ command: 'error', sessionId: session.id, message: 'Connection lost. Reconnecting in 2s...' });
        session.reconnectTimer = setTimeout(async () => {
            if (!session.lastConfig || !session.autoReconnect) { return; }
            try {
                await session.serial.connect(session.lastConfig);
            } catch {
                this.scheduleReconnect(session);
            }
        }, 2000);
    }

    private clearSessionReconnect(session: Session): void {
        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }
    }

    private handleSend(sid: string, text: string, format: Format, newline: string): void {
        const session = this.getSession(sid);
        if (!session) { return; }
        let data = parseInput(text, format);
        const nl = resolveNewline(newline);
        if (nl.length > 0) {
            data = Buffer.concat([data, nl]);
        }
        session.serial.send(data);
    }

    private async handleSaveLog(content: string): Promise<void> {
        const uri = await vscode.window.showSaveDialog({
            filters: { 'Log files': ['log', 'txt'], 'All files': ['*'] },
            defaultUri: vscode.Uri.file(`vsterm-${Date.now()}.log`)
        });
        if (uri) {
            await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf-8'));
            vscode.window.showInformationMessage(`Log saved to ${uri.fsPath}`);
        }
    }

    private async handleExportSequences(sequences: any[]): Promise<void> {
        const uri = await vscode.window.showSaveDialog({
            filters: { 'JSON files': ['json'], 'All files': ['*'] },
            defaultUri: vscode.Uri.file('vsterm-sequences.json')
        });
        if (uri) {
            await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(sequences, null, 2), 'utf-8'));
            vscode.window.showInformationMessage(`Sequences exported to ${uri.fsPath}`);
        }
    }

    private async handleImportSequences(): Promise<void> {
        const uris = await vscode.window.showOpenDialog({
            filters: { 'JSON files': ['json'], 'All files': ['*'] },
            canSelectMany: false
        });
        if (uris && uris.length > 0) {
            const data = await vscode.workspace.fs.readFile(uris[0]);
            try {
                const parsed = JSON.parse(Buffer.from(data).toString('utf-8'));
                if (Array.isArray(parsed)) {
                    this.postMessage({ command: 'importedSequences', sequences: parsed });
                } else {
                    vscode.window.showErrorMessage('Invalid sequences file: expected a JSON array.');
                }
            } catch {
                vscode.window.showErrorMessage('Failed to parse sequences file.');
            }
        }
    }

    private sendConfig(sid?: string): void {
        const cfg = vscode.workspace.getConfiguration('vsterm');
        this.postMessage({
            command: 'config',
            sessionId: sid,
            defaultBaudRate: cfg.get('defaultBaudRate', 115200),
            defaultNewline: cfg.get('defaultNewline', '\\r\\n'),
            fontFamily: cfg.get('fontFamily', ''),
            fontSize: cfg.get('fontSize', 0),
            timestampFormat: cfg.get('timestampFormat', 'HH:mm:ss.SSS')
        });
    }

    private postMessage(msg: any): void {
        this.view?.webview.postMessage(msg);
    }

    disposeAllSessions(): void {
        for (const session of this.sessions.values()) {
            this.clearSessionReconnect(session);
            if (session.serial.isConnected()) {
                session.serial.disconnect();
            }
        }
        this.sessions.clear();
    }

    private getHtml(webview: vscode.Webview): string {
        const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'main.css'));
        const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'main.js'));
        const nonce = getNonce();

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};" />
<link rel="stylesheet" href="${cssUri}" />
</head>
<body>
<div class="terminal-view">
  <!-- ====== SESSION TAB BAR ====== -->
  <div class="session-tabs">
    <div id="sessionTabList" class="session-tab-list"></div>
    <button id="addSessionBtn" class="session-tab-add" title="New session">+</button>
  </div>

  <!-- ====== SIDEBAR (Connection + Sequences) ====== -->
  <div class="session-body">
  <aside id="sidebar" class="sidebar">
    <div class="sidebar-tabs">
      <button class="sidebar-tab active" data-tab="connection">Connection</button>
      <button class="sidebar-tab" data-tab="sequences">Sequences</button>
    </div>
    <!-- Connection tab -->
    <div id="tab-connection" class="sidebar-tab-content">
      <div class="form-group">
        <label>Port</label>
        <div class="row">
          <select id="portSelect"></select>
          <button id="refreshBtn" class="icon-btn" title="Refresh ports">&#x21BB;</button>
        </div>
      </div>
      <div class="form-group">
        <label>Baud Rate</label>
        <div class="row">
        <select id="baudRate">
          <option>300</option><option>1200</option><option>2400</option><option>4800</option>
          <option>9600</option><option>14400</option><option>19200</option><option>28800</option>
          <option>38400</option><option>56000</option><option>57600</option>
          <option selected>115200</option><option>230400</option><option>460800</option>
          <option>921600</option><option>1000000</option>
        </select>
        <button id="autoDetectBtn" class="icon-btn" title="Auto-detect baud rate"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M6.5 1a5.5 5.5 0 014.38 8.82l3.65 3.65a.75.75 0 01-1.06 1.06l-3.65-3.65A5.5 5.5 0 116.5 1zm0 1.5a4 4 0 100 8 4 4 0 000-8z"/></svg></button>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group half">
          <label>Data Bits</label>
          <select id="dataBits">
            <option>5</option><option>6</option><option>7</option><option selected>8</option>
          </select>
        </div>
        <div class="form-group half">
          <label>Stop Bits</label>
          <select id="stopBits">
            <option selected>1</option><option>1.5</option><option>2</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group half">
          <label>Parity</label>
          <select id="parity">
            <option value="none" selected>None</option><option value="even">Even</option><option value="odd">Odd</option>
            <option value="mark">Mark</option><option value="space">Space</option>
          </select>
        </div>
        <div class="form-group half">
          <label>Flow Control</label>
          <select id="flowControl">
            <option selected>None</option><option>RTS/CTS</option><option>XON/XOFF</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>Signal Lines</label>
        <div class="row gap-8">
          <button id="dtrBtn" class="toggle-btn">DTR</button>
          <button id="rtsBtn" class="toggle-btn">RTS</button>
        </div>
      </div>
      <label class="checkbox-label"><input type="checkbox" id="autoReconnect"> Auto-reconnect</label>
      <button id="connectBtn" class="primary-btn">Connect</button>
      <button id="newSessionBtn" class="secondary-btn" title="Open a new session tab">+ New Session</button>
    </div>
    <!-- Sequences tab -->
    <div id="tab-sequences" class="sidebar-tab-content hidden">
      <div class="seq-toolbar">
        <button id="addSeqBtn" class="primary-btn small">+ Add</button>
        <button id="runAllSeqBtn" class="icon-btn" title="Run all sequences">&#9654;</button>
        <span style="flex:1"></span>
        <button id="importSeqBtn" class="icon-btn" title="Import sequences"><svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M1 14h14v1.5H1V14zm6-1.5L3 8h3V1h2v7h3l-4 4.5z"/></svg></button>
        <button id="exportSeqBtn" class="icon-btn" title="Export sequences"><svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M1 14h14v1.5H1V14zM7 1l4 4.5H8V13H6V5.5H3L7 1z"/></svg></button>
      </div>
      <div id="seqList" class="seq-list"></div>
      <!-- New sequence template (hidden, used when "+ Add" is clicked) -->
      <div id="seqNewEditor" class="seq-editor hidden">
        <div class="form-group">
          <label>Name</label>
          <input type="text" class="seq-ed-name" />
        </div>
        <div class="form-group">
          <label>Data</label>
          <input type="text" class="seq-ed-data seq-data-input" spellcheck="false" autocomplete="off" />
          <div class="seq-data-preview"></div>
        </div>
        <div class="form-row">
          <div class="form-group half">
            <label>Format</label>
            <select class="seq-ed-format">
              <option value="ASCII">ASCII</option>
              <option value="Hex">Hex</option>
              <option value="Decimal">Dec</option>
              <option value="Binary">Bin</option>
            </select>
          </div>
          <div class="form-group half">
            <label>Newline</label>
            <select class="seq-ed-newline">
              <option value="\\r\\n">CR+LF</option>
              <option value="\\n">LF</option>
              <option value="\\r">CR</option>
              <option value="none">None</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group half">
            <label>Delay (ms)</label>
            <input type="number" class="seq-ed-delay" value="0" min="0" />
          </div>
          <div class="form-group half">
            <label>Repeat</label>
            <input type="number" class="seq-ed-repeat" value="1" min="1" />
          </div>
        </div>
        <div class="row gap-8">
          <button class="seq-ed-save primary-btn small">Save</button>
          <button class="seq-ed-cancel icon-btn">Cancel</button>
        </div>
      </div>
    </div>
  </aside>

  <!-- ====== MAIN CONTENT ====== -->
  <div class="terminal-main">
    <!-- ====== TOOLBAR ====== -->
    <div class="terminal-toolbar">
      <!-- Sidebar toggle -->
      <button id="sidebarToggleBtn" class="icon-btn" title="Toggle sidebar"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1.5 1h13a.5.5 0 01.5.5v13a.5.5 0 01-.5.5h-13a.5.5 0 01-.5-.5v-13a.5.5 0 01.5-.5zM6 2v12M2 2h3v12H2z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></button>
      <span class="toolbar-separator"></span>
      <!-- View -->
      <select id="viewMode">
        <option value="combined">Combined</option>
        <option value="split">Split RX/TX</option>
        <option value="rx">RX Only</option>
        <option value="tx">TX Only</option>
      </select>
      <span class="toolbar-separator"></span>
      <!-- Data format -->
      <span class="toolbar-group">
        <span class="format-toggles">
          <button class="format-toggle active" data-format="ASCII">Text</button>
          <button class="format-toggle" data-format="Hex">Hex</button>
          <button class="format-toggle" data-format="Decimal">Dec</button>
          <button class="format-toggle" data-format="Binary">Bin</button>
          <button class="format-toggle" data-format="Sequences">Seq</button>
        </span>
        <select id="encoding" title="Text encoding">
          <option value="utf-8">UTF-8</option>
          <option value="ascii">ASCII</option>
        </select>
        <button class="format-toggle active" id="ansiColors">ANSI</button>
      </span>
      <span class="toolbar-separator"></span>
      <!-- Line handling -->
      <span class="toolbar-group">
        <label class="toolbar-label">LB:</label>
        <select id="lineBreak" title="Line break character">
          <option value="auto">Auto</option>
          <option value="lf">LF</option>
          <option value="crlf">CR+LF</option>
          <option value="cr">CR</option>
          <option value="none">None</option>
        </select>
        <span class="toolbar-group" title="Bytes per line (0 = no wrap)">
          <label class="toolbar-label">B/L</label>
          <input type="number" id="bytesPerLine" value="0" min="0" max="256" step="1" />
        </span>
      </span>
      <span class="toolbar-separator"></span>
      <!-- Display options -->
      <span class="toolbar-group">
        <button class="format-toggle active" id="autoScroll">Auto-scroll</button>
        <button class="format-toggle" id="showTimestamps">Time</button>
        <button class="format-toggle" id="showSpecialChars">&#x00B6;</button>
      </span>
      <span class="toolbar-separator"></span>
      <!-- Actions -->
      <span class="toolbar-group">
        <button class="format-toggle" id="saveLogCb" title="Persist log across sessions"><svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1a4 4 0 00-4 4v2H3v8h10V7h-1V5a4 4 0 00-4-4zm0 1.5A2.5 2.5 0 0110.5 5v2h-5V5A2.5 2.5 0 018 2.5z"/></svg></button>
        <button id="saveLogBtn" class="icon-btn" title="Export log to file"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M13.35 1.35l1.3 1.3A.5.5 0 0115 3v11.5a.5.5 0 01-.5.5h-13a.5.5 0 01-.5-.5v-13A.5.5 0 011.5 1H12a.5.5 0 01.35.15zM4 2v4h7V2H4zm0 6v6h8V8H4z"/></svg></button>
        <button id="clearBtn" class="icon-btn" title="Clear terminal"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M5 1.5A.5.5 0 015.5 1h5a.5.5 0 01.5.5V3h3v1H2V3h3V1.5zM3 5h10l-.7 9.1a1.5 1.5 0 01-1.5 1.4H5.2a1.5 1.5 0 01-1.5-1.4L3 5z"/></svg></button>
      </span>
    </div>

    <!-- ====== TERMINAL (combined / single) ====== -->
    <div id="terminalCombined" class="terminal-wrapper">
      <div id="splash" class="splash-screen">
        <svg viewBox="0 0 72 40" width="72" height="40" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <rect x="2" y="8" width="12" height="24" rx="2"/>
          <line x1="14" y1="16" x2="24" y2="16"/>
          <line x1="14" y1="24" x2="24" y2="24"/>
          <rect x="40" y="4" width="28" height="32" rx="4"/>
          <line x1="40" y1="16" x2="48" y2="16" opacity="0.6"/>
          <line x1="40" y1="24" x2="48" y2="24" opacity="0.6"/>
          <line x1="28" y1="20" x2="36" y2="20" stroke-dasharray="2 2" opacity="0.5"/>
        </svg>
        <div class="splash-title">Not Connected</div>
        <div class="splash-hint">Select a port and connect to start</div>
      </div>
      <div id="terminal" class="terminal"></div>
    </div>
    <!-- ====== TERMINAL (split RX/TX) ====== -->
    <div id="terminalSplit" class="terminal-split hidden">
      <div class="terminal-wrapper split-pane">
        <div class="split-label">RX</div>
        <div id="terminalRx" class="terminal"></div>
      </div>
      <div class="split-divider"></div>
      <div class="terminal-wrapper split-pane">
        <div class="split-label">TX</div>
        <div id="terminalTx" class="terminal"></div>
      </div>
    </div>
    <div class="input-bar">
      <select id="inputFormat">
        <option value="ASCII">ASCII</option>
        <option value="Hex">Hex</option>
        <option value="Decimal">Dec</option>
        <option value="Binary">Bin</option>
      </select>
      <input type="text" id="inputField" placeholder="Type here..." />
      <select id="newlineSelect">
        <option value="\\r\\n">CR+LF</option>
        <option value="\\n">LF</option>
        <option value="\\r">CR</option>
        <option value="\\0">NULL</option>
        <option value="none">None</option>
      </select>
      <button id="sendBtn" class="primary-btn small">Send</button>
    </div>
  </div>
  </div>
</div>

<!-- ====== STATUS BAR ====== -->
<div class="status-bar">
  <span id="statusConn" class="status-indicator disconnected">Disconnected</span>
  <span class="status-leds">
    <span class="led" id="ledCTS" title="CTS">CTS</span>
    <span class="led" id="ledDSR" title="DSR">DSR</span>
    <span class="led" id="ledDCD" title="DCD">DCD</span>
    <span class="led" id="ledRI" title="RI">RI</span>
  </span>
  <span class="status-counters">
    RX:<span id="rxCount">0</span> TX:<span id="txCount">0</span>
    <button id="resetCountersBtn" class="icon-btn tiny" title="Reset counters">&#x21BA;</button>
  </span>
</div>
<script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
    }
}

function getNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let nonce = '';
    for (let i = 0; i < 32; i++) {
        nonce += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return nonce;
}
