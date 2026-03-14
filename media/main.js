// @ts-check

/** @type {ReturnType<typeof acquireVsCodeApi>} */
const vscode = acquireVsCodeApi();

// ====== DOM refs ======
const $ = (/** @type {string} */ sel) => document.querySelector(sel);
const $$ = (/** @type {string} */ sel) => document.querySelectorAll(sel);

const portSelect = /** @type {HTMLSelectElement} */ ($('#portSelect'));
const refreshBtn = /** @type {HTMLButtonElement} */ ($('#refreshBtn'));
const baudRate = /** @type {HTMLSelectElement} */ ($('#baudRate'));
const dataBits = /** @type {HTMLSelectElement} */ ($('#dataBits'));
const stopBits = /** @type {HTMLSelectElement} */ ($('#stopBits'));
const parity = /** @type {HTMLSelectElement} */ ($('#parity'));
const flowControl = /** @type {HTMLSelectElement} */ ($('#flowControl'));
const dtrBtn = /** @type {HTMLButtonElement} */ ($('#dtrBtn'));
const rtsBtn = /** @type {HTMLButtonElement} */ ($('#rtsBtn'));
const autoReconnectCb = /** @type {HTMLInputElement} */ ($('#autoReconnect'));
const autoDetectBtn = /** @type {HTMLButtonElement} */ ($('#autoDetectBtn'));
const connectBtn = /** @type {HTMLButtonElement} */ ($('#connectBtn'));

const sidebarToggleBtn = /** @type {HTMLButtonElement} */ ($('#sidebarToggleBtn'));
const sidebar = /** @type {HTMLElement} */ ($('#sidebar'));
const splash = /** @type {HTMLDivElement} */ ($('#splash'));

const viewMode = /** @type {HTMLSelectElement} */ ($('#viewMode'));
const formatToggles = /** @type {NodeListOf<HTMLButtonElement>} */ ($$('.format-toggle[data-format]'));
const lineBreakSelect = /** @type {HTMLSelectElement} */ ($('#lineBreak'));
const bytesPerLineInput = /** @type {HTMLInputElement} */ ($('#bytesPerLine'));
const autoScroll = /** @type {HTMLButtonElement} */ ($('#autoScroll'));
const showTimestamps = /** @type {HTMLButtonElement} */ ($('#showTimestamps'));
const showSpecialChars = /** @type {HTMLButtonElement} */ ($('#showSpecialChars'));
const encodingSelect = /** @type {HTMLSelectElement} */ ($('#encoding'));
const ansiColorsCb = /** @type {HTMLButtonElement} */ ($('#ansiColors'));
const saveLogCb = /** @type {HTMLButtonElement} */ ($('#saveLogCb'));
const saveLogBtn = /** @type {HTMLButtonElement} */ ($('#saveLogBtn'));
const clearBtn = /** @type {HTMLButtonElement} */ ($('#clearBtn'));
const terminal = /** @type {HTMLDivElement} */ ($('#terminal'));
const terminalCombined = /** @type {HTMLDivElement} */ ($('#terminalCombined'));
const terminalSplit = /** @type {HTMLDivElement} */ ($('#terminalSplit'));
const terminalRx = /** @type {HTMLDivElement} */ ($('#terminalRx'));
const terminalTx = /** @type {HTMLDivElement} */ ($('#terminalTx'));

const inputFormat = /** @type {HTMLSelectElement} */ ($('#inputFormat'));
const inputField = /** @type {HTMLInputElement} */ ($('#inputField'));
const newlineSelect = /** @type {HTMLSelectElement} */ ($('#newlineSelect'));
const sendBtn = /** @type {HTMLButtonElement} */ ($('#sendBtn'));

const statusConn = /** @type {HTMLSpanElement} */ ($('#statusConn'));
const ledCTS = /** @type {HTMLSpanElement} */ ($('#ledCTS'));
const ledDSR = /** @type {HTMLSpanElement} */ ($('#ledDSR'));
const ledDCD = /** @type {HTMLSpanElement} */ ($('#ledDCD'));
const ledRI = /** @type {HTMLSpanElement} */ ($('#ledRI'));
const rxCount = /** @type {HTMLSpanElement} */ ($('#rxCount'));
const txCount = /** @type {HTMLSpanElement} */ ($('#txCount'));
const resetCountersBtn = /** @type {HTMLButtonElement} */ ($('#resetCountersBtn'));

const addSeqBtn = /** @type {HTMLButtonElement} */ ($('#addSeqBtn'));
const runAllSeqBtn = /** @type {HTMLButtonElement} */ ($('#runAllSeqBtn'));
const importSeqBtn = /** @type {HTMLButtonElement} */ ($('#importSeqBtn'));
const exportSeqBtn = /** @type {HTMLButtonElement} */ ($('#exportSeqBtn'));
const seqList = /** @type {HTMLDivElement} */ ($('#seqList'));
const seqNewEditor = /** @type {HTMLDivElement} */ ($('#seqNewEditor'));

const sessionTabList = /** @type {HTMLDivElement} */ ($('#sessionTabList'));
const addSessionBtn = /** @type {HTMLButtonElement} */ ($('#addSessionBtn'));
const newSessionBtn = /** @type {HTMLButtonElement} */ ($('#newSessionBtn'));

// ====== State ======
let isConnected = false;
let inputHistory = [];
let historyIndex = -1;
let sequences = [];
let editingSeqIndex = -1;
let asciiLineEl = null;      // current ASCII line div for buffering across chunks
let asciiLineDir = null;     // direction of current buffered line
let asciiCharsOnLine = 0;    // chars written to current line (for B/L wrapping)
let tblState = null;         // { rows, byteCount, direction } for table mode buffering
let dataHistory = [];        // stored raw data for re-rendering
let _isReRendering = false;
let _targetTerminal = terminal; // current output target (swapped for split mode)
// Split mode buffering state
let splitRxState = { asciiLineEl: null, asciiLineDir: null, asciiCharsOnLine: 0, tblState: null };
let splitTxState = { asciiLineEl: null, asciiLineDir: null, asciiCharsOnLine: 0, tblState: null };

// ====== Session tabs ======
const sessions = new Map();
let activeSessionId = null;

// ====== Frontend ANSI Parser ======
const ANSI_FG_16 = {
    30: '#000000', 31: '#cd3131', 32: '#0dbc79', 33: '#e5e510',
    34: '#2472c8', 35: '#bc3fbc', 36: '#11a8cd', 37: '#e5e5e5',
    90: '#666666', 91: '#f14c4c', 92: '#23d18b', 93: '#f5f543',
    94: '#3b8eea', 95: '#d670d6', 96: '#29b8db', 97: '#ffffff'
};
const ANSI_BG_16 = {
    40: '#000000', 41: '#cd3131', 42: '#0dbc79', 43: '#e5e510',
    44: '#2472c8', 45: '#bc3fbc', 46: '#11a8cd', 47: '#e5e5e5',
    100: '#666666', 101: '#f14c4c', 102: '#23d18b', 103: '#f5f543',
    104: '#3b8eea', 105: '#d670d6', 106: '#29b8db', 107: '#ffffff'
};
const PAL256 = (() => {
    const p = [];
    p.push('#000000','#cd3131','#0dbc79','#e5e510','#2472c8','#bc3fbc','#11a8cd','#e5e5e5');
    p.push('#666666','#f14c4c','#23d18b','#f5f543','#3b8eea','#d670d6','#29b8db','#ffffff');
    for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) {
        const rv = r ? r * 40 + 55 : 0, gv = g ? g * 40 + 55 : 0, bv = b ? b * 40 + 55 : 0;
        p.push('#' + rv.toString(16).padStart(2,'0') + gv.toString(16).padStart(2,'0') + bv.toString(16).padStart(2,'0'));
    }
    for (let i = 0; i < 24; i++) { const v = i * 10 + 8; p.push('#' + v.toString(16).padStart(2,'0') + v.toString(16).padStart(2,'0') + v.toString(16).padStart(2,'0')); }
    return p;
})();

