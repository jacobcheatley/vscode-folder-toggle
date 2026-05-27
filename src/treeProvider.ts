import * as vscode from "vscode";
import { FolderEntry } from "./workspaceFile";
import { FolderState } from "./state";

export interface FolderNode {
  entry: FolderEntry;
  active: boolean;
}

export class FolderToggleProvider implements vscode.TreeDataProvider<FolderNode> {
  private nodes: FolderNode[] = [];
  private byPath = new Map<string, FolderNode>();
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<FolderNode | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  getChildren(): FolderNode[] {
    return [...this.nodes];
  }

  getTreeItem(node: FolderNode): vscode.TreeItem {
    const label = node.entry.name ?? node.entry.path.split("/").pop() ?? node.entry.path;
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.id = node.entry.path;
    item.description = node.entry.path;
    item.checkboxState = node.active
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked;
    return item;
  }

  /** Structural update: rebuild the node list and refresh the whole view. */
  setFolders(states: FolderState[]): void {
    this.nodes = states.map((s) => ({ entry: s.entry, active: s.active }));
    this.byPath = new Map(this.nodes.map((n) => [n.entry.path, n]));
    this._onDidChangeTreeData.fire();
  }

  /** Granular update: flip one node's state and refresh only that row. */
  setActive(path: string, active: boolean): void {
    const node = this.byPath.get(path);
    if (!node || node.active === active) return;
    node.active = active;
    this._onDidChangeTreeData.fire(node);
  }

  getActivePaths(): string[] {
    return this.nodes.filter((n) => n.active).map((n) => n.entry.path);
  }
}
