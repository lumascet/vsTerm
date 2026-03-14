import * as vscode from 'vscode';
import { VsTermViewProvider } from './webviewProvider';
import { SerialManager } from './serialManager';

let serialManager: SerialManager;

export function activate(context: vscode.ExtensionContext) {
    serialManager = new SerialManager();
    const provider = new VsTermViewProvider(context.extensionUri, serialManager);

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider('vsterm.mainView', provider, {
            webviewOptions: { retainContextWhenHidden: true }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('vsterm.open', () => {
            vscode.commands.executeCommand('vsterm.mainView.focus');
        })
    );

    context.subscriptions.push({
        dispose: () => {
            provider.disposeAllSessions();
        }
    });
}

export function deactivate() {
    serialManager?.disconnect();
}