class FrontendAnsiParser {
    constructor() { this.reset(); }
    reset() { this.state = 0; this.style = this._def(); this.csiBuf = ''; this.oscBuf = ''; }
    parse(input) {
        const spans = [];
        let buf = '';
        const flush = () => { if (buf) { spans.push({ text: buf, style: { ...this.style } }); buf = ''; } };
        for (let i = 0; i < input.length; i++) {
            const ch = input[i];
            switch (this.state) {
                case 0: if (ch === '\x1b') { flush(); this.state = 1; } else { buf += ch; } break;
                case 1: if (ch === '[') { this.state = 2; this.csiBuf = ''; } else if (ch === ']') { this.state = 3; this.oscBuf = ''; } else { this.state = 0; } break;
                case 2: if ((ch >= '0' && ch <= '9') || ch === ';' || ch === '?') { this.csiBuf += ch; } else { if (ch === 'm') this._sgr(this.csiBuf); this.state = 0; } break;
                case 3: if (ch === '\x07' || (ch === '\\' && this.oscBuf.endsWith('\x1b'))) { this.state = 0; } else { this.oscBuf += ch; } break;
            }
        }
        flush();
        return spans;
    }
    /** Parse with ANSI disabled: show escape sequences as visible text, unstyled */
    parseNoAnsi(input) {
        const spans = [];
        let buf = '';
        for (let i = 0; i < input.length; i++) {
            const ch = input[i];
            if (ch === '\x1b') {
                buf += '\u241B'; // visible ESC symbol
            } else if (ch === '\x07') {
                buf += '\u2407'; // visible BEL symbol
            } else {
                buf += ch;
            }
        }
        if (buf) spans.push({ text: buf, style: this._def() });
        return spans;
    }
    _sgr(params) {
        const codes = params === '' ? [0] : params.split(';').map(Number);
        for (let i = 0; i < codes.length; i++) {
            const c = codes[i];
            if (c === 0) this.style = this._def();
            else if (c === 1) this.style.bold = true;
            else if (c === 2) this.style.dim = true;
            else if (c === 3) this.style.italic = true;
            else if (c === 4) this.style.underline = true;
            else if (c === 7) this.style.inverse = true;
            else if (c === 9) this.style.strikethrough = true;
            else if (c === 22) { this.style.bold = false; this.style.dim = false; }
            else if (c === 23) this.style.italic = false;
            else if (c === 24) this.style.underline = false;
            else if (c === 27) this.style.inverse = false;
            else if (c === 29) this.style.strikethrough = false;
            else if (ANSI_FG_16[c]) this.style.fg = ANSI_FG_16[c];
            else if (c === 39) this.style.fg = null;
            else if (ANSI_BG_16[c]) this.style.bg = ANSI_BG_16[c];
            else if (c === 49) this.style.bg = null;
            else if (c === 38 || c === 48) {
                const isFg = c === 38;
                if (i + 1 < codes.length && codes[i + 1] === 5 && i + 2 < codes.length) {
                    const idx = codes[i + 2];
                    const col = idx >= 0 && idx < 256 ? PAL256[idx] : null;
                    if (isFg) this.style.fg = col; else this.style.bg = col;
                    i += 2;
                } else if (i + 1 < codes.length && codes[i + 1] === 2 && i + 4 < codes.length) {
                    const r = codes[i + 2], g = codes[i + 3], b = codes[i + 4];
                    const col = '#' + r.toString(16).padStart(2,'0') + g.toString(16).padStart(2,'0') + b.toString(16).padStart(2,'0');
                    if (isFg) this.style.fg = col; else this.style.bg = col;
                    i += 4;
                }
            }
        }
    }
    _def() { return { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strikethrough: false, inverse: false }; }
}

let ansiParser = new FrontendAnsiParser();

// ====== Session Management ======

function createSessionState(id, name) {
    return { id, name, dataHistory: [], isConnected: false, connPort: '', connBaud: 0, ansiParser: new FrontendAnsiParser() };
}

function getActiveSession() { return sessions.get(activeSessionId); }

function switchToSession(id) {
    if (!sessions.has(id) || id === activeSessionId) return;
    activeSessionId = id;
    const s = sessions.get(id);
    dataHistory = s.dataHistory;
    ansiParser = s.ansiParser;
    if (s.isConnected) {
        setConnectedState(true, s.connPort, s.connBaud);
    } else {
        setConnectedState(false);
    }
    renderSessionTabs();
    reRenderTerminal();
}

function renderSessionTabs() {
    const tabBar = sessionTabList.parentElement;
    tabBar.style.display = sessions.size <= 1 ? 'none' : '';
    sessionTabList.innerHTML = '';
    for (const [id, s] of sessions) {
        const tab = document.createElement('div');
        tab.className = 'session-tab' + (id === activeSessionId ? ' active' : '');
        if (s.isConnected) {
            const dot = document.createElement('span');
            dot.className = 'session-tab-dot';
            dot.textContent = '\u25CF';
            tab.appendChild(dot);
        }
        const label = document.createElement('span');
        label.textContent = s.name;
        label.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            const newName = prompt('Rename session:', s.name);
            if (newName && newName.trim()) {
                s.name = newName.trim();
                vscode.postMessage({ command: 'renameSession', sessionId: id, name: s.name });
                renderSessionTabs();
            }
        });
        tab.appendChild(label);
        if (sessions.size > 1) {
            const close = document.createElement('button');
            close.className = 'session-tab-close';
            close.innerHTML = '&times;';
            close.title = 'Close';
            close.addEventListener('click', (e) => {
                e.stopPropagation();
                vscode.postMessage({ command: 'closeSession', sessionId: id });
            });
            tab.appendChild(close);
        }
        tab.addEventListener('click', () => switchToSession(id));
        sessionTabList.appendChild(tab);
    }
}

addSessionBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'createSession' });
});
newSessionBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'createSession' });
});

// ====== Sidebar Toggle & Tabs ======
sidebarToggleBtn.addEventListener('click', () => {
    sidebar.classList.toggle('hidden');
});

document.querySelectorAll('.sidebar-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.add('hidden'));
        tab.classList.add('active');
        const target = /** @type {HTMLElement} */ (document.getElementById('tab-' + tab.dataset.tab));
        if (target) target.classList.remove('hidden');
    });
});

// ====== Connection ======
refreshBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'listPorts', sessionId: activeSessionId });
});

connectBtn.addEventListener('click', () => {
    if (isConnected) {
        vscode.postMessage({ command: 'disconnect', sessionId: activeSessionId });
    } else {
        const port = portSelect.value;
        if (!port) return;
        vscode.postMessage({
            command: 'connect',
            sessionId: activeSessionId,
            config: {
                port,
                baudRate: baudRate.value,
                dataBits: dataBits.value,
                stopBits: stopBits.value,
                parity: parity.value,
                flowControl: flowControl.value,
                dtr: dtrBtn.classList.contains('active'),
                rts: rtsBtn.classList.contains('active'),
                autoReconnect: autoReconnectCb.checked
            }
        });
    }
});

autoDetectBtn.addEventListener('click', () => {
    const port = portSelect.value;
    if (!port) return;
    if (isConnected) return;
    autoDetectBtn.disabled = true;
    autoDetectBtn._savedHtml = autoDetectBtn.innerHTML;
    autoDetectBtn.textContent = '...';
    vscode.postMessage({ command: 'autoDetectBaud', sessionId: activeSessionId, port });
});

dtrBtn.addEventListener('click', () => {
    dtrBtn.classList.toggle('active');
    if (isConnected) {
        vscode.postMessage({ command: 'setDTR', sessionId: activeSessionId, state: dtrBtn.classList.contains('active') });
    }
});

rtsBtn.addEventListener('click', () => {
    rtsBtn.classList.toggle('active');
    if (isConnected) {
        vscode.postMessage({ command: 'setRTS', sessionId: activeSessionId, state: rtsBtn.classList.contains('active') });
    }
});

// ====== Terminal ======
saveLogCb.addEventListener('click', () => {
    saveLogCb.classList.toggle('active');
    autoSaveSettings();
});

saveLogBtn.addEventListener('click', () => {
    const lines = [];
    for (const entry of dataHistory) {
        const text = decodeRawToString(entry.raw);
        const prefix = entry.direction === 'tx' ? '> ' : '';
        lines.push(prefix + text);
    }
    vscode.postMessage({ command: 'saveLog', content: lines.join('') });
});

function handleCopy(e) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    let text = sel.toString();
    text = text.replace(/\t/g, '');
    text = text.replace(/ {2,}/g, ' ');
    text = text.replace(/ +$/gm, '');
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
}
terminal.addEventListener('copy', handleCopy);
terminalRx.addEventListener('copy', handleCopy);
terminalTx.addEventListener('copy', handleCopy);

clearBtn.addEventListener('click', () => {
    terminal.innerHTML = '';
    terminalRx.innerHTML = '';
    terminalTx.innerHTML = '';
    asciiLineEl = null;
    asciiCharsOnLine = 0;
    tblState = null;
    dataHistory.length = 0;
    ansiParser.reset();
    updateSplash();
    autoSaveSettings();
});

