import { chromium } from 'playwright';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const css = readFileSync(join(root, 'media', 'main.css'), 'utf8');
const mainJs = readFileSync(join(root, 'media', 'main.js'), 'utf8');
const outDir = join(root, 'media', 'screenshots');

// VS Code dark theme variables
const vscodeVars = `
:root {
  --vscode-font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
  --vscode-font-size: 13px;
  --vscode-foreground: #cccccc;
  --vscode-editor-background: #1e1e1e;
  --vscode-editor-foreground: #d4d4d4;
  --vscode-editor-font-family: 'Cascadia Code', 'Consolas', 'Courier New', monospace;
  --vscode-editor-font-size: 13px;
  --vscode-panel-background: #1e1e1e;
  --vscode-panel-border: #3c3c3c;
  --vscode-sideBar-background: #252526;
  --vscode-input-background: #3c3c3c;
  --vscode-input-foreground: #cccccc;
  --vscode-input-border: #3c3c3c;
  --vscode-button-background: #0e639c;
  --vscode-button-foreground: #ffffff;
  --vscode-button-hoverBackground: #1177bb;
  --vscode-button-secondaryBackground: #3c3c3c;
  --vscode-button-secondaryForeground: #cccccc;
  --vscode-focusBorder: #007acc;
  --vscode-descriptionForeground: #999999;
  --vscode-statusBar-background: #007acc;
  --vscode-statusBar-foreground: #ffffff;
  --vscode-editorGroupHeader-tabsBackground: #252526;
  --vscode-editorGroup-border: #3c3c3c;
  --vscode-tab-activeBackground: #1e1e1e;
  --vscode-tab-hoverBackground: rgba(128,128,128,0.1);
  --vscode-scrollbarSlider-background: rgba(121,121,121,0.4);
  --vscode-scrollbarSlider-hoverBackground: rgba(100,100,100,0.7);
  --vscode-toolbar-hoverBackground: rgba(90,93,94,0.31);
  --vscode-list-activeSelectionBackground: rgba(128,128,128,0.2);
}
`;

// Extract the HTML body from webviewProvider.ts (the actual template)
const providerSrc = readFileSync(join(root, 'src', 'webviewProvider.ts'), 'utf8');
// Extract body content between <body> and </body>
const bodyMatch = providerSrc.match(/<body>([\s\S]*?)<script/);
const bodyHTML = bodyMatch[1]
  .replace(/\$\{[^}]+\}/g, '') // remove template expressions
  .trim();

function buildHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>${vscodeVars}\n${css}</style>
</head>
<body>
${bodyHTML}
<script>
// Mock acquireVsCodeApi before main.js runs
function acquireVsCodeApi() {
  return {
    postMessage: function(msg) { /* no-op */ },
    getState: function() { return null; },
    setState: function(s) { return s; }
  };
}
// Mock localStorage
try { localStorage.getItem('vsterm-session'); } catch(e) {}
</script>
<script>
${mainJs}
</script>
</body>
</html>`;
}

// Test data to simulate real serial communication
const rxLines = [
  'Device ready. Firmware v2.1.4\r\n',
  'Initializing sensors... \x1b[32mOK\x1b[0m\r\n',
  'Calibrating ADC channels... \x1b[32mdone\x1b[0m\r\n',
  '\x1b[33mTemperature:\x1b[0m \x1b[36m23.5°C\x1b[0m\r\n',
  '\x1b[33mHumidity:\x1b[0m    \x1b[36m45.2%\x1b[0m\r\n',
  '\x1b[33mPressure:\x1b[0m   \x1b[36m1013.25 hPa\x1b[0m\r\n',
  'Status: \x1b[32mRUNNING\x1b[0m\r\n',
  'Uptime: 02:34:17\r\n',
  'Free memory: \x1b[36m48,320 bytes\x1b[0m\r\n',
  'Active tasks: \x1b[36m7/16\x1b[0m\r\n',
  'WiFi RSSI: \x1b[36m-42 dBm\x1b[0m\r\n',
  '\x1b[31mWARN: Sensor #3 timeout — retrying\x1b[0m\r\n',
  'Sensor #3 reconnected\r\n',
  'Data buffer: \x1b[36m0x1A 0x2F 0x3C 0x4D 0x5E 0x6F\x1b[0m\r\n',
  'Logging enabled — output to SD:/log_0042.csv\r\n',
];

const txLines = [
  'AT+CONFIG=1,8,N,1\r\n',
  'AT+READ\r\n',
  'AT+STATUS\r\n',
  'AT+LOG=ON\r\n',
];

function textToRawArray(text) {
  const arr = [];
  for (let i = 0; i < text.length; i++) {
    arr.push(text.charCodeAt(i));
  }
  return arr;
}

function now() {
  return new Date().toISOString();
}

async function sendMsg(page, msg) {
  await page.evaluate((m) => {
    window.dispatchEvent(new MessageEvent('message', { data: m }));
  }, msg);
}

async function setupPage(context) {
  const page = await context.newPage();
  const html = buildHTML();
  await page.setContent(html, { waitUntil: 'load' });
  // Small wait for JS init
  await page.waitForTimeout(200);
  return page;
}

async function createSessions(page, sessions) {
  for (const s of sessions) {
    await sendMsg(page, { command: 'sessionCreated', sessionId: s.id, name: s.name });
    await page.waitForTimeout(50);
  }
}

async function connectSession(page, sessionId, port, baud) {
  await sendMsg(page, { command: 'connected', sessionId, port, baud });
  await page.waitForTimeout(50);
}

async function sendPortList(page, ports) {
  await sendMsg(page, { command: 'portList', ports });
  await page.waitForTimeout(50);
}

async function sendTestData(page, sessionId) {
  // Interleave TX and RX
  const timeline = [
    { dir: 'rx', text: rxLines[0] },
    { dir: 'rx', text: rxLines[1] },
    { dir: 'rx', text: rxLines[2] },
    { dir: 'tx', text: txLines[0] },
    { dir: 'rx', text: rxLines[3] },   // OK — config
    { dir: 'tx', text: txLines[1] },
    { dir: 'rx', text: rxLines[3] },
    { dir: 'rx', text: rxLines[4] },
    { dir: 'rx', text: rxLines[5] },
    { dir: 'tx', text: txLines[2] },
    { dir: 'rx', text: rxLines[6] },
    { dir: 'rx', text: rxLines[7] },
    { dir: 'rx', text: rxLines[8] },
    { dir: 'rx', text: rxLines[9] },
    { dir: 'rx', text: rxLines[10] },
    { dir: 'rx', text: rxLines[11] },
    { dir: 'rx', text: rxLines[12] },
    { dir: 'rx', text: rxLines[13] },
    { dir: 'tx', text: txLines[3] },
    { dir: 'rx', text: rxLines[14] },
  ];

  for (const entry of timeline) {
    await sendMsg(page, {
      command: 'data',
      sessionId,
      direction: entry.dir,
      raw: textToRawArray(entry.text),
      timestamp: now(),
    });
  }
  await page.waitForTimeout(100);
}

async function sendCounters(page, sessionId) {
  await sendMsg(page, {
    command: 'counters',
    sessionId,
    txMessages: 4, txBytes: 56,
    rxMessages: 16, rxBytes: 1247,
  });
  await page.waitForTimeout(50);
}

async function sendLineStatus(page, sessionId) {
  await sendMsg(page, {
    command: 'lineStatus',
    sessionId,
    cts: true, dsr: true, dcd: false, ri: false,
  });
  await page.waitForTimeout(50);
}

async function addSequences(page) {
  // Directly manipulate the sequences array and re-render
  await page.evaluate(() => {
    sequences.push(
      { name: 'Read Holding',  data: '01 03 00 00 00 0A', format: 'Hex', newline: 'none', delay: 0, repeat: 1 },
      { name: 'Write Single',  data: '01 06 00 01',       format: 'Hex', newline: 'none', delay: 0, repeat: 1 },
      { name: 'ACK',           data: '01 06',             format: 'Hex', newline: 'none', delay: 0, repeat: 1 },
      { name: 'Error',         data: '01 83',             format: 'Hex', newline: 'none', delay: 0, repeat: 1 },
      { name: 'Heartbeat',     data: 'AA 55',             format: 'Hex', newline: 'none', delay: 500, repeat: 1 },
      { name: 'Reset',         data: 'FF 00 FF',          format: 'Hex', newline: 'none', delay: 0, repeat: 1 },
    );
    renderSequences();
  });
  await page.waitForTimeout(100);
}

const ports = [
  { path: 'COM3', friendlyName: 'Silicon Labs CP210x' },
  { path: 'COM5', friendlyName: 'Arduino Uno' },
  { path: 'COM8', friendlyName: 'FTDI FT232R' },
];

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 580 },
    deviceScaleFactor: 2,
  });

  // ===== Screenshot 1: Multi-session tabs with terminal data =====
  {
    const page = await setupPage(context);

    // Create 3 sessions
    await createSessions(page, [
      { id: 's1', name: 'ESP32 Debug' },
      { id: 's2', name: 'Arduino Uno' },
      { id: 's3', name: 'STM32 Logger' },
    ]);

    // Switch to first session and connect it
    await page.evaluate(() => switchToSession('s1'));
    await connectSession(page, 's1', 'COM3', 115200);
    await connectSession(page, 's2', 'COM5', 9600);
    await sendPortList(page, ports);
    await sendLineStatus(page, 's1');
    await sendCounters(page, 's1');

    // Send test data to session 1
    await sendTestData(page, 's1');

    // Hide splash
    await page.evaluate(() => {
      document.getElementById('splash').classList.add('hidden');
    });

    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, 'terminal-sessions.png') });
    await page.close();
    console.log('✓ terminal-sessions.png');
  }

  // ===== Screenshot 2: Connection settings with flow control =====
  {
    const page = await setupPage(context);

    await createSessions(page, [{ id: 's1', name: 'Session 1' }]);
    await connectSession(page, 's1', 'COM3', 115200);
    await sendPortList(page, ports);
    await sendLineStatus(page, 's1');
    await sendCounters(page, 's1');
    await sendTestData(page, 's1');

    // Toggle DTR on
    await page.evaluate(() => {
      document.getElementById('dtrBtn').classList.add('active');
    });

    // Re-show sidebar (setConnectedState auto-hides it)
    await page.evaluate(() => {
      document.getElementById('sidebar').classList.remove('hidden');
    });

    // Hide splash
    await page.evaluate(() => {
      document.getElementById('splash').classList.add('hidden');
    });

    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, 'connection-settings.png') });
    await page.close();
    console.log('✓ connection-settings.png');
  }

  // ===== Screenshot 3: All data types, no sidebar =====
  {
    const page = await setupPage(context);

    await createSessions(page, [{ id: 's1', name: 'Session 1' }]);
    await connectSession(page, 's1', 'COM3', 115200);
    await sendPortList(page, ports);
    await sendLineStatus(page, 's1');
    await sendTestData(page, 's1');
    await sendCounters(page, 's1');

    // Disable ANSI colors
    await page.evaluate(() => {
      const ansiBtn = document.getElementById('ansiColors');
      if (ansiBtn.classList.contains('active')) ansiBtn.click();
    });
    await page.waitForTimeout(100);

    // Enable special characters
    await page.evaluate(() => {
      const specBtn = document.getElementById('showSpecialChars');
      if (!specBtn.classList.contains('active')) specBtn.click();
    });
    await page.waitForTimeout(100);

    // Enable all data format toggles (Hex, Dec, Bin)
    await page.evaluate(() => {
      document.querySelector('.format-toggle[data-format="Hex"]').click();
      document.querySelector('.format-toggle[data-format="Decimal"]').click();
      document.querySelector('.format-toggle[data-format="Binary"]').click();
    });
    await page.waitForTimeout(200);

    // Hide splash
    await page.evaluate(() => {
      document.getElementById('splash').classList.add('hidden');
    });

    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, 'multi-format.png') });
    await page.close();
    console.log('✓ sequence-display.png');
  }

  // ===== Screenshot 4: Sequences + Split view + Text + Seq highlight =====
  {
    const page = await setupPage(context);

    await createSessions(page, [{ id: 's1', name: 'Session 1' }]);
    await connectSession(page, 's1', 'COM3', 115200);
    await sendPortList(page, ports);
    await sendLineStatus(page, 's1');

    // Re-show sidebar
    await page.evaluate(() => {
      document.getElementById('sidebar').classList.remove('hidden');
    });

    // Switch to Sequences sidebar tab
    await page.evaluate(() => {
      document.querySelector('[data-tab="sequences"]').click();
    });
    await page.waitForTimeout(100);

    // Add sequences
    await addSequences(page);

    // Disable Text, enable Hex + Seq
    await page.evaluate(() => {
      document.querySelector('.format-toggle[data-format="ASCII"]').click();   // disable Text
      document.querySelector('.format-toggle[data-format="Hex"]').click();     // enable Hex
      document.querySelector('.format-toggle[data-format="Sequences"]').click(); // enable Seq
    });
    await page.waitForTimeout(100);

    // Switch to Split RX/TX view
    await page.evaluate(() => {
      const viewMode = document.getElementById('viewMode');
      viewMode.value = 'split';
      viewMode.dispatchEvent(new Event('change'));
    });
    await page.waitForTimeout(100);

    // Hex Modbus-like communication with sequence matches in both RX and TX
    function hexToRaw(hex) {
      return hex.split(' ').map(b => parseInt(b, 16));
    }

    const seqTimeline = [
      // Heartbeat
      { dir: 'tx', raw: hexToRaw('AA 55') },
      { dir: 'rx', raw: hexToRaw('AA 55 01') },
      // Read Holding Registers (addr 0x01, func 0x03)
      { dir: 'tx', raw: hexToRaw('01 03 00 00 00 0A C5 CD') },
      { dir: 'rx', raw: hexToRaw('01 03 14 00 C8 01 2C 00 64 03 E8 00 0A 01 F4 00 50 02 58 00 1E 03 20 B4 12') },
      // Write Single Register
      { dir: 'tx', raw: hexToRaw('01 06 00 01 00 FF D9 8A') },
      { dir: 'rx', raw: hexToRaw('01 06 00 01 00 FF D9 8A') },
      // Heartbeat
      { dir: 'tx', raw: hexToRaw('AA 55') },
      { dir: 'rx', raw: hexToRaw('AA 55 01') },
      // Read again
      { dir: 'tx', raw: hexToRaw('01 03 00 00 00 0A C5 CD') },
      { dir: 'rx', raw: hexToRaw('01 03 14 00 D2 01 30 00 62 03 F0 00 0B 01 F6 00 52 02 5A 00 20 03 22 A1 B3') },
      // Error response
      { dir: 'tx', raw: hexToRaw('01 03 00 10 00 05 85 CF') },
      { dir: 'rx', raw: hexToRaw('01 83 02 C0 F1') },
      // Reset
      { dir: 'tx', raw: hexToRaw('FF 00 FF') },
      { dir: 'rx', raw: hexToRaw('FF 00 FF 01') },
      // Heartbeat
      { dir: 'tx', raw: hexToRaw('AA 55') },
      { dir: 'rx', raw: hexToRaw('AA 55 01') },
    ];

    for (const entry of seqTimeline) {
      await sendMsg(page, {
        command: 'data',
        sessionId: 's1',
        direction: entry.dir,
        raw: entry.raw,
        timestamp: now(),
      });
    }
    await sendCounters(page, 's1');

    // Hide splash (in both combined and split wrappers)
    await page.evaluate(() => {
      document.getElementById('splash').classList.add('hidden');
    });

    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'sequence-highlight.png') });
    await page.close();
    console.log('✓ sequence-highlight.png');
  }

  await browser.close();
  console.log('All screenshots saved to media/screenshots/');
}

main().catch(e => { console.error(e); process.exit(1); });
