# Granular Tree Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make folder-checkbox toggles instant and shift-free by rendering only the affected rows: toggles update an in-memory model and persist without re-rendering, and external changes are diffed into granular per-row updates (full rebuild only when the folder set changes).

**Architecture:** The provider holds stable per-path node objects and exposes `setActive(path, active)` (fires one node) and `setFolders(states)` (rebuilds, fires undefined). A vscode-free coordinator owns the authoritative in-memory model (`sidecar` + `active` set), serializes all IO, persists toggles without touching the view (VSCode owns the optimistic checkbox), and diffs external refreshes into granular or structural view calls. A content guard skips refreshes caused by our own writes.

**Tech Stack:** TypeScript, VSCode Extension API (≥1.120), jsonc-parser, esbuild, vitest. The provider becomes unit-testable via a small `vscode` mock aliased in vitest.

---

## File Structure

| File | Responsibility | vscode? |
|------|----------------|---------|
| `src/treeProvider.ts` | Stable nodes; `setActive` (granular) + `setFolders` (structural) | Yes |
| `src/test/vscode-mock.ts` | Minimal vscode stub for unit-testing the provider | n/a (test) |
| `vitest.config.ts` | Alias `vscode` → the mock for tests | n/a |
| `src/controller.ts` | In-memory model, serialized IO, toggle=persist-only, diff→granular/structural | No |
| `src/extension.ts` | Wire events to coordinator; provide view + IO deps | Yes |
| `src/treeProvider.test.ts` | Provider unit tests (via mock) | No (mock) |
| `src/controller.test.ts` | Coordinator unit tests (fake view + IO) | No |

`src/workspaceFile.ts` and `src/state.ts` are unchanged.

---

## Task 1: Provider — stable nodes + granular fire

**Files:**
- Create: `src/test/vscode-mock.ts`
- Modify: `vitest.config.ts`
- Rewrite: `src/treeProvider.ts`
- Create: `src/treeProvider.test.ts`

- [ ] **Step 1: Create the vscode mock `src/test/vscode-mock.ts`**

Only the surface the provider uses. `EventEmitter` records listeners so tests can observe fires.

```ts
// Minimal stand-in for the parts of the `vscode` module the provider uses,
// so treeProvider.ts can be unit-tested in plain Node via a vitest alias.
export class EventEmitter<T> {
  private listeners: Array<(e: T) => void> = [];
  readonly event = (listener: (e: T) => void) => {
    this.listeners.push(listener);
    return { dispose: () => {} };
  };
  fire(e: T): void {
    for (const listener of this.listeners) listener(e);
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
```

- [ ] **Step 2: Alias `vscode` to the mock in `vitest.config.ts`**

Replace the file contents with:

```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: {
      vscode: fileURLToPath(new URL("./src/test/vscode-mock.ts", import.meta.url)),
    },
  },
});
```

- [ ] **Step 3: Write the failing provider test `src/treeProvider.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { FolderToggleProvider, FolderNode } from "./treeProvider";
import { FolderState } from "./state";
import { TreeItemCheckboxState } from "./test/vscode-mock";

function states(...specs: [string, boolean][]): FolderState[] {
  return specs.map(([path, active]) => ({ entry: { name: path, path }, active }));
}

describe("FolderToggleProvider", () => {
  it("setFolders builds children and fires undefined", () => {
    const p = new FolderToggleProvider();
    const fired: Array<FolderNode | void> = [];
    p.onDidChangeTreeData((e) => fired.push(e));

    p.setFolders(states(["a", true], ["b", false]));

    expect(p.getChildren().map((n) => n.entry.path)).toEqual(["a", "b"]);
    expect(fired).toEqual([undefined]);
  });

  it("getTreeItem reflects node active state as checkboxState", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", true], ["b", false]));
    const [a, b] = p.getChildren();
    expect(p.getTreeItem(a).checkboxState).toBe(TreeItemCheckboxState.Checked);
    expect(p.getTreeItem(b).checkboxState).toBe(TreeItemCheckboxState.Unchecked);
    expect(p.getTreeItem(a).id).toBe("a");
  });

  it("setActive mutates only the target node and fires that node", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", false], ["b", false]));
    const fired: Array<FolderNode | void> = [];
    p.onDidChangeTreeData((e) => fired.push(e));

    p.setActive("a", true);

    expect(fired.length).toBe(1);
    expect((fired[0] as FolderNode).entry.path).toBe("a");
    expect(p.getChildren()[0].active).toBe(true);
    expect(p.getChildren()[1].active).toBe(false);
  });

  it("setActive is a no-op when the state is unchanged", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", true]));
    const fired: Array<FolderNode | void> = [];
    p.onDidChangeTreeData((e) => fired.push(e));

    p.setActive("a", true);
    p.setActive("missing", true);

    expect(fired).toEqual([]);
  });

  it("keeps stable node identity across setActive", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", false]));
    const before = p.getChildren()[0];
    p.setActive("a", true);
    expect(p.getChildren()[0]).toBe(before);
  });

  it("getActivePaths returns active paths in node order", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", true], ["b", false], ["c", true]));
    expect(p.getActivePaths()).toEqual(["a", "c"]);
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npm test -- treeProvider`
Expected: FAIL — `setFolders`/`setActive`/`getActivePaths`/`FolderNode` not exported (current provider has `setStates`).