// ====== Format Toggles ======
formatToggles.forEach(btn => {
    btn.addEventListener('click', () => {
        btn.classList.toggle('active');
        // Ensure at least one format stays active
        const anyActive = [...formatToggles].some(b => b.classList.contains('active'));
        if (!anyActive) btn.classList.add('active');
        reRenderTerminal();
    });
});

function getActiveFormats() {
    return [...formatToggles].filter(b => b.classList.contains('active')).map(b => b.getAttribute('data-format'));
}

// ====== Display setting change → re-render ======
const textFormatBtn = /** @type {HTMLButtonElement} */ (document.querySelector('.format-toggle[data-format="ASCII"]'));
function updateTextBtnLabel() {
    if (textFormatBtn) textFormatBtn.textContent = 'Text';
}
updateTextBtnLabel();
encodingSelect.addEventListener('change', () => { updateTextBtnLabel(); reRenderTerminal(); });
ansiColorsCb.addEventListener('click', () => { ansiColorsCb.classList.toggle('active'); reRenderTerminal(); });
lineBreakSelect.addEventListener('change', reRenderTerminal);
bytesPerLineInput.addEventListener('change', reRenderTerminal);
viewMode.addEventListener('change', reRenderTerminal);
showTimestamps.addEventListener('click', () => { showTimestamps.classList.toggle('active'); reRenderTerminal(); });
showSpecialChars.addEventListener('click', () => { showSpecialChars.classList.toggle('active'); reRenderTerminal(); });
autoScroll.addEventListener('click', () => { autoScroll.classList.toggle('active'); });

// ====== Input ======
function doSend() {
    const text = inputField.value;
    if (!text && inputFormat.value === 'ASCII') return;
    vscode.postMessage({
        command: 'send',
        sessionId: activeSessionId,
        text,
        format: inputFormat.value,
        newline: newlineSelect.value
    });
    if (text) {
        inputHistory.push(text);
        if (inputHistory.length > 100) inputHistory.shift();
        historyIndex = inputHistory.length;
    }
    inputField.value = '';
}

sendBtn.addEventListener('click', doSend);
inputField.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        doSend();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (historyIndex > 0) {
            historyIndex--;
            inputField.value = inputHistory[historyIndex];
        }
    } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIndex < inputHistory.length - 1) {
            historyIndex++;
            inputField.value = inputHistory[historyIndex];
        } else {
            historyIndex = inputHistory.length;
            inputField.value = '';
        }
    }
});

resetCountersBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'resetCounters', sessionId: activeSessionId });
});

// ====== Sequences ======
function loadSequences() {
    try {
        const saved = localStorage.getItem('vsterm-sequences');
        if (saved) sequences = JSON.parse(saved);
    } catch { /* ignore */ }
}

function saveSequences() {
    localStorage.setItem('vsterm-sequences', JSON.stringify(sequences));
}

function formatSeqData(data, format) {
    const fmt = format || 'ASCII';
    if (fmt === 'ASCII') return escHtml(data);
    // Split on whitespace/commas to get individual values
    const tokens = data.trim().split(/[\s,]+/).filter(Boolean);
    if (fmt === 'Hex') {
        return tokens.map(t => t.toUpperCase().padStart(2, '0')).join(' ');
    } else if (fmt === 'Decimal') {
        return tokens.map(t => t.padStart(3, ' ')).join(' ');
    } else if (fmt === 'Binary') {
        return tokens.map(t => t.padStart(8, '0')).join(' ');
    }
    return escHtml(data);
}

const seqFmtColor = { 'Hex': '#ef5350', 'Decimal': '#ff9800', 'Binary': '#66bb6a' };

let expandedSeqIdx = -1; // which sequence is currently expanded for editing

function renderSequences() {
    seqList.innerHTML = '';
    sequences.forEach((seq, i) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'seq-item-wrapper';

        // Summary row
        const item = document.createElement('div');
        item.className = 'seq-item' + (expandedSeqIdx === i ? ' expanded' : '');
        const fmt = seq.format || 'ASCII';
        const colorStyle = seqFmtColor[fmt] ? ` style="color:${seqFmtColor[fmt]}"` : '';
        item.innerHTML = `
            <span class="seq-name" data-action="toggle" data-idx="${i}">${escHtml(seq.name)}</span>
            <span class="seq-data" data-action="toggle" data-idx="${i}"${colorStyle}>${formatSeqData(seq.data, fmt)}</span>
            <button title="Run" data-action="run" data-idx="${i}">&#9654;</button>
            <button title="Delete" data-action="delete" data-idx="${i}">&#10005;</button>
        `;
        wrapper.appendChild(item);

        // Inline editor (shown when expanded)
        if (expandedSeqIdx === i) {
            const editor = buildInlineEditor(seq, i);
            wrapper.appendChild(editor);
        }

        seqList.appendChild(wrapper);
    });
}

function buildInlineEditor(seq, idx) {
    const ed = document.createElement('div');
    ed.className = 'seq-inline-editor';
    ed.innerHTML = `
        <div class="form-group">
            <label>Name</label>
            <input type="text" class="seq-ed-name" value="${escHtml(seq.name)}" />
        </div>
        <div class="form-group">
            <label>Data</label>
            <input type="text" class="seq-ed-data seq-data-input" value="${escHtml(seq.data)}" spellcheck="false" autocomplete="off" />
            <div class="seq-data-preview"></div>
        </div>
        <div class="form-row">
            <div class="form-group half">
                <label>Format</label>
                <select class="seq-ed-format">
                    <option value="ASCII"${seq.format === 'ASCII' || !seq.format ? ' selected' : ''}>ASCII</option>
                    <option value="Hex"${seq.format === 'Hex' ? ' selected' : ''}>Hex</option>
                    <option value="Decimal"${seq.format === 'Decimal' ? ' selected' : ''}>Dec</option>
                    <option value="Binary"${seq.format === 'Binary' ? ' selected' : ''}>Bin</option>
                </select>
            </div>
            <div class="form-group half">
                <label>Newline</label>
                <select class="seq-ed-newline">
                    <option value="\\r\\n"${(seq.newline || '\\r\\n') === '\\r\\n' ? ' selected' : ''}>CR+LF</option>
                    <option value="\\n"${seq.newline === '\\n' ? ' selected' : ''}>LF</option>
                    <option value="\\r"${seq.newline === '\\r' ? ' selected' : ''}>CR</option>
                    <option value="none"${seq.newline === 'none' ? ' selected' : ''}>None</option>
                </select>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group half">
                <label>Delay (ms)</label>
                <input type="number" class="seq-ed-delay" value="${seq.delay || 0}" min="0" />
            </div>
            <div class="form-group half">
                <label>Repeat</label>
                <input type="number" class="seq-ed-repeat" value="${seq.repeat || 1}" min="1" />
            </div>
        </div>
        <div class="row gap-8">
            <button class="seq-ed-save primary-btn small">Save</button>
            <button class="seq-ed-cancel icon-btn">Cancel</button>
        </div>
    `;

    // Wire up preview
    const dataInput = ed.querySelector('.seq-ed-data');
    const fmtSelect = ed.querySelector('.seq-ed-format');
    const preview = ed.querySelector('.seq-data-preview');
    const updatePreview = () => updateSeqDataPreview(dataInput, fmtSelect, preview);
    dataInput.addEventListener('input', updatePreview);
    fmtSelect.addEventListener('change', updatePreview);
    updatePreview();

    // Save
    ed.querySelector('.seq-ed-save').addEventListener('click', () => {
        sequences[idx] = {
            name: ed.querySelector('.seq-ed-name').value || 'Untitled',
            data: ed.querySelector('.seq-ed-data').value,
            format: ed.querySelector('.seq-ed-format').value,
            delay: parseInt(ed.querySelector('.seq-ed-delay').value, 10) || 0,
            repeat: parseInt(ed.querySelector('.seq-ed-repeat').value, 10) || 1,
            newline: ed.querySelector('.seq-ed-newline').value,
        };
        saveSequences();
        expandedSeqIdx = -1;
        renderSequences();
    });

    // Cancel
    ed.querySelector('.seq-ed-cancel').addEventListener('click', () => {
        expandedSeqIdx = -1;
        renderSequences();
    });

    return ed;
}

