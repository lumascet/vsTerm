/** ANSI escape sequence parser producing styled text spans. */

export interface TextStyle {
    fg: string | null;
    bg: string | null;
    bold: boolean;
    dim: boolean;
    italic: boolean;
    underline: boolean;
    strikethrough: boolean;
    inverse: boolean;
}

export interface StyledSpan {
    text: string;
    style: TextStyle;
}

const ANSI_16: Record<number, string> = {
    30: '#000000', 31: '#cd3131', 32: '#0dbc79', 33: '#e5e510',
    34: '#2472c8', 35: '#bc3fbc', 36: '#11a8cd', 37: '#e5e5e5',
    90: '#666666', 91: '#f14c4c', 92: '#23d18b', 93: '#f5f543',
    94: '#3b8eea', 95: '#d670d6', 96: '#29b8db', 97: '#ffffff'
};

const ANSI_16_BG: Record<number, string> = {
    40: '#000000', 41: '#cd3131', 42: '#0dbc79', 43: '#e5e510',
    44: '#2472c8', 45: '#bc3fbc', 46: '#11a8cd', 47: '#e5e5e5',
    100: '#666666', 101: '#f14c4c', 102: '#23d18b', 103: '#f5f543',
    104: '#3b8eea', 105: '#d670d6', 106: '#29b8db', 107: '#ffffff'
};

// xterm-256 palette (indices 0–255)
const PALETTE_256: string[] = (() => {
    const p: string[] = [];
    // 0-7: standard
    p.push('#000000','#cd3131','#0dbc79','#e5e510','#2472c8','#bc3fbc','#11a8cd','#e5e5e5');
    // 8-15: bright
    p.push('#666666','#f14c4c','#23d18b','#f5f543','#3b8eea','#d670d6','#29b8db','#ffffff');
    // 16-231: 6x6x6 color cube
    for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 6; g++) {
            for (let b = 0; b < 6; b++) {
                const rv = r ? r * 40 + 55 : 0;
                const gv = g ? g * 40 + 55 : 0;
                const bv = b ? b * 40 + 55 : 0;
                p.push(`#${rv.toString(16).padStart(2,'0')}${gv.toString(16).padStart(2,'0')}${bv.toString(16).padStart(2,'0')}`);
            }
        }
    }
    // 232-255: grayscale
    for (let i = 0; i < 24; i++) {
        const v = i * 10 + 8;
        p.push(`#${v.toString(16).padStart(2,'0')}${v.toString(16).padStart(2,'0')}${v.toString(16).padStart(2,'0')}`);
    }
    return p;
})();

enum State { Normal, Escape, Csi, Osc }

export class AnsiParser {
    private state = State.Normal;
    private style: TextStyle = this.defaultStyle();
    private csiBuffer = '';
    private oscBuffer = '';

    reset(): void {
        this.state = State.Normal;
        this.style = this.defaultStyle();
        this.csiBuffer = '';
        this.oscBuffer = '';
    }

    parse(input: string): StyledSpan[] {
        const spans: StyledSpan[] = [];
        let textBuf = '';

        const flush = () => {
            if (textBuf) {
                spans.push({ text: textBuf, style: { ...this.style } });
                textBuf = '';
            }
        };

        for (let i = 0; i < input.length; i++) {
            const ch = input[i];

            switch (this.state) {
                case State.Normal:
                    if (ch === '\x1b') {
                        flush();
                        this.state = State.Escape;
                    } else {
                        textBuf += ch;
                    }
                    break;

                case State.Escape:
                    if (ch === '[') {
                        this.state = State.Csi;
                        this.csiBuffer = '';
                    } else if (ch === ']') {
                        this.state = State.Osc;
                        this.oscBuffer = '';
                    } else {
                        this.state = State.Normal;
                    }
                    break;

                case State.Csi:
                    if ((ch >= '0' && ch <= '9') || ch === ';' || ch === '?') {
                        this.csiBuffer += ch;
                    } else {
                        if (ch === 'm') {
                            this.processSGR(this.csiBuffer);
                        }
                        // Other CSI commands (cursor, erase) — ignore for now
                        this.state = State.Normal;
                    }
                    break;

                case State.Osc:
                    if (ch === '\x07' || (ch === '\\' && this.oscBuffer.endsWith('\x1b'))) {
                        // OSC complete — ignore content
                        this.state = State.Normal;
                    } else {
                        this.oscBuffer += ch;
                    }
                    break;
            }
        }

        flush();
        return spans;
    }

    private processSGR(params: string): void {
        const codes = params === '' ? [0] : params.split(';').map(Number);

        for (let i = 0; i < codes.length; i++) {
            const c = codes[i];

            if (c === 0) {
                this.style = this.defaultStyle();
            } else if (c === 1) {
                this.style.bold = true;
            } else if (c === 2) {
                this.style.dim = true;
            } else if (c === 3) {
                this.style.italic = true;
            } else if (c === 4) {
                this.style.underline = true;
            } else if (c === 7) {
                this.style.inverse = true;
            } else if (c === 9) {
                this.style.strikethrough = true;
            } else if (c === 22) {
                this.style.bold = false;
                this.style.dim = false;
            } else if (c === 23) {
                this.style.italic = false;
            } else if (c === 24) {
                this.style.underline = false;
            } else if (c === 27) {
                this.style.inverse = false;
            } else if (c === 29) {
                this.style.strikethrough = false;
            } else if (ANSI_16[c]) {
                this.style.fg = ANSI_16[c];
            } else if (c === 39) {
                this.style.fg = null;
            } else if (ANSI_16_BG[c]) {
                this.style.bg = ANSI_16_BG[c];
            } else if (c === 49) {
                this.style.bg = null;
            } else if (c === 38 || c === 48) {
                // Extended color
                const isFg = c === 38;
                if (i + 1 < codes.length && codes[i + 1] === 5 && i + 2 < codes.length) {
                    // 256-color
                    const idx = codes[i + 2];
                    const color = idx >= 0 && idx < 256 ? PALETTE_256[idx] : null;
                    if (isFg) { this.style.fg = color; } else { this.style.bg = color; }
                    i += 2;
                } else if (i + 1 < codes.length && codes[i + 1] === 2 && i + 4 < codes.length) {
                    // 24-bit RGB
                    const r = codes[i + 2], g = codes[i + 3], b = codes[i + 4];
                    const color = `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${b.toString(16).padStart(2,'0')}`;
                    if (isFg) { this.style.fg = color; } else { this.style.bg = color; }
                    i += 4;
                }
            }
        }
    }

    private defaultStyle(): TextStyle {
        return { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strikethrough: false, inverse: false };
    }
}
