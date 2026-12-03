import * as vscode from "vscode";
import { ChatViewProvider } from "./chatView";

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("OpenCode");
  const provider = new ChatViewProvider(context, output);

  context.subscriptions.push(
    output,
    provider,
    vscode.window.registerWebviewViewProvider("opencode.chat", provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("opencode.open", () => provider.openChat()),
    vscode.commands.registerCommand("opencode.newSession", () => {
      provider.newSession();
      void provider.openChat();
    }),
    vscode.commands.registerCommand("opencode.addSelection", () => provider.addSelection()),
    vscode.commands.registerCommand("opencode.addFile", (uri?: vscode.Uri) =>
      provider.addFile(uri),
    ),
    vscode.commands.registerCommand("opencode.restartServer", () => provider.restartServer()),
    vscode.commands.registerCommand("opencode.showLogs", () => output.show()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration("opencode.binaryPath") ||
        event.affectsConfiguration("opencode.server.args")
      ) {
        if (provider.isRunning) void provider.restartServer();
        return;
      }
      if (event.affectsConfiguration("opencode.showReasoning")) {
        provider.refreshView();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (provider.isRunning) void provider.restartServer();
    }),
  );
}

export function deactivate(): void {
  // The provider is disposed through context.subscriptions.
}