// ====== Sequence Data Preview ======
function updateSeqDataPreview(dataInput, fmtSelect, previewEl) {
    previewEl.innerHTML = '';
    const data = dataInput.value.trim();
    if (!data) return;
    const fmt = fmtSelect.value;

    let bytes = [];
    if (fmt === 'ASCII') {
        for (let i = 0; i < data.length; i++) {
            const ch = data[i];
            const code = ch.charCodeAt(0);
            bytes.push({ ascii: ch, hex: code.toString(16).toUpperCase().padStart(2, '0'), dec: code.toString(10), bin: code.toString(2).padStart(8, '0') });
        }
    } else if (fmt === 'Hex') {
        const tokens = data.replace(/[^0-9a-fA-F]/g, ' ').trim().split(/\s+/);
        for (const t of tokens) {
            for (let i = 0; i < t.length; i += 2) {
                const hex = t.substring(i, i + 2).toUpperCase().padStart(2, '0');
                const val = parseInt(hex, 16);
                if (!isNaN(val)) bytes.push({ ascii: (val >= 32 && val < 127) ? String.fromCharCode(val) : '.', hex, dec: val.toString(10), bin: val.toString(2).padStart(8, '0') });
            }
        }
    } else if (fmt === 'Decimal') {
        const tokens = data.replace(/[^0-9]/g, ' ').trim().split(/\s+/);
        for (const t of tokens) {
            const val = parseInt(t, 10);
            if (!isNaN(val) && val <= 255) bytes.push({ ascii: (val >= 32 && val < 127) ? String.fromCharCode(val) : '.', hex: val.toString(16).toUpperCase().padStart(2, '0'), dec: val.toString(10), bin: val.toString(2).padStart(8, '0') });
        }
    } else if (fmt === 'Binary') {
        const tokens = data.replace(/[^01]/g, ' ').trim().split(/\s+/);
        for (const t of tokens) {
            for (let i = 0; i < t.length; i += 8) {
                const chunk = t.substring(i, i + 8).padStart(8, '0');
                const val = parseInt(chunk, 2);
                if (!isNaN(val)) bytes.push({ ascii: (val >= 32 && val < 127) ? String.fromCharCode(val) : '.', hex: val.toString(16).toUpperCase().padStart(2, '0'), dec: val.toString(10), bin: val.toString(2).padStart(8, '0') });
            }
        }
    }

    for (const b of bytes) {
        const primary = fmt === 'Hex' ? b.hex : fmt === 'Decimal' ? b.dec : fmt === 'Binary' ? b.bin : b.ascii;
        const cssClass = fmt === 'Hex' ? 'fmt-hex' : fmt === 'Decimal' ? 'fmt-dec' : fmt === 'Binary' ? 'fmt-bin' : 'fmt-ascii';
        const span = document.createElement('span');
        span.className = 'seq-byte ' + cssClass;
        span.textContent = primary;
        span.title = `ASCII: ${b.ascii}  Hex: ${b.hex}  Dec: ${b.dec}  Bin: ${b.bin}`;
        previewEl.appendChild(span);
    }
}

seqList.addEventListener('click', (e) => {
    const el = /** @type {HTMLElement} */ (e.target);
    const action = el.getAttribute('data-action');
    const idx = parseInt(el.getAttribute('data-idx') || '-1', 10);
    if (idx < 0 || !action) return;

    if (action === 'run') {
        runSequence(sequences[idx]);
    } else if (action === 'toggle') {
        expandedSeqIdx = expandedSeqIdx === idx ? -1 : idx;
        renderSequences();
    } else if (action === 'delete') {
        sequences.splice(idx, 1);
        if (expandedSeqIdx === idx) expandedSeqIdx = -1;
        else if (expandedSeqIdx > idx) expandedSeqIdx--;
        saveSequences();
        renderSequences();
    }
});

addSeqBtn.addEventListener('click', () => {
    // Add a new sequence and immediately expand it
    sequences.push({ name: 'Untitled', data: '', format: 'ASCII', delay: 0, repeat: 1, newline: '\\r\\n' });
    saveSequences();
    expandedSeqIdx = sequences.length - 1;
    renderSequences();
});

// Wire up "new sequence" editor (seqNewEditor) — same approach
function wireNewEditor(container) {
    container.querySelector('.seq-ed-save').addEventListener('click', () => {
        sequences.push({
            name: container.querySelector('.seq-ed-name').value || 'Untitled',
            data: container.querySelector('.seq-ed-data').value,
            format: container.querySelector('.seq-ed-format').value,
            delay: parseInt(container.querySelector('.seq-ed-delay').value, 10) || 0,
            repeat: parseInt(container.querySelector('.seq-ed-repeat').value, 10) || 1,
            newline: container.querySelector('.seq-ed-newline').value,
        });
        saveSequences();
        renderSequences();
        container.classList.add('hidden');
    });
    container.querySelector('.seq-ed-cancel').addEventListener('click', () => {
        container.classList.add('hidden');
    });
}
wireNewEditor(seqNewEditor);

runAllSeqBtn.addEventListener('click', async () => {
    for (const seq of sequences) {
        await runSequence(seq);
    }
});

exportSeqBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'exportSequences', sequences });
});

importSeqBtn.addEventListener('click', () => {
    vscode.postMessage({ command: 'importSequences' });
});

