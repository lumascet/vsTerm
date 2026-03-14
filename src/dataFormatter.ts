/** Multi-format data conversion: ASCII, Hex, Decimal, Binary. */

export type Format = 'ASCII' | 'Hex' | 'Decimal' | 'Binary';

export function formatBytes(data: Buffer, format: Format): string {
    switch (format) {
        case 'ASCII':
            return data.toString('utf-8');
        case 'Hex':
            return Array.from(data).map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
        case 'Decimal':
            return Array.from(data).map(b => b.toString(10).padStart(3, ' ')).join(' ');
        case 'Binary':
            return Array.from(data).map(b => b.toString(2).padStart(8, '0')).join(' ');
    }
}

export function parseInput(text: string, format: Format): Buffer {
    switch (format) {
        case 'ASCII':
            return Buffer.from(text, 'utf-8');
        case 'Hex': {
            const clean = text.replace(/[^0-9a-fA-F]/g, '');
            const bytes: number[] = [];
            for (let i = 0; i < clean.length; i += 2) {
                bytes.push(parseInt(clean.substring(i, i + 2), 16));
            }
            return Buffer.from(bytes);
        }
        case 'Decimal': {
            const parts = text.trim().split(/[\s,]+/);
            return Buffer.from(parts.map(p => parseInt(p, 10)).filter(n => !isNaN(n) && n >= 0 && n <= 255));
        }
        case 'Binary': {
            const parts = text.trim().split(/[\s,]+/);
            return Buffer.from(parts.map(p => parseInt(p, 2)).filter(n => !isNaN(n) && n >= 0 && n <= 255));
        }
    }
}

export function resolveNewline(nl: string): Buffer {
    switch (nl) {
        case '\\r\\n': return Buffer.from('\r\n');
        case '\\n': return Buffer.from('\n');
        case '\\r': return Buffer.from('\r');
        case '\\0': return Buffer.from('\0');
        default: return Buffer.alloc(0);
    }
}

export function apply8BitMask(data: Buffer): Buffer {
    return Buffer.from(data.map(b => b & 0x0F));
}
