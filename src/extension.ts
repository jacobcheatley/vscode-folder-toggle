import * as vscode from "vscode";
import { TextDecoder, TextEncoder } from "util";
import { FolderToggleProvider } from "./treeProvider";
import { FolderToggleController } from "./controller";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function activate(context: vscode.ExtensionContext): void {
  const provider = new FolderToggleProvider();
  const treeView = vscode.window.createTreeView("folderToggle.view", {
    treeDataProvider: provider,
  });
  context.subscriptions.push(treeView);

  const controller = new FolderToggleController({
    getText: async () => {
      const uri = vscode.workspace.workspaceFile;
      if (!uri || uri.scheme === "untitled") return null;
      return decoder.decode(await vscode.workspace.fs.readFile(uri));
    },
    setText: async (text) => {
      const uri = vscode.workspace.workspaceFile;
      if (!uri || uri.scheme === "untitled") return;
      await vscode.workspace.fs.writeFile(uri, encoder.encode(text));
    },
    view: {
      setActive: (path, active) => provider.setActive(path, active),
      setFolders: (states) => provider.setFolders(states),
    },
    reportError: (message) => {
      console.error(message);
      vscode.window.showErrorMessage(message);
    },
  });

  treeView.onDidChangeCheckboxState(
    (e) => {
      const changes = e.items.map(([node, checkboxState]) => ({
        path: node.entry.path,
        checked: checkboxState === vscode.TreeItemCheckboxState.Checked,
      }));
      void controller.toggle(changes);
    },
    null,
    context.subscriptions,
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("folderToggle.registerAllFolders", () =>
      void controller.registerAll(),
    ),
  );

  // The controller serializes refreshes and skips ones caused by our own
  // writes, so the watcher + folders-change events need no debounce.
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => void controller.refresh()),
  );

  if (vscode.workspace.workspaceFile) {
    const watcher = vscode.workspace.createFileSystemWatcher(
      vscode.workspace.workspaceFile.fsPath,
    );
    watcher.onDidChange(() => void controller.refresh());
    context.subscriptions.push(watcher);
  }

  void controller.refresh();
}

export function deactivate(): void {
  // disposal handled via context.subscriptions
}
