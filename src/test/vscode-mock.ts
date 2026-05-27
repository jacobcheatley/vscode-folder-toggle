// Minimal stand-in for the parts of the `vscode` module the provider uses,
// so treeProvider.ts can be unit-tested in plain Node via a vitest alias.
export class EventEmitter<T> {
  private listeners: Array<(e: T) => void> = [];
  readonly event = (listener: (e: T) => void) => {
    this.listeners.push(listener);
    return { dispose: () => {} };
  };
  fire(e?: T): void {
    for (const listener of this.listeners) listener(e as T);
  }
}

export enum TreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2,
}

export enum TreeItemCheckboxState {
  Unchecked = 0,
  Checked = 1,
}

export class TreeItem {
  id?: string;
  description?: string;
  checkboxState?: TreeItemCheckboxState;
  constructor(
    public label: string,
    public collapsibleState: TreeItemCollapsibleState = TreeItemCollapsibleState.None,
  ) {}
}