async function runSequence(seq) {
    const repeat = seq.repeat || 1;
    const delay = seq.delay || 0;
    for (let r = 0; r < repeat; r++) {
        vscode.postMessage({
            command: 'send',
            sessionId: activeSessionId,
            text: seq.data,
            format: seq.format || 'ASCII',
            newline: seq.newline || '\\r\\n'
        });
        if (delay > 0 && r < repeat - 1) {
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

// ====== Encoding & Re-render ======

function decodeRawToString(raw) {
    if (encodingSelect.value === 'ascii') {
        return raw.map(b => String.fromCharCode(b)).join('');
    }
    return new TextDecoder('utf-8').decode(new Uint8Array(raw));
}

function parseWithCurrentSettings(raw) {
    const text = decodeRawToString(raw);
    if (ansiColorsCb.classList.contains('active')) {
        return ansiParser.parse(text);
    }
    return ansiParser.parseNoAnsi(text);
}

function reRenderTerminal() {
    _isReRendering = true;
    terminal.innerHTML = '';
    terminalRx.innerHTML = '';
    terminalTx.innerHTML = '';
    asciiLineEl = null;
    asciiCharsOnLine = 0;
    tblState = null;
    ansiParser.reset();

    // Toggle split/combined visibility
    const isSplit = viewMode.value === 'split';
    terminalCombined.classList.toggle('hidden', isSplit);
    terminalSplit.classList.toggle('hidden', !isSplit);

    for (const entry of dataHistory) {
        const spans = parseWithCurrentSettings(entry.raw);
        appendToTerminal(entry.direction, spans, entry.raw, entry.timestamp);
    }
    _isReRendering = false;
    updateSplash();
    if (autoScroll.classList.contains('active')) {
        if (isSplit) {
            terminalRx.scrollTop = terminalRx.scrollHeight;
            terminalTx.scrollTop = terminalTx.scrollHeight;
        } else {
            terminal.scrollTop = terminal.scrollHeight;
        }
    }
}

// ====== Sequence matching ======

/**
 * Convert a sequence's data string + format into a byte array.
 */
function seqToBytes(seq) {
    const data = seq.data || '';
    const fmt = seq.format || 'ASCII';
    if (fmt === 'ASCII') {
        return [...data].map(c => c.charCodeAt(0));
    } else if (fmt === 'Hex') {
        const tokens = data.replace(/[^0-9a-fA-F]/g, ' ').trim().split(/\s+/);
        const bytes = [];
        for (const t of tokens) {
            for (let i = 0; i < t.length; i += 2) {
                const v = parseInt(t.substring(i, i + 2), 16);
                if (!isNaN(v)) bytes.push(v);
            }
        }
        return bytes;
    } else if (fmt === 'Decimal') {
        return data.replace(/[^0-9]/g, ' ').trim().split(/\s+/).map(t => parseInt(t, 10)).filter(v => !isNaN(v) && v <= 255);
    } else if (fmt === 'Binary') {
        const tokens = data.replace(/[^01]/g, ' ').trim().split(/\s+/);
        const bytes = [];
        for (const t of tokens) {
            for (let i = 0; i < t.length; i += 8) {
                const v = parseInt(t.substring(i, i + 8), 2);
                if (!isNaN(v)) bytes.push(v);
            }
        }
        return bytes;
    }
    return [];
}

/**
 * Scan raw bytes for occurrences of defined sequences.
 * Returns a map: byteIndex -> { name, len, pos } where pos is position within the match.
 * Greedy, first-match-wins, no overlaps.
 */
function matchSequences(raw) {
    const seqMap = {};
    // Pre-compute byte arrays for all sequences
    const seqBytes = sequences.map(s => ({ name: s.name, bytes: seqToBytes(s) })).filter(s => s.bytes.length > 0);
    if (seqBytes.length === 0) return seqMap;

    let i = 0;
    while (i < raw.length) {
        let matched = null;
        // Try each sequence, longest match wins
        for (const s of seqBytes) {
            if (i + s.bytes.length > raw.length) continue;
            let ok = true;
            for (let j = 0; j < s.bytes.length; j++) {
                if (raw[i + j] !== s.bytes[j]) { ok = false; break; }
            }
            if (ok && (!matched || s.bytes.length > matched.bytes.length)) {
                matched = s;
            }
        }
        if (matched) {
            for (let j = 0; j < matched.bytes.length; j++) {
                seqMap[i + j] = { name: matched.name, len: matched.bytes.length, pos: j };
            }
            i += matched.bytes.length;
        } else {
            i++;
        }
    }
    return seqMap;
}

// ====== Formatting helpers ======

function formatTimestamp(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
}

function formatRawBytes(bytes, format) {
    switch (format) {
        case 'Hex':
            return bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
        case 'Decimal':
            return bytes.map(b => b.toString(10).padStart(3, ' ')).join(' ');
        case 'Binary':
            return bytes.map(b => b.toString(2).padStart(8, '0')).join(' ');
        default:
            return null; // ASCII uses styled spans
    }
}

/**
 * Build a per-byte style map from ANSI-parsed spans.
 * Maps each raw byte index to the ANSI style that applies to it.
 * Escape sequence bytes get null (no style).
 */
function buildByteStyleMap(raw, spans) {
    const charStyles = [];
    for (const s of spans) {
        for (let c = 0; c < s.text.length; c++) {
            charStyles.push(s.style);
        }
    }

    const byteStyles = new Array(raw.length).fill(null);
    let charIdx = 0;
    let i = 0;
    const ansiEnabled = ansiColorsCb.classList.contains('active');

    while (i < raw.length) {
        if (ansiEnabled && raw[i] === 0x1b) {
            // Escape sequence — skip all bytes (only when ANSI is enabled)
            i++;
            if (i < raw.length) {
                if (raw[i] === 0x5b) { // CSI [
                    i++;
                    while (i < raw.length && raw[i] >= 0x30 && raw[i] <= 0x3f) i++;
                    while (i < raw.length && raw[i] >= 0x20 && raw[i] <= 0x2f) i++;
                    if (i < raw.length) i++;
                } else if (raw[i] === 0x5d) { // OSC ]
                    i++;
                    while (i < raw.length && raw[i] !== 0x07) {
                        if (raw[i] === 0x1b && i + 1 < raw.length && raw[i + 1] === 0x5c) { i += 2; break; }
                        i++;
                    }
                    if (i < raw.length && raw[i] === 0x07) i++;
                } else {
                    i++;
                }
            }
        } else {
            const style = charIdx < charStyles.length ? charStyles[charIdx] : null;
            let byteCount = 1;
            if (ansiEnabled && encodingSelect.value !== 'ascii') {
                // Only handle multi-byte UTF-8 when ANSI is enabled;
                // when disabled, ESC (0x1b) is mapped to a single visible char
                if (raw[i] >= 0xf0) byteCount = 4;
                else if (raw[i] >= 0xe0) byteCount = 3;
                else if (raw[i] >= 0xc0) byteCount = 2;
            } else if (!ansiEnabled && encodingSelect.value !== 'ascii') {
                // When ANSI disabled, ESC/BEL become single visible chars,
                // but other multi-byte UTF-8 chars still need proper byte counts
                if (raw[i] !== 0x1b && raw[i] !== 0x07) {
                    if (raw[i] >= 0xf0) byteCount = 4;
                    else if (raw[i] >= 0xe0) byteCount = 3;
                    else if (raw[i] >= 0xc0) byteCount = 2;
                }
            }
            for (let b = 0; b < byteCount && (i + b) < raw.length; b++) {
                byteStyles[i + b] = style;
            }
            i += byteCount;
            charIdx++;
        }
    }

    return byteStyles;
}

const fmtRowClass = { 'Hex': 'fmt-hex', 'Decimal': 'fmt-dec', 'Binary': 'fmt-bin', 'Sequences': 'fmt-seq' };

/**
 * Build a table for one chunk of bytes. Rows: index, then each active format.
 * Columns: one per byte. Guarantees perfect alignment.
 */
function renderByteTable(container, chunkBytes, offset, formats, byteStyles, visibleChars, multiFormat) {
    const table = document.createElement('table');
    table.className = 'byte-table';
    const numBytes = chunkBytes.length;

    // Index row
    const idxRow = document.createElement('tr');
    if (multiFormat) {
        const lbl = document.createElement('td');
        lbl.className = 'row-label';
        idxRow.appendChild(lbl);
    }
    for (let i = 0; i < numBytes; i++) {
        const td = document.createElement('td');
        td.className = 'idx-cell';
        td.textContent = (offset + i).toString();
        idxRow.appendChild(td);
    }
    table.appendChild(idxRow);

    // One row per format
    for (const fmt of formats) {
        const tr = document.createElement('tr');
        if (fmtRowClass[fmt]) tr.className = fmtRowClass[fmt];
        if (multiFormat) {
            const lbl = document.createElement('td');
            lbl.className = 'row-label';
            lbl.textContent = fmt === 'Decimal' ? 'DEC' : fmt === 'ASCII' ? encodingSelect.value.toUpperCase() : fmt === 'Sequences' ? 'SEQ' : fmt.toUpperCase();
            tr.appendChild(lbl);
        }
        for (let i = 0; i < numBytes; i++) {
            const td = document.createElement('td');
            const absIdx = offset + i;
            if (fmt === 'ASCII') {
                td.className = 'ascii-cell';
                const vc = visibleChars ? visibleChars.find(v => v.rawIdx === absIdx) : null;
                if (vc) {
                    const c = vc.ch;
                    td.textContent = (c === '\r' || c === '\n' || c.charCodeAt(0) < 32) ? '.' : c;
                    if (vc.style) applyStyle(td, vc.style);
                } else {
                    td.textContent = '\u00B7';
                    td.style.opacity = '0.3';
                }
            } else {
                const b = chunkBytes[i];
                switch (fmt) {
                    case 'Hex':
                        td.textContent = b.toString(16).toUpperCase().padStart(2, '0');
                        break;
                    case 'Decimal':
                        td.textContent = b.toString(10).padStart(3, ' ');
                        break;
                    case 'Binary':
                        td.textContent = b.toString(2).padStart(8, '0');
                        break;
                }
                if (byteStyles[absIdx]) applyStyle(td, byteStyles[absIdx]);
            }
            tr.appendChild(td);
        }
        table.appendChild(tr);
    }

    container.appendChild(table);
}

function escHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Split ASCII text into lines based on the selected line break mode.
 */
function splitByLineBreak(text) {
    const mode = lineBreakSelect.value;
    switch (mode) {
        case 'crlf': return text.split('\r\n');
        case 'lf': return text.split('\n');
        case 'cr': return text.split('\r');
        case 'none': return [text.replace(/[\r\n]/g, '')];
        case 'auto':
        default:
            // Split on \r\n first, then \r, then \n
            return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    }
}

/**
 * Check if there's a line break at position i in text, given the line break mode.
 * Returns the number of characters consumed (0 = no line break).
 */
function checkLineBreak(text, i, mode) {
    if (mode === 'none') return 0;
    if ((mode === 'crlf' || mode === 'auto') && text[i] === '\r' && i + 1 < text.length && text[i + 1] === '\n') return 2;
    if (mode === 'crlf') return 0;
    if ((mode === 'lf' || mode === 'auto') && text[i] === '\n') return 1;
    if ((mode === 'cr' || mode === 'auto') && text[i] === '\r') return 1;
    return 0;
}

function checkRawLineBreak(raw, i, mode) {
    if (mode === 'none') return 0;
    if ((mode === 'crlf' || mode === 'auto') && raw[i] === 0x0D && i + 1 < raw.length && raw[i + 1] === 0x0A) return 2;
    if (mode === 'crlf') return 0;
    if ((mode === 'lf' || mode === 'auto') && raw[i] === 0x0A) return 1;
    if ((mode === 'cr' || mode === 'auto') && raw[i] === 0x0D) return 1;
    return 0;
}

function updateSplash() {
    const hasContent = terminal.children.length > 0;
    if (!isConnected && !hasContent) {
        splash.classList.remove('hidden');
    } else {
        splash.classList.add('hidden');
    }
}

/**
 * Split raw byte array into chunks of N bytes. 0 = no chunking.
 */
function chunkBytes(raw, chunkSize) {
    if (!chunkSize || chunkSize <= 0) return [{ bytes: raw, offset: 0 }];
    const chunks = [];
    for (let i = 0; i < raw.length; i += chunkSize) {
        chunks.push({ bytes: raw.slice(i, i + chunkSize), offset: i });
    }
    return chunks;
}

/**
 * Build visible char array mapping raw byte index to displayed character + style.
 */
function buildVisibleChars(raw, spans) {
    const charStyles = [];
    const fullText = spans.map(s => s.text).join('');
    for (const s of spans) {
        for (let c = 0; c < s.text.length; c++) {
            charStyles.push(s.style);
        }
    }
    const visibleChars = [];
    let rawIdx = 0, charIdx = 0;
    const ansiEnabled = ansiColorsCb.classList.contains('active');
    while (rawIdx < raw.length) {
        if (ansiEnabled && raw[rawIdx] === 0x1b) {
            // Skip escape sequences only when ANSI is enabled
            rawIdx++;
            if (rawIdx < raw.length) {
                if (raw[rawIdx] === 0x5b) { rawIdx++; while (rawIdx < raw.length && raw[rawIdx] >= 0x30 && raw[rawIdx] <= 0x3f) rawIdx++; while (rawIdx < raw.length && raw[rawIdx] >= 0x20 && raw[rawIdx] <= 0x2f) rawIdx++; if (rawIdx < raw.length) rawIdx++; }
                else if (raw[rawIdx] === 0x5d) { rawIdx++; while (rawIdx < raw.length && raw[rawIdx] !== 0x07) { if (raw[rawIdx] === 0x1b && rawIdx + 1 < raw.length && raw[rawIdx + 1] === 0x5c) { rawIdx += 2; break; } rawIdx++; } if (rawIdx < raw.length && raw[rawIdx] === 0x07) rawIdx++; }
                else rawIdx++;
            }
        } else {
            let byteCount = 1;
            if (encodingSelect.value !== 'ascii') {
                // When ANSI disabled, ESC/BEL are single visible chars
                if (!ansiEnabled && (raw[rawIdx] === 0x1b || raw[rawIdx] === 0x07)) {
                    byteCount = 1;
                } else if (raw[rawIdx] >= 0xf0) byteCount = 4;
                else if (raw[rawIdx] >= 0xe0) byteCount = 3;
                else if (raw[rawIdx] >= 0xc0) byteCount = 2;
            }
            const style = charIdx < charStyles.length ? charStyles[charIdx] : null;
            const ch = charIdx < fullText.length ? fullText[charIdx] : '.';
            visibleChars.push({ rawIdx, ch, style, byteCount });
            rawIdx += byteCount;
            charIdx++;
        }
    }
    return visibleChars;
}

function appendToTerminal(direction, spans, raw, timestamp) {
    const mode = viewMode.value;
    if (mode === 'rx' && direction === 'tx') return;
    if (mode === 'tx' && direction === 'rx') return;

    // In split mode, route to correct pane
    if (mode === 'split') {
        _targetTerminal = direction === 'tx' ? terminalTx : terminalRx;
    } else {
        _targetTerminal = terminal;
    }

    const formats = getActiveFormats();
    const multiFormat = formats.length > 1;
    const nonAsciiFormats = formats.filter(f => f !== 'ASCII');
    const hasAscii = formats.includes('ASCII');
    const bpl = parseInt(bytesPerLineInput.value, 10) || 0;

    // Table mode: when any non-ASCII format is active
    if (nonAsciiFormats.length > 0) {
        asciiLineEl = null; // break ASCII buffering

        const byteStyles = buildByteStyleMap(raw, spans);
        const hasSeq = formats.includes('Sequences');
        const seqMap = hasSeq ? matchSequences(raw) : {};
        const visibleChars = hasAscii ? buildVisibleChars(raw, spans) : null;
        const vcMap = new Map();
        if (visibleChars) {
            for (const vc of visibleChars) vcMap.set(vc.rawIdx, vc);
        }
        const canonicalOrder = ['ASCII', 'Hex', 'Decimal', 'Binary', 'Sequences'];
        const tableFormats = canonicalOrder.filter(f => formats.includes(f));
        const lbMode = lineBreakSelect.value;

        // Direction change or TX → new table
        if (direction === 'tx' || (tblState && tblState.direction !== direction)) {
            tblState = null;
        }

        /** Ensure an open table exists, create one if needed */
        function ensureTable() {
            if (!tblState) {
                const entry = document.createElement('div');
                const classes = [];
                if (multiFormat) classes.push('multi-format-entry');
                if (direction === 'tx') classes.push('tx-entry');
                entry.className = classes.join(' ');

                if (showTimestamps.classList.contains('active') || direction === 'tx') {
                    const header = document.createElement('div');
                    if (showTimestamps.classList.contains('active')) {
                        const ts = document.createElement('span');
                        ts.className = 'timestamp';
                        ts.textContent = '[' + formatTimestamp(timestamp) + '] ';
                        header.appendChild(ts);
                    }
                    if (direction === 'tx') {
                        const arrow = document.createElement('span');
                        arrow.className = 'tx-arrow';
                        arrow.textContent = '\u25B6 ';
                        header.appendChild(arrow);
                    }
                    entry.appendChild(header);
                }

                const table = document.createElement('table');
                table.className = 'byte-table';
                const rows = {};

                const idxRow = document.createElement('tr');
                if (multiFormat) {
                    const lbl = document.createElement('td');
                    lbl.className = 'row-label';
                    idxRow.appendChild(lbl);
                }
                rows.idx = idxRow;
                table.appendChild(idxRow);

                for (const fmt of tableFormats) {
                    const tr = document.createElement('tr');
                    if (fmtRowClass[fmt]) tr.className = fmtRowClass[fmt];
                    if (multiFormat) {
                        const lbl = document.createElement('td');
                        lbl.className = 'row-label';
                        lbl.textContent = fmt === 'Decimal' ? 'DEC' : fmt === 'ASCII' ? encodingSelect.value.toUpperCase() : fmt === 'Sequences' ? 'SEQ' : fmt.toUpperCase();
                        tr.appendChild(lbl);
                    }
                    rows[fmt] = tr;
                    table.appendChild(tr);
                }

                entry.appendChild(table);
                _targetTerminal.appendChild(entry);
                tblState = { rows, byteCount: 0, direction };
            }
        }

        for (let bi = 0; bi < raw.length; bi++) {
            // Line break check on raw bytes
            const rlb = checkRawLineBreak(raw, bi, lbMode);
            if (rlb > 0) {
                // Show \r / \n in table if ¶ is checked
                if (showSpecialChars.classList.contains('active') && tblState) {
                    // Append one cell per line-break byte to each row
                    for (let si = 0; si < rlb; si++) {
                        const b = raw[bi + si];
                        const scIdx = document.createElement('td');
                        scIdx.className = 'idx-cell';
                        tblState.rows.idx.appendChild(scIdx);
                        for (const fmt of tableFormats) {
                            const td = document.createElement('td');
                            td.className = 'special-char';
                            switch (fmt) {
                                case 'Hex': td.textContent = b.toString(16).toUpperCase().padStart(2, '0'); break;
                                case 'Decimal': td.textContent = b.toString(10).padStart(3, ' '); break;
                                case 'Binary': td.textContent = b.toString(2).padStart(8, '0'); break;
                                case 'Sequences': td.textContent = ''; break;
                                case 'ASCII': td.textContent = b === 0x0D ? '\\r' : '\\n'; break;
                            }
                            tblState.rows[fmt].appendChild(td);
                        }
                    }
                }
                tblState = null;
                bi += rlb - 1;
                continue;
            }

            // B/L check
            if (bpl > 0 && tblState && tblState.byteCount >= bpl) {
                tblState = null;
            }

            ensureTable();

            // Index cell
            const idxTd = document.createElement('td');
            idxTd.className = 'idx-cell';
            idxTd.textContent = tblState.byteCount.toString();
            tblState.rows.idx.appendChild(idxTd);

            // Format cells
            const b = raw[bi];
            for (const fmt of tableFormats) {
                const td = document.createElement('td');
                if (fmt === 'ASCII') {
                    td.className = 'ascii-cell';
                    const vc = vcMap.get(bi);
                    if (vc) {
                        const c = vc.ch;
                        td.textContent = (c.charCodeAt(0) < 32) ? '.' : c;
                        if (vc.style) applyStyle(td, vc.style);
                    } else {
                        td.textContent = '\u00B7';
                        td.style.opacity = '0.3';
                    }
                } else if (fmt === 'Sequences') {
                    const sm = seqMap[bi];
                    if (sm) {
                        if (sm.pos === 0) {
                            td.textContent = sm.name;
                            td.colSpan = sm.len;
                            td.className = 'seq-match-cell';
                            tblState.rows[fmt].appendChild(td);
                        }
                        // pos > 0: covered by colspan, don't append
                        continue;
                    } else {
                        td.textContent = '\u00B7';
                        td.style.opacity = '0.3';
                    }
                } else {
                    switch (fmt) {
                        case 'Hex': td.textContent = b.toString(16).toUpperCase().padStart(2, '0'); break;
                        case 'Decimal': td.textContent = b.toString(10).padStart(3, ' '); break;
                        case 'Binary': td.textContent = b.toString(2).padStart(8, '0'); break;
                    }
                }
                tblState.rows[fmt].appendChild(td);
            }

            tblState.byteCount++;
        }
    } else if (hasAscii) {
        // ASCII-only mode: plain text with line buffering (no grid)
        tblState = null;

        const fullText = spans.map(s => s.text).join('');
        const charStyles = [];
        for (const s of spans) {
            for (let c = 0; c < s.text.length; c++) {
                charStyles.push(s.style);
            }
        }

        if (direction === 'tx' || direction !== asciiLineDir) {
            asciiLineEl = null;
            asciiCharsOnLine = 0;
        }
        asciiLineDir = direction;

        const lbMode = lineBreakSelect.value;
        let i = 0;

        function ensureLine() {
            if (!asciiLineEl) {
                asciiLineEl = document.createElement('div');
                if (direction === 'tx') asciiLineEl.className = 'tx-entry';
                if (showTimestamps.classList.contains('active')) {
                    const ts = document.createElement('span');
                    ts.className = 'timestamp';
                    ts.textContent = '[' + formatTimestamp(timestamp) + '] ';
                    asciiLineEl.appendChild(ts);
                }
                if (direction === 'tx') {
                    const arrow = document.createElement('span');
                    arrow.className = 'tx-arrow';
                    arrow.textContent = '\u25B6 ';
                    asciiLineEl.appendChild(arrow);
                }
                _targetTerminal.appendChild(asciiLineEl);
                asciiCharsOnLine = 0;
            }
        }

        function appendSpecialChars(text, start, len) {
            if (!showSpecialChars.classList.contains('active')) return;
            ensureLine();
            const sym = document.createElement('span');
            sym.className = 'special-char';
            let chars = '';
            for (let j = 0; j < len; j++) {
                const c = text[start + j];
                if (c === '\r') chars += '\\r';
                else if (c === '\n') chars += '\\n';
            }
            sym.textContent = chars;
            asciiLineEl.appendChild(sym);
        }

        while (i < fullText.length) {
            if (lbMode === 'none' && (fullText[i] === '\r' || fullText[i] === '\n')) {
                if (showSpecialChars.classList.contains('active')) {
                    ensureLine();
                    const sym = document.createElement('span');
                    sym.className = 'special-char';
                    sym.textContent = fullText[i] === '\r' ? '\\r' : '\\n';
                    asciiLineEl.appendChild(sym);
                }
                i++;
                continue;
            }

            const lbLen = checkLineBreak(fullText, i, lbMode);
            if (lbLen > 0) {
                appendSpecialChars(fullText, i, lbLen);
                asciiLineEl = null;
                asciiCharsOnLine = 0;
                i += lbLen;
                continue;
            }

            if (bpl > 0 && asciiCharsOnLine >= bpl) {
                asciiLineEl = null;
                asciiCharsOnLine = 0;
            }

            ensureLine();

            // Collect run of same-styled characters (plain text, no grid)
            const style = i < charStyles.length ? charStyles[i] : null;
            let run = '';
            while (i < fullText.length) {
                if (lbMode === 'none' && (fullText[i] === '\r' || fullText[i] === '\n')) break;
                if (checkLineBreak(fullText, i, lbMode) > 0) break;
                const curStyle = i < charStyles.length ? charStyles[i] : null;
                if (run.length > 0 && JSON.stringify(curStyle) !== JSON.stringify(style)) break;
                if (bpl > 0 && asciiCharsOnLine + run.length >= bpl) break;
                run += fullText[i];
                i++;
            }
            if (run) {
                const sp = document.createElement('span');
                sp.textContent = run;
                applyStyle(sp, style);
                asciiLineEl.appendChild(sp);
                asciiCharsOnLine += run.length;
            }
        }
    }

    if (!_isReRendering) {
        updateSplash();
        if (autoScroll.classList.contains('active')) {
            _targetTerminal.scrollTop = _targetTerminal.scrollHeight;
        }
    }
}

function applyStyle(el, style) {
    if (!style) return;
    if (style.fg) el.style.color = style.fg;
    if (style.bg) el.style.backgroundColor = style.bg;
    if (style.bold) el.style.fontWeight = 'bold';
    if (style.dim) el.style.opacity = '0.6';
    if (style.italic) el.style.fontStyle = 'italic';
    if (style.underline) el.style.textDecoration = 'underline';
    if (style.strikethrough) {
        el.style.textDecoration = (el.style.textDecoration ? el.style.textDecoration + ' ' : '') + 'line-through';
    }
    if (style.inverse && style.fg && style.bg) {
        const tmp = el.style.color;
        el.style.color = el.style.backgroundColor;
        el.style.backgroundColor = tmp;
    } else if (style.inverse) {
        el.style.color = 'var(--vscode-editor-background)';
        el.style.backgroundColor = 'var(--vscode-editor-foreground)';
    }
}

function appendError(message) {
    const line = document.createElement('div');
    line.className = 'error-line';
    line.textContent = '[ERROR] ' + message;
    const target = viewMode.value === 'split' ? terminalRx : terminal;
    target.appendChild(line);
    if (autoScroll.classList.contains('active')) {
        target.scrollTop = target.scrollHeight;
    }
}

function setConnectedState(connected, portName, baud) {
    isConnected = connected;
    if (connected) {
        connectBtn.textContent = 'Disconnect';
        connectBtn.classList.add('danger');
        statusConn.textContent = `${portName} @ ${baud}`;
        statusConn.classList.remove('disconnected');
        statusConn.classList.add('connected');
        // Auto-close connection sidebar
        sidebar.classList.add('hidden');
        asciiLineEl = null;
        tblState = null;
    } else {
        connectBtn.textContent = 'Connect';
        connectBtn.classList.remove('danger');
        statusConn.textContent = 'Disconnected';
        statusConn.classList.remove('connected');
        statusConn.classList.add('disconnected');
        // Clear LEDs
        [ledCTS, ledDSR, ledDCD, ledRI].forEach(l => l.classList.remove('on'));
    }
    // Disable connection controls when connected
    [portSelect, baudRate, dataBits, stopBits, parity, flowControl, refreshBtn, autoDetectBtn].forEach(el => {
        el.disabled = connected;
    });
    updateSplash();
}

function updateLineStatus(status) {
    ledCTS.classList.toggle('on', !!status.cts);
    ledDSR.classList.toggle('on', !!status.dsr);
    ledDCD.classList.toggle('on', !!status.dcd);
    ledRI.classList.toggle('on', !!status.ri);
}

// ====== Message handler ======
window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.command) {
        case 'sessionCreated': {
            const s = createSessionState(msg.sessionId, msg.name);
            sessions.set(msg.sessionId, s);
            // Restore log for first session
            if (sessions.size === 1) {
                const saved = getSavedLog();
                if (saved && saved.length > 0) {
                    s.dataHistory.push(...saved);
                    dataHistory = s.dataHistory;
                }
            }
            // First session: set directly since switchToSession skips same-id
            if (!activeSessionId) {
                activeSessionId = msg.sessionId;
                dataHistory = s.dataHistory;
                ansiParser = s.ansiParser;
                setConnectedState(false);
                renderSessionTabs();
                reRenderTerminal();
            } else {
                switchToSession(msg.sessionId);
            }
            break;
        }

        case 'sessionClosed': {
            sessions.delete(msg.sessionId);
            if (activeSessionId === msg.sessionId) {
                const next = sessions.keys().next().value;
                if (next) {
                    activeSessionId = null; // reset so switchToSession doesn't skip
                    switchToSession(next);
                } else {
                    activeSessionId = null;
                }
            }
            renderSessionTabs();
            break;
        }

        case 'portList':
            portSelect.innerHTML = '';
            if (msg.ports.length === 0) {
                const opt = document.createElement('option');
                opt.textContent = 'No ports found';
                opt.disabled = true;
                portSelect.appendChild(opt);
            } else {
                // Collect ports used by OTHER sessions
                const usedPorts = new Set();
                for (const [id, s] of sessions) {
                    if (id !== activeSessionId && s.isConnected && s.connPort) {
                        usedPorts.add(s.connPort);
                    }
                }
                for (const p of msg.ports) {
                    const opt = document.createElement('option');
                    opt.value = p.path;
                    const inUse = usedPorts.has(p.path);
                    opt.textContent = p.friendlyName ? `${p.path} — ${p.friendlyName}` : p.path;
                    if (inUse) {
                        opt.textContent += ' (in use)';
                        opt.disabled = true;
                        opt.style.opacity = '0.5';
                    }
                    portSelect.appendChild(opt);
                }
            }
            break;

        case 'connected': {
            const s = sessions.get(msg.sessionId);
            if (s) {
                s.isConnected = true;
                s.connPort = msg.port;
                s.connBaud = msg.baud;
                if (msg.sessionId === activeSessionId) {
                    setConnectedState(true, msg.port, msg.baud);
                }
                renderSessionTabs();
            }
            break;
        }

        case 'disconnected': {
            const s = sessions.get(msg.sessionId);
            if (s) {
                s.isConnected = false;
                if (msg.sessionId === activeSessionId) {
                    setConnectedState(false);
                }
                renderSessionTabs();
            }
            break;
        }

        case 'data': {
            const s = sessions.get(msg.sessionId);
            if (s) {
                s.dataHistory.push({ direction: msg.direction, raw: msg.raw, timestamp: msg.timestamp });
                if (msg.sessionId === activeSessionId) {
                    const spans = parseWithCurrentSettings(msg.raw);
                    appendToTerminal(msg.direction, spans, msg.raw, msg.timestamp);
                    if (saveLogCb.classList.contains('active')) {
                        clearTimeout(window._logSaveTimer);
                        window._logSaveTimer = setTimeout(() => autoSaveSettings(), 1000);
                    }
                }
            }
            break;
        }

        case 'error':
            if (!msg.sessionId || msg.sessionId === activeSessionId) {
                appendError(msg.message);
            }
            break;

        case 'lineStatus':
            if (msg.sessionId === activeSessionId) {
                updateLineStatus(msg.status);
            }
            break;

        case 'counters':
            if (msg.sessionId === activeSessionId) {
                rxCount.textContent = msg.rx;
                txCount.textContent = msg.tx;
            }
            break;

        case 'config':
            if (msg.defaultBaudRate) {
                baudRate.value = String(msg.defaultBaudRate);
            }
            if (msg.fontFamily) {
                terminal.style.fontFamily = msg.fontFamily;
            }
            if (msg.fontSize) {
                terminal.style.fontSize = msg.fontSize + 'px';
            }
            break;

        case 'autoDetectResult':
            autoDetectBtn.disabled = false;
            if (autoDetectBtn._savedHtml) {
                autoDetectBtn.innerHTML = autoDetectBtn._savedHtml;
            }
            if (msg.baudRate) {
                baudRate.value = String(msg.baudRate);
                appendError('Auto-detect: ' + msg.baudRate + ' baud');
            } else {
                appendError('Auto-detect: no data received. Make sure the device is sending.');
            }
            break;

        case 'autoDetectStart':
            appendError('Auto-detecting baud rate...');
            break;

        case 'importedSequences':
            if (Array.isArray(msg.sequences)) {
                sequences.push(...msg.sequences);
                saveSequences();
                renderSequences();
            }
            break;
    }
});