- [ ] **Step 5: Rewrite `src/treeProvider.ts`**

```ts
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
    return this.nodes;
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
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm test -- treeProvider`
Expected: PASS (6 tests).

- [ ] **Step 7: Commit**

```bash
git add src/treeProvider.ts src/treeProvider.test.ts src/test/vscode-mock.ts vitest.config.ts
git commit -m "feat: granular tree provider with stable nodes and setActive"
```

---

## Task 2: Coordinator — in-memory model, toggle persist-only, diff

**Files:**
- Rewrite: `src/controller.ts`
- Rewrite: `src/controller.test.ts`

- [ ] **Step 1: Rewrite `src/controller.test.ts` (write the new failing tests)**

```ts
import { describe, it, expect } from "vitest";
import { FolderToggleController, CoordinatorDeps } from "./controller";
import { readActivePaths, readSidecar } from "./workspaceFile";
import { FolderState } from "./state";

const FIXTURE = `{
\t"folders": [
\t\t{ "name": "a", "path": "p/a" }
\t],
\t"settings": {
\t\t"folderToggle.folders": [
\t\t\t{ "name": "a", "path": "p/a" },
\t\t\t{ "name": "b", "path": "p/b" },
\t\t\t{ "name": "c", "path": "p/c" }
\t\t],
\t\t"peacock.color": "#ff3d00"
\t}
}`;

// Same path set as FIXTURE's sidecar, but folders now also has b active.
const EXTERNAL_FLIP = `{
\t"folders": [
\t\t{ "name": "a", "path": "p/a" },
\t\t{ "name": "b", "path": "p/b" }
\t],
\t"settings": {
\t\t"folderToggle.folders": [
\t\t\t{ "name": "a", "path": "p/a" },
\t\t\t{ "name": "b", "path": "p/b" },
\t\t\t{ "name": "c", "path": "p/c" }
\t\t]
\t}
}`;

interface Harness {
  deps: CoordinatorDeps;
  file: () => string | null;
  writes: () => number;
  setActiveCalls: Array<[string, boolean]>;
  setFoldersCalls: FolderState[][];
  errors: string[];
}

function makeHarness(initial: string | null): Harness {
  let file = initial;
  let writes = 0;
  const setActiveCalls: Array<[string, boolean]> = [];
  const setFoldersCalls: FolderState[][] = [];
  const errors: string[] = [];
  const deps: CoordinatorDeps = {
    getText: async () => file,
    setText: async (text) => {
      file = text;
      writes++;
    },
    view: {
      setActive: (path, active) => setActiveCalls.push([path, active]),
      setFolders: (states) => setFoldersCalls.push(states),
    },
    reportError: (message) => errors.push(message),
  };
  return { deps, file: () => file, writes: () => writes, setActiveCalls, setFoldersCalls, errors };
}

describe("FolderToggleController", () => {
  it("initial refresh renders structurally (setFolders)", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    expect(h.setFoldersCalls.length).toBe(1);
    expect(h.setFoldersCalls[0].filter((s) => s.active).map((s) => s.entry.path)).toEqual(["p/a"]);
  });

  it("toggle persists the file and does NOT call the view", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    h.setActiveCalls.length = 0;
    h.setFoldersCalls.length = 0;

    await c.toggle([{ path: "p/b", checked: true }]);

    expect(readActivePaths(h.file()!)).toEqual(["p/a", "p/b"]);
    expect(h.setActiveCalls).toEqual([]);
    expect(h.setFoldersCalls).toEqual([]);
  });

  it("rapid sequential toggles converge to the correct file", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    await c.toggle([{ path: "p/c", checked: true }]);
    await c.toggle([{ path: "p/b", checked: true }]);
    // sidecar order preserved regardless of click order
    expect(readActivePaths(h.file()!)).toEqual(["p/a", "p/b", "p/c"]);
  });

  it("toggle off removes from folders, keeps sidecar entry", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    await c.toggle([{ path: "p/a", checked: false }]);
    expect(readActivePaths(h.file()!)).toEqual([]);
    expect(readSidecar(h.file()!).map((e) => e.path)).toEqual(["p/a", "p/b", "p/c"]);
  });

  it("external active-flip (same path set) updates granularly", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    h.setActiveCalls.length = 0;
    h.setFoldersCalls.length = 0;

    await h.deps.setText(EXTERNAL_FLIP); // external edit enables b
    await c.refresh();

    expect(h.setActiveCalls).toEqual([["p/b", true]]);
    expect(h.setFoldersCalls).toEqual([]);
  });

  it("external folder add triggers a structural rebuild", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    h.setActiveCalls.length = 0;
    h.setFoldersCalls.length = 0;

    // A new folder appears that the sidecar doesn't know about.
    const added = `{
\t"folders": [
\t\t{ "name": "a", "path": "p/a" },
\t\t{ "name": "d", "path": "p/d" }
\t],
\t"settings": {
\t\t"folderToggle.folders": [
\t\t\t{ "name": "a", "path": "p/a" },
\t\t\t{ "name": "b", "path": "p/b" },
\t\t\t{ "name": "c", "path": "p/c" }
\t\t]
\t}
}`;
    await h.deps.setText(added);
    await c.refresh();

    expect(h.setFoldersCalls.length).toBe(1);
    expect(h.setFoldersCalls[0].map((s) => s.entry.path)).toEqual(["p/a", "p/b", "p/c", "p/d"]);
  });

  it("ignores a refresh caused by our own write (self-write guard)", async () => {
    const h = makeHarness(FIXTURE);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    await c.toggle([{ path: "p/b", checked: true }]);
    const writesAfter = h.writes();
    h.setActiveCalls.length = 0;
    h.setFoldersCalls.length = 0;

    await c.refresh(); // simulates the watcher refresh after our write

    expect(h.setActiveCalls).toEqual([]);
    expect(h.setFoldersCalls).toEqual([]);
    expect(h.writes()).toBe(writesAfter);
    expect(readActivePaths(h.file()!)).toEqual(["p/a", "p/b"]);
  });

  it("auto-registers missing folders on refresh and persists them", async () => {
    const noSidecar = `{
\t"folders": [
\t\t{ "name": "x", "path": "p/x" },
\t\t{ "name": "y", "path": "p/y" }
\t]
}`;
    const h = makeHarness(noSidecar);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    expect(readSidecar(h.file()!).map((e) => e.path)).toEqual(["p/x", "p/y"]);
    expect(h.setFoldersCalls.length).toBe(1);
  });

  it("registerAll populates the sidecar from current folders when empty", async () => {
    const noSidecar = `{
\t"folders": [
\t\t{ "name": "x", "path": "p/x" }
\t]
}`;
    const h = makeHarness(noSidecar);
    const c = new FolderToggleController(h.deps);
    await c.registerAll();
    expect(readSidecar(h.file()!).map((e) => e.path)).toEqual(["p/x"]);
  });

  it("clears the tree and writes nothing when there is no workspace", async () => {
    const h = makeHarness(null);
    const c = new FolderToggleController(h.deps);
    await c.refresh();
    expect(h.setFoldersCalls.at(-1)).toEqual([]);
    expect(h.writes()).toBe(0);
  });

  it("reports errors instead of throwing", async () => {
    const errors: string[] = [];
    const deps: CoordinatorDeps = {
      getText: async () => {
        throw new Error("disk gone");
      },
      setText: async () => {},
      view: { setActive: () => {}, setFolders: () => {} },
      reportError: (m) => errors.push(m),
    };
    const c = new FolderToggleController(deps);
    await expect(c.refresh()).resolves.toBeUndefined();
    expect(errors[0]).toContain("failed to sync");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- controller`
