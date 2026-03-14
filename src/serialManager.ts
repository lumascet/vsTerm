import { EventEmitter } from 'events';

// Dynamic import to handle serialport native module
let SerialPortModule: any = null;

async function loadSerialPort() {
    if (!SerialPortModule) {
        try {
            SerialPortModule = await import('serialport');
        } catch {
            throw new Error('serialport module not available. Run: npm install serialport');
        }
    }
    return SerialPortModule;
}

export interface PortInfo {
    path: string;
    manufacturer?: string;
    serialNumber?: string;
    pnpId?: string;
    friendlyName?: string;
}

export interface SerialConfig {
    path: string;
    baudRate: number;
    dataBits: 5 | 6 | 7 | 8;
    stopBits: 1 | 1.5 | 2;
    parity: 'none' | 'even' | 'odd' | 'mark' | 'space';
    rtscts: boolean;
    xon: boolean;
    xoff: boolean;
    dtr: boolean;
    rts: boolean;
}

export interface LineStatus {
    cts: boolean;
    dsr: boolean;
    dcd: boolean;
    ri?: boolean;
}

export class SerialManager extends EventEmitter {
    private port: any = null;
    private connected = false;
    private lineStatusInterval: ReturnType<typeof setInterval> | null = null;
    private rxBytes = 0;
    private txBytes = 0;

    async listPorts(): Promise<PortInfo[]> {
        const sp = await loadSerialPort();
        const ports = await sp.SerialPort.list();
        return ports.map((p: any) => ({
            path: p.path,
            manufacturer: p.manufacturer,
            serialNumber: p.serialNumber,
            pnpId: p.pnpId,
            friendlyName: p.friendlyName || p.manufacturer || ''
        }));
    }

    async connect(config: SerialConfig): Promise<void> {
        if (this.connected) {
            await this.disconnect();
        }

        const sp = await loadSerialPort();

        return new Promise((resolve, reject) => {
            this.port = new sp.SerialPort({
                path: config.path,
                baudRate: config.baudRate,
                dataBits: config.dataBits,
                stopBits: config.stopBits,
                parity: config.parity,
                rtscts: config.rtscts,
                xon: config.xon,
                xoff: config.xoff,
                autoOpen: false
            });

            this.port.open((err: Error | null) => {
                if (err) {
                    this.emit('error', err.message);
                    reject(err);
                    return;
                }

                this.connected = true;
                this.rxBytes = 0;
                this.txBytes = 0;

                // Set DTR/RTS
                this.port.set({ dtr: config.dtr, rts: config.rts }, () => {});

                this.port.on('data', (data: Buffer) => {
                    this.rxBytes += data.length;
                    this.emit('data', data, 'rx');
                    this.emit('counters', this.rxBytes, this.txBytes);
                });

                this.port.on('error', (err: Error) => {
                    this.emit('error', err.message);
                });

                this.port.on('close', () => {
                    this.cleanup();
                    this.emit('disconnected');
                });

                // Poll line status
                this.lineStatusInterval = setInterval(() => {
                    this.pollLineStatus();
                }, 250);

                this.emit('connected', config.path, config.baudRate);
                resolve();
            });
        });
    }

    async disconnect(): Promise<void> {
        if (!this.port || !this.connected) { return; }
        return new Promise((resolve) => {
            this.port.close(() => {
                // 'close' event handler already calls cleanup() and emits 'disconnected'
                resolve();
            });
        });
    }

    send(data: Buffer): void {
        if (!this.port || !this.connected) { return; }
        this.port.write(data, (err: Error | null) => {
            if (err) {
                this.emit('error', `Write error: ${err.message}`);
                return;
            }
            this.txBytes += data.length;
            this.emit('data', data, 'tx');
            this.emit('counters', this.rxBytes, this.txBytes);
        });
    }

    setDTR(state: boolean): void {
        if (!this.port || !this.connected) { return; }
        this.port.set({ dtr: state }, () => {});
    }

    setRTS(state: boolean): void {
        if (!this.port || !this.connected) { return; }
        this.port.set({ rts: state }, () => {});
    }

    isConnected(): boolean {
        return this.connected;
    }

    getCounters(): { rx: number; tx: number } {
        return { rx: this.rxBytes, tx: this.txBytes };
    }

    resetCounters(): void {
        this.rxBytes = 0;
        this.txBytes = 0;
        this.emit('counters', 0, 0);
    }

    private pollLineStatus(): void {
        if (!this.port || !this.connected) { return; }
        this.port.get((err: Error | null, status: any) => {
            if (!err && status) {
                this.emit('lineStatus', {
                    cts: status.cts ?? false,
                    dsr: status.dsr ?? false,
                    dcd: status.dcd ?? false,
                    ri: status.ri ?? false
                } as LineStatus);
            }
        });
    }

    /**
     * Auto-detect baud rate by trying common rates and scoring received data.
     * Returns the best matching baud rate or null if detection failed.
     */
    async autoDetectBaudRate(portPath: string): Promise<number | null> {
        const rates = [115200, 9600, 57600, 38400, 19200, 4800, 2400, 1200, 230400, 460800, 921600];
        const sp = await loadSerialPort();

        let bestRate: number | null = null;
        let bestScore = -1;

        for (const rate of rates) {
            try {
                const score = await this.probeBaudRate(sp, portPath, rate);
                this.emit('autoDetectProgress', rate, score);
                if (score > bestScore) {
                    bestScore = score;
                    bestRate = rate;
                }
                // If we got a high-confidence match, stop early
                if (score >= 0.85) { break; }
            } catch {
                // Port busy or error at this rate, skip
            }
        }

        return bestScore >= 0.15 ? bestRate : null;
    }

    private probeBaudRate(sp: any, portPath: string, baudRate: number): Promise<number> {
        return new Promise((resolve, reject) => {
            const probe = new sp.SerialPort({
                path: portPath,
                baudRate,
                dataBits: 8,
                stopBits: 1,
                parity: 'none' as const,
                autoOpen: false
            });

            let buf: number[] = [];
            const timeout = setTimeout(() => finish(), 400);

            const finish = () => {
                clearTimeout(timeout);
                try { probe.close(() => {}); } catch {}
                if (buf.length < 2) {
                    resolve(0);
                    return;
                }
                // Score: ratio of printable ASCII + common control chars
                let good = 0;
                for (const b of buf) {
                    if ((b >= 0x20 && b <= 0x7E) || b === 0x0A || b === 0x0D || b === 0x09) {
                        good++;
                    }
                }
                resolve(good / buf.length);
            };

            probe.on('data', (data: Buffer) => {
                for (const b of data) { buf.push(b); }
                if (buf.length >= 64) { finish(); }
            });

            probe.on('error', () => {
                clearTimeout(timeout);
                try { probe.close(() => {}); } catch {}
                reject(new Error('probe failed'));
            });

            probe.open((err: Error | null) => {
                if (err) {
                    clearTimeout(timeout);
                    reject(err);
                }
            });
        });
    }

    private cleanup(): void {
        this.connected = false;
        if (this.lineStatusInterval) {
            clearInterval(this.lineStatusInterval);
            this.lineStatusInterval = null;
        }
        this.port = null;
    }
}