// ====== Session Save / Restore ======

function gatherSettings() {
    return {
        // Connection
        baudRate: baudRate.value,
        dataBits: dataBits.value,
        stopBits: stopBits.value,
        parity: parity.value,
        flowControl: flowControl.value,
        dtr: dtrBtn.classList.contains('active'),
        rts: rtsBtn.classList.contains('active'),
        autoReconnect: autoReconnectCb.checked,
        // Toolbar
        viewMode: viewMode.value,
        formats: [...formatToggles].filter(b => b.classList.contains('active')).map(b => b.getAttribute('data-format')),
        encoding: encodingSelect.value,
        ansiColors: ansiColorsCb.classList.contains('active'),
        lineBreak: lineBreakSelect.value,
        bytesPerLine: bytesPerLineInput.value,
        autoScroll: autoScroll.classList.contains('active'),
        showTimestamps: showTimestamps.classList.contains('active'),
        showSpecialChars: showSpecialChars.classList.contains('active'),
        // Input bar
        inputFormat: inputFormat.value,
        newline: newlineSelect.value,
        // Session
        persistLog: saveLogCb.classList.contains('active'),
    };
}

function applySettings(s) {
    if (!s) return;
    if (s.baudRate) baudRate.value = s.baudRate;
    if (s.dataBits) dataBits.value = s.dataBits;
    if (s.stopBits) stopBits.value = s.stopBits;
    if (s.parity) parity.value = s.parity;
    if (s.flowControl) flowControl.value = s.flowControl;
    if (s.dtr) dtrBtn.classList.add('active'); else dtrBtn.classList.remove('active');
    if (s.rts) rtsBtn.classList.add('active'); else rtsBtn.classList.remove('active');
    if (s.autoReconnect !== undefined) autoReconnectCb.checked = s.autoReconnect;
    if (s.viewMode) viewMode.value = s.viewMode;
    if (s.formats) {
        formatToggles.forEach(b => {
            const fmt = b.getAttribute('data-format');
            if (s.formats.includes(fmt)) b.classList.add('active');
            else b.classList.remove('active');
        });
    }
    if (s.encoding) encodingSelect.value = s.encoding;
    if (s.ansiColors !== undefined) {
        if (s.ansiColors) ansiColorsCb.classList.add('active'); else ansiColorsCb.classList.remove('active');
    }
    if (s.lineBreak) lineBreakSelect.value = s.lineBreak;
    if (s.bytesPerLine !== undefined) bytesPerLineInput.value = s.bytesPerLine;
    if (s.autoScroll !== undefined) {
        if (s.autoScroll) autoScroll.classList.add('active'); else autoScroll.classList.remove('active');
    }
    if (s.showTimestamps !== undefined) {
        if (s.showTimestamps) showTimestamps.classList.add('active'); else showTimestamps.classList.remove('active');
    }
    if (s.showSpecialChars !== undefined) {
        if (s.showSpecialChars) showSpecialChars.classList.add('active'); else showSpecialChars.classList.remove('active');
    }
    if (s.inputFormat) inputFormat.value = s.inputFormat;
    if (s.newline) newlineSelect.value = s.newline;
    if (s.persistLog) saveLogCb.classList.add('active'); else saveLogCb.classList.remove('active');
}