Expected: FAIL — the current `controller.ts` exports `ControllerDeps`/`render`, not `CoordinatorDeps`/`view`; `setActive`/`setFolders` expectations unmet.

- [ ] **Step 3: Rewrite `src/controller.ts`**

```ts
import {
  readSidecar,
  readFolders,
  writeSidecar,
  applyActiveSet,
  FolderEntry,
} from "./workspaceFile";
import { reconcile, FolderState } from "./state";

/** The view operations the coordinator drives. */
export interface CoordinatorView {
  setActive(path: string, active: boolean): void; // granular: one row
  setFolders(states: FolderState[]): void; // structural: rebuild
}

export interface CoordinatorDeps {
  getText(): Promise<string | null>; // workspace file text, or null if none/untitled
  setText(text: string): Promise<void>;
  view: CoordinatorView;
  reportError(message: string): void;
}

export interface CheckboxChange {
  path: string;
  checked: boolean;
}

/**
 * Owns the authoritative in-memory model and all IO. Every mutation/refresh
 * runs on a single serialized queue. Toggles update the model and persist the
 * file WITHOUT touching the view (VSCode already reflects the click). External
 * refreshes are diffed into granular `setActive` calls, falling back to a
 * structural `setFolders` only when the set of folders changes.
 */
export class FolderToggleController {
  private sidecar: FolderEntry[] = [];
  private active = new Set<string>();
  private lastWritten: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: CoordinatorDeps) {}

  refresh(): Promise<void> {
    return this.enqueue(() => this.doRefresh());
  }

  toggle(changes: CheckboxChange[]): Promise<void> {
    return this.enqueue(() => this.doToggle(changes));
  }

  registerAll(): Promise<void> {
    return this.enqueue(() => this.doRegisterAll());
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work, work);
    return this.queue;
  }

  private async doToggle(changes: CheckboxChange[]): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) return;
      for (const change of changes) {
        if (change.checked) this.active.add(change.path);
        else this.active.delete(change.path);
      }
      const activePaths = this.sidecar
        .map((e) => e.path)
        .filter((p) => this.active.has(p));
      await this.persist(applyActiveSet(text, this.sidecar, activePaths));
      // No view call: VSCode already shows the click and the model matches it.
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to toggle folder: ${err}`);
    }
  }

  private async doRefresh(): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) {
        this.sidecar = [];
        this.active = new Set();
        this.deps.view.setFolders([]);
        return;
      }
      if (text === this.lastWritten) return; // our own write — already reflected
      await this.reconcileInto(text);
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to sync workspace folders: ${err}`);
    }
  }

  private async doRegisterAll(): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) return;
      await this.reconcileInto(text);
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to add workspace folders: ${err}`);
    }
  }

  /**
   * Reconcile `text`, diff against the model to drive the view granularly or
   * structurally, update the model, and persist any auto-register growth.
   */
  private async reconcileInto(text: string): Promise<void> {
    const fileSidecar = readSidecar(text);
    const { sidecar, states } = reconcile(fileSidecar, readFolders(text));

    const nextPaths = sidecar.map((e) => e.path);
    const curPaths = this.sidecar.map((e) => e.path);
    const samePathSet =
      nextPaths.length === curPaths.length && nextPaths.every((p, i) => p === curPaths[i]);

    if (samePathSet) {
      for (const state of states) {
        if (this.active.has(state.entry.path) !== state.active) {
          this.deps.view.setActive(state.entry.path, state.active);
        }
      }
    } else {
      this.deps.view.setFolders(states);
    }

    this.sidecar = sidecar;
    this.active = new Set(states.filter((s) => s.active).map((s) => s.entry.path));

    if (sidecar.length !== fileSidecar.length) {
      await this.persist(writeSidecar(text, sidecar));
    }
  }

  private async persist(text: string): Promise<void> {
    this.lastWritten = text;
    await this.deps.setText(text);
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- controller`
Expected: PASS (11 tests).

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: PASS — `workspaceFile`, `state`, `treeProvider`, `controller` all green.

- [ ] **Step 6: Commit**

```bash
git add src/controller.ts src/controller.test.ts
git commit -m "feat: in-memory model with toggle persist-only and granular diff"
```

---

## Task 3: Rewire activation

**Files:**
- Rewrite: `src/extension.ts`

- [ ] **Step 1: Rewrite `src/extension.ts`**

```ts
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
      if (!uri) return;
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
```

Note: `e.items` is typed `ReadonlyArray<[FolderNode, TreeItemCheckboxState]>` because the provider is `TreeDataProvider<FolderNode>`, so `node.entry.path` is the folder path.

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Build the bundle**

Run: `npm run build`
Expected: `dist/extension.js` produced, no errors.

- [ ] **Step 4: Smoke-load the bundle**

Run:
```bash
node -e '
const Module=require("module"); const orig=Module._load;
Module._load=function(r){ if(r==="vscode") return {window:{createTreeView:()=>({onDidChangeCheckboxState:()=>({})})},workspace:{onDidChangeWorkspaceFolders:()=>({}),workspaceFile:undefined},commands:{registerCommand:()=>({})},EventEmitter:class{constructor(){this.event=()=>({})}},TreeItem:class{},TreeItemCheckboxState:{Checked:1,Unchecked:0},Uri:{}}; return orig.apply(this,arguments); };
const e=require("./dist/extension.js"); console.log("loaded OK; exports:",Object.keys(e));
'
```
Expected: `loaded OK; exports: [ 'activate', 'deactivate' ]`

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: PASS (all suites green).

- [ ] **Step 6: Commit**

```bash
git add src/extension.ts
git commit -m "refactor: wire granular view updates into activation"
```

---

## Task 4: Manual host verification

**Files:** none (manual).

- [ ] **Step 1: Launch the Extension Host**

Press F5 (Run Extension). Open a multiroot `.code-workspace` that has a
`folderToggle.folders` sidecar with several folders.

- [ ] **Step 2: Verify shift-free rapid toggling**

Click several checkboxes in quick succession. Confirm:
1. Every click registers and the checkbox stays toggled (no revert).
2. Only the clicked row changes — the view does not scroll, collapse, or shift.
3. The `.code-workspace` `folders` array reflects all toggles, in sidecar order.

- [ ] **Step 3: Verify external + structural updates**

1. Edit the `.code-workspace` `folders` array by hand (enable/disable a folder)
   and save → only that checkbox updates (no full-view flush).
2. Run **Add All Workspace Folders** (title `＋` button) → the list rebuilds
   (structural refresh is expected here).
3. Add a brand-new folder to the workspace → it appears (structural refresh).

---

## Self-Review

- **Spec coverage:** Provider stable nodes + `setActive`/`setFolders` → Task 1; coordinator in-memory model + toggle-persist-only + diff (granular/structural) + self-write guard → Task 2; wiring (view deps, no debounce) → Task 3; structural-only-on-folder-set-change → encoded in `reconcileInto`'s `samePathSet` branch (Task 2); error handling via `reportError` → Tasks 2/3; testing (coordinator fake view/IO, provider via mock) → Tasks 1/2; manual host checks → Task 4. All covered.
- **Placeholder scan:** No TBD/TODO; every code/test step shows full content.
- **Type consistency:** `FolderNode { entry, active }` (Task 1) used by provider and `e.items` mapping (Task 3). `CoordinatorView { setActive, setFolders }`, `CoordinatorDeps { getText, setText, view, reportError }`, `CheckboxChange { path, checked }` defined in Task 2 and matched by the harness (Task 2) and the extension deps (Task 3). `setFolders(states: FolderState[])` consistent across provider, view interface, and controller. The provider's removed `setStates` is fully replaced — no caller references it (extension rewritten in Task 3).