function saveSession(includeLog) {
    const session = {
        settings: gatherSettings(),
        savedAt: Date.now(),
    };
    if (includeLog && dataHistory.length > 0) {
        session.log = dataHistory;
    }
    localStorage.setItem('vsterm-session', JSON.stringify(session));
    vscode.setState(session);
}

function getSavedLog() {
    let session = vscode.getState();
    if (!session) {
        try {
            const saved = localStorage.getItem('vsterm-session');
            if (saved) session = JSON.parse(saved);
        } catch { /* ignore */ }
    }
    if (session && session.settings && session.settings.persistLog && session.log) {
        return session.log;
    }
    return null;
}

function restoreSettings() {
    let session = vscode.getState();
    if (!session) {
        try {
            const saved = localStorage.getItem('vsterm-session');
            if (saved) session = JSON.parse(saved);
        } catch { /* ignore */ }
    }
    if (session && session.settings) {
        applySettings(session.settings);
    }
}

// Auto-save settings on any change
function autoSaveSettings() {
    const includeLog = saveLogCb.classList.contains('active');
    saveSession(includeLog);
}

// Hook auto-save to all setting controls
[viewMode, encodingSelect, lineBreakSelect, bytesPerLineInput, inputFormat, newlineSelect,
 baudRate, dataBits, stopBits, parity, flowControl].forEach(el => {
    el.addEventListener('change', autoSaveSettings);
});
[ansiColorsCb, autoScroll, showTimestamps, showSpecialChars].forEach(el => {
    el.addEventListener('click', autoSaveSettings);
});
formatToggles.forEach(b => b.addEventListener('click', autoSaveSettings));
[dtrBtn, rtsBtn].forEach(b => b.addEventListener('click', autoSaveSettings));
autoReconnectCb.addEventListener('change', autoSaveSettings);

// ====== Init ======
loadSequences();
renderSequences();
restoreSettings();
updateTextBtnLabel();
// Request first session — backend will respond with sessionCreated
vscode.postMessage({ command: 'createSession' });
vscode.postMessage({ command: 'listPorts' });
vscode.postMessage({ command: 'getConfig' });
sidebar.classList.remove('hidden');
updateSplash();
