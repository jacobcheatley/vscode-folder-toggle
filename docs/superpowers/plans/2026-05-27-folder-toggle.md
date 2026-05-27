# Folder Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A VSCode extension that shows a checkbox checklist of a multiroot workspace's folders in the Explorer sidebar, toggling each in/out of the `.code-workspace` `folders` array via a format-preserving file rewrite.

**Architecture:** A sidecar key `settings."folderToggle.folders"` in the `.code-workspace` holds the canonical, ordered universe of toggleable folders. Active state is derived: a folder is active iff its `path` is in the real top-level `folders` array. Toggling rebuilds `folders` as the sidecar filtered to active entries, written back with `jsonc-parser` so tabs/comments/other settings stay intact. Two pure modules (`workspaceFile`, `state`) hold all logic and are unit-tested with vitest; two thin `vscode`-bound modules (`treeProvider`, `extension`) do the wiring.

**Tech Stack:** TypeScript, VSCode Extension API (≥1.72 for `TreeItemCheckboxState`), `jsonc-parser`, esbuild (bundle), vitest (unit tests).

---

## File Structure

| File | Responsibility | Imports `vscode`? |
|------|----------------|-------------------|
| `package.json` | Extension manifest: view contribution, activation, deps | n/a |
| `tsconfig.json` | TS compiler config | n/a |
| `esbuild.js` | Bundle `src/extension.ts` → `dist/extension.js` | n/a |
| `vitest.config.ts` | Test config | n/a |
| `src/workspaceFile.ts` | Parse sidecar + active paths; format-preserving writes | **No** |
| `src/workspaceFile.test.ts` | Unit tests for parse + write | No |
| `src/state.ts` | Reconcile (auto-register), derive states, compute active set | **No** |
| `src/state.test.ts` | Unit tests for state logic | No |
| `src/treeProvider.ts` | `TreeDataProvider` with checkbox items | Yes |
| `src/extension.ts` | Activation: register view, checkbox handler, watchers | Yes |

`workspaceFile.ts` and `state.ts` MUST NOT import `vscode`, so they run under vitest in plain Node.

---

## Task 1: Scaffold the extension project

**Files:**
- Create: `package.json`, `tsconfig.json`, `esbuild.js`, `vitest.config.ts`, `.vscodeignore`, `.gitignore`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "folder-toggle",
  "displayName": "Folder Toggle",
  "description": "Checkbox checklist to include/exclude folders in a multiroot .code-workspace.",
  "version": "0.0.1",
  "publisher": "jacobcheatley",
  "engines": { "vscode": "^1.72.0" },
  "categories": ["Other"],
  "main": "./dist/extension.js",
  "activationEvents": ["onView:folderToggle.view", "workspaceContains:**/*.code-workspace"],
  "contributes": {
    "views": {
      "explorer": [
        {
          "id": "folderToggle.view",
          "name": "Workspace Folders",
          "contextualTitle": "Folder Toggle"
        }
      ]
    },
    "viewsWelcome": [
      {
        "view": "folderToggle.view",
        "contents": "Folder Toggle needs an open multiroot workspace (.code-workspace file).\nOpen one, then add folders to the \"folderToggle.folders\" list in its settings."
      }
    ]
  },
  "scripts": {
    "build": "node esbuild.js",
    "watch": "node esbuild.js --watch",
    "test": "vitest run",
    "vscode:prepublish": "node esbuild.js --production"
  },
  "dependencies": {
    "jsonc-parser": "^3.3.1"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "@types/vscode": "^1.72.0",
    "esbuild": "^0.21.0",
    "typescript": "^5.4.0",
    "vitest": "^1.6.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "target": "ES2021",
    "lib": ["ES2021"],
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "sourceMap": true
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
```

- [ ] **Step 3: Create `esbuild.js`**

```js
const esbuild = require("esbuild");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

async function main() {
  const ctx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    outfile: "dist/extension.js",
    external: ["vscode"],
    sourcemap: !production,
    minify: production,
  });
  if (watch) {
    await ctx.watch();
  } else {
    await ctx.rebuild();
    await ctx.dispose();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

- [ ] **Step 4: Create `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
```

- [ ] **Step 5: Create `.gitignore`**

```
node_modules/
dist/
*.vsix
```

- [ ] **Step 6: Create `.vscodeignore`**

```
.vscode/**
src/**
node_modules/**
esbuild.js
vitest.config.ts
tsconfig.json
docs/**
**/*.test.ts
```

- [ ] **Step 7: Install dependencies**

Run: `npm install`
Expected: `node_modules` populated, no errors. (Network access required.)

- [ ] **Step 8: Verify the build runs**

Run: `npm run build`
Expected: creates `dist/extension.js` — but it will FAIL now because `src/extension.ts` does not exist yet. That's fine; this step only confirms the toolchain wiring. Skip the failure and move on; the build is re-run for real in Task 6.

- [ ] **Step 9: Commit**

```bash
git add package.json tsconfig.json esbuild.js vitest.config.ts .gitignore .vscodeignore
git commit -m "chore: scaffold folder-toggle extension"
```

---

## Task 2: Read sidecar + active paths (pure)

**Files:**
- Create: `src/workspaceFile.ts`
- Test: `src/workspaceFile.test.ts`

The `.code-workspace` is JSONC (comments allowed). Reading uses `jsonc-parser`'s `parse`, which ignores comments. The sidecar key is the literal string `"folderToggle.folders"` inside `settings` (the dot is part of the key, not a path separator).

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from "vitest";
import { readSidecar, readFolders, readActivePaths, FolderEntry } from "./workspaceFile";

const FIXTURE = `{
\t// leading comment
\t"folders": [
\t\t{ "name": "✅ tasks", "path": "repo/.tasks" },
\t\t{ "name": "🧪 video", "path": "repo/video-tester" }
\t],
\t"settings": {
\t\t"folderToggle.folders": [
\t\t\t{ "name": "✅ tasks", "path": "repo/.tasks" },
\t\t\t{ "name": "🎬 ingest", "path": "repo/projects/ingest" },
\t\t\t{ "name": "🧪 video", "path": "repo/video-tester" }
\t\t],
\t\t"peacock.color": "#ff3d00"
\t}
}`;

describe("readSidecar", () => {
  it("returns the sidecar list in order", () => {
    const result = readSidecar(FIXTURE);
    expect(result.map((e) => e.path)).toEqual([
      "repo/.tasks",
      "repo/projects/ingest",
      "repo/video-tester",
    ]);
    expect(result[1].name).toBe("🎬 ingest");
  });

  it("returns [] when the sidecar key is absent", () => {
    expect(readSidecar(`{ "folders": [] }`)).toEqual([]);
  });

  it("dedupes by path, first occurrence wins", () => {
    const text = `{ "settings": { "folderToggle.folders": [
      { "name": "a", "path": "p" }, { "name": "b", "path": "p" }
    ] } }`;
    const result = readSidecar(text);
    expect(result).toEqual<FolderEntry[]>([{ name: "a", path: "p" }]);
  });
});

describe("readFolders", () => {
  it("returns full folder entries (name + path) from the top-level folders array", () => {
    expect(readFolders(FIXTURE)).toEqual<FolderEntry[]>([
      { name: "✅ tasks", path: "repo/.tasks" },
      { name: "🧪 video", path: "repo/video-tester" },
    ]);
  });

  it("returns [] when folders is absent", () => {
    expect(readFolders(`{}`)).toEqual([]);
  });
});

describe("readActivePaths", () => {
  it("returns paths from the top-level folders array", () => {
    expect(readActivePaths(FIXTURE)).toEqual(["repo/.tasks", "repo/video-tester"]);
  });

  it("returns [] when folders is absent", () => {
    expect(readActivePaths(`{}`)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- workspaceFile`
Expected: FAIL — `Cannot find module './workspaceFile'`.

- [ ] **Step 3: Write minimal implementation**

```ts
import { parse } from "jsonc-parser";

export interface FolderEntry {
  name?: string;
  path: string;
}

const SIDECAR_KEY = "folderToggle.folders";

function dedupeByPath(entries: FolderEntry[]): FolderEntry[] {
  const seen = new Set<string>();
  const out: FolderEntry[] = [];
  for (const e of entries) {
    if (!e || typeof e.path !== "string" || seen.has(e.path)) continue;
    seen.add(e.path);
    out.push(e.name === undefined ? { path: e.path } : { name: e.name, path: e.path });
  }
  return out;
}

export function readSidecar(fileText: string): FolderEntry[] {
  const obj = parse(fileText) ?? {};
  const raw = obj?.settings?.[SIDECAR_KEY];
  if (!Array.isArray(raw)) return [];
  return dedupeByPath(raw as FolderEntry[]);
}

export function readFolders(fileText: string): FolderEntry[] {
  const obj = parse(fileText) ?? {};
  const folders = obj?.folders;
  if (!Array.isArray(folders)) return [];
  return (folders as FolderEntry[])
    .filter((f) => f && typeof f.path === "string")
    .map((f) => (f.name === undefined ? { path: f.path } : { name: f.name, path: f.path }));
}

export function readActivePaths(fileText: string): string[] {
  return readFolders(fileText).map((f) => f.path);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- workspaceFile`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/workspaceFile.ts src/workspaceFile.test.ts
git commit -m "feat: read sidecar and active paths from workspace file"
```

---

## Task 3: Format-preserving writes (pure)

**Files:**
- Modify: `src/workspaceFile.ts`
- Modify: `src/workspaceFile.test.ts`

Writes use `jsonc-parser`'s `modify` + `applyEdits`, which surgically edit a single JSON node and leave the rest of the file (comments, tabs, other keys) untouched. `formattingOptions` uses tabs to match the existing `.code-workspace` style.

- [ ] **Step 1: Write the failing test (append to `src/workspaceFile.test.ts`)**

```ts
import { writeFolders, writeSidecar, applyActiveSet } from "./workspaceFile";

describe("applyActiveSet", () => {
  it("rebuilds folders as sidecar filtered to active, in sidecar order", () => {
    const sidecar: FolderEntry[] = [
      { name: "✅ tasks", path: "repo/.tasks" },
      { name: "🎬 ingest", path: "repo/projects/ingest" },
      { name: "🧪 video", path: "repo/video-tester" },
    ];
    const out = applyActiveSet(FIXTURE, sidecar, ["repo/video-tester", "repo/.tasks"]);
    expect(readActivePaths(out)).toEqual(["repo/.tasks", "repo/video-tester"]);
  });

  it("preserves comments and other settings", () => {
    const out = applyActiveSet(FIXTURE, readSidecar(FIXTURE), []);
    expect(out).toContain("// leading comment");
    expect(out).toContain('"peacock.color": "#ff3d00"');
    expect(readActivePaths(out)).toEqual([]);
  });

  it("uses tabs for inserted indentation", () => {
    const out = applyActiveSet(FIXTURE, readSidecar(FIXTURE), ["repo/.tasks"]);
    // the inserted folders entry should be tab-indented, never space-indented
    expect(out).not.toMatch(/\n {2,}"path"/);
  });
});

describe("writeSidecar", () => {
  it("replaces the sidecar list and round-trips via readSidecar", () => {
    const next: FolderEntry[] = [{ name: "x", path: "p/x" }];
    const out = writeSidecar(FIXTURE, next);
    expect(readSidecar(out)).toEqual(next);
    expect(out).toContain('"peacock.color": "#ff3d00"');
  });

  it("creates settings + key when absent", () => {
    const out = writeSidecar(`{ "folders": [] }`, [{ name: "x", path: "p" }]);
    expect(readSidecar(out)).toEqual([{ name: "x", path: "p" }]);
  });
});

describe("writeFolders", () => {
  it("replaces the top-level folders array", () => {
    const out = writeFolders(FIXTURE, [{ name: "only", path: "repo/.tasks" }]);
    expect(readActivePaths(out)).toEqual(["repo/.tasks"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- workspaceFile`
Expected: FAIL — `writeFolders`/`writeSidecar`/`applyActiveSet` not exported.

- [ ] **Step 3: Write minimal implementation (append to `src/workspaceFile.ts`)**

```ts
import { modify, applyEdits, type FormattingOptions } from "jsonc-parser";

const FORMATTING: FormattingOptions = { insertSpaces: false, tabSize: 1 };

export function writeFolders(fileText: string, folders: FolderEntry[]): string {
  const edits = modify(fileText, ["folders"], folders, { formattingOptions: FORMATTING });
  return applyEdits(fileText, edits);
}

export function writeSidecar(fileText: string, sidecar: FolderEntry[]): string {
  const edits = modify(fileText, ["settings", SIDECAR_KEY], sidecar, {
    formattingOptions: FORMATTING,
  });
  return applyEdits(fileText, edits);
}

export function applyActiveSet(
  fileText: string,
  sidecar: FolderEntry[],
  activePaths: string[],
): string {
  const activeSet = new Set(activePaths);
  const active = sidecar.filter((e) => activeSet.has(e.path));
  return writeFolders(fileText, active);
}
```

Update the top `import { parse } from "jsonc-parser";` line if your style prefers a single combined import; keeping two import statements is fine.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- workspaceFile`
Expected: PASS (all workspaceFile tests).

- [ ] **Step 5: Commit**

```bash
git add src/workspaceFile.ts src/workspaceFile.test.ts
git commit -m "feat: format-preserving folder + sidecar writes"
```

---

## Task 4: State reconcile + active computation (pure)

**Files:**
- Create: `src/state.ts`
- Test: `src/state.test.ts`

`reconcile` implements auto-registration: any currently-active path missing from the sidecar is appended (preserving order), so nothing is silently lost. It returns the possibly-extended sidecar plus a `FolderState[]` in sidecar order. `toggleActivePaths` computes the new active-path list after a single checkbox change.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from "vitest";
import { reconcile, toggleActivePaths } from "./state";
import { FolderEntry } from "./workspaceFile";

const SIDECAR: FolderEntry[] = [
  { name: "a", path: "p/a" },
  { name: "b", path: "p/b" },
  { name: "c", path: "p/c" },
];

describe("reconcile", () => {
  it("marks active = path present in current folders, in sidecar order", () => {
    const { states, sidecar } = reconcile(SIDECAR, [{ path: "p/c" }, { path: "p/a" }]);
    expect(states.map((s) => [s.entry.path, s.active])).toEqual([
      ["p/a", true],
      ["p/b", false],
      ["p/c", true],
    ]);
    expect(sidecar).toEqual(SIDECAR);
  });

  it("auto-registers an active folder missing from the sidecar, appended at end", () => {
    const { sidecar, states } = reconcile(SIDECAR, [{ name: "new", path: "p/new" }]);
    expect(sidecar.map((e) => e.path)).toEqual(["p/a", "p/b", "p/c", "p/new"]);
    expect(states.find((s) => s.entry.path === "p/new")?.active).toBe(true);
  });

  it("preserves the name of an auto-registered folder", () => {
    const { sidecar } = reconcile(SIDECAR, [{ name: "🆕 new", path: "p/new" }]);
    expect(sidecar[3]).toEqual({ name: "🆕 new", path: "p/new" });
  });
});

describe("toggleActivePaths", () => {
  it("adds a path when toggled on, keeping sidecar order", () => {
    const next = toggleActivePaths(SIDECAR, ["p/a"], "p/c", true);
    expect(next).toEqual(["p/a", "p/c"]);
  });

  it("removes a path when toggled off", () => {
    const next = toggleActivePaths(SIDECAR, ["p/a", "p/b"], "p/a", false);
    expect(next).toEqual(["p/b"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- state`
Expected: FAIL — `Cannot find module './state'`.

- [ ] **Step 3: Write minimal implementation**

```ts
import { FolderEntry } from "./workspaceFile";

export interface FolderState {
  entry: FolderEntry;
  active: boolean;
}

/**
 * Reconcile the canonical sidecar with the folders currently in the workspace.
 * Auto-registers active folders missing from the sidecar (appended in order).
 * Returns the possibly-extended sidecar and folder states in sidecar order.
 */
export function reconcile(
  sidecar: FolderEntry[],
  currentFolders: FolderEntry[],
): { sidecar: FolderEntry[]; states: FolderState[] } {
  const activeSet = new Set(currentFolders.map((f) => f.path));
  const known = new Set(sidecar.map((e) => e.path));
  const extras = currentFolders.filter((f) => !known.has(f.path));
  const nextSidecar = [...sidecar, ...extras];
  const states = nextSidecar.map((entry) => ({ entry, active: activeSet.has(entry.path) }));
  return { sidecar: nextSidecar, states };
}

/** Compute the new active-path list (in sidecar order) after one checkbox change. */
export function toggleActivePaths(
  sidecar: FolderEntry[],
  currentActive: string[],
  path: string,
  active: boolean,
): string[] {
  const want = new Set(currentActive);
  if (active) want.add(path);
  else want.delete(path);
  return sidecar.map((e) => e.path).filter((p) => want.has(p));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- state`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/state.ts src/state.test.ts
git commit -m "feat: state reconcile, auto-register, and toggle logic"
```

---

## Task 5: Tree data provider (vscode-bound)

**Files:**
- Create: `src/treeProvider.ts`

No unit test (imports `vscode`; verified manually in Task 7). The provider holds the current `FolderState[]`, renders one checkbox `TreeItem` per folder (`id = path` so the checkbox handler can map back), and exposes `refresh`.

- [ ] **Step 1: Write the provider**

```ts
import * as vscode from "vscode";
import { FolderState } from "./state";

export class FolderToggleProvider implements vscode.TreeDataProvider<FolderState> {
  private states: FolderState[] = [];
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  setStates(states: FolderState[]): void {
    this.states = states;
    this._onDidChangeTreeData.fire();
  }

  getChildren(): FolderState[] {
    return this.states;
  }

  getTreeItem(state: FolderState): vscode.TreeItem {
    const label = state.entry.name ?? state.entry.path.split("/").pop() ?? state.entry.path;
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.id = state.entry.path;
    item.description = state.entry.path;
    item.checkboxState = state.active
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked;
    return item;
  }
}
```

- [ ] **Step 2: Verify it type-checks**

Run: `npx tsc --noEmit`
Expected: no errors. (Bundling happens in Task 6.)

- [ ] **Step 3: Commit**

```bash
git add src/treeProvider.ts
git commit -m "feat: tree data provider with checkbox items"
```

---

## Task 6: Extension activation + wiring (vscode-bound)

**Files:**
- Create: `src/extension.ts`

Wires everything: reads the open `.code-workspace` (`vscode.workspace.workspaceFile`), reconciles, populates the tree, persists auto-registered entries, handles checkbox toggles by rewriting the file, and refreshes on folder/file change. File I/O uses `vscode.workspace.fs` (UTF-8) to avoid opening/dirtying an editor.

- [ ] **Step 1: Write the activation module**

```ts
import * as vscode from "vscode";
import {
  readSidecar,
  readFolders,
  readActivePaths,
  writeSidecar,
  applyActiveSet,
  FolderEntry,
} from "./workspaceFile";
import { reconcile, toggleActivePaths } from "./state";
import { FolderToggleProvider } from "./treeProvider";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function readWorkspaceText(uri: vscode.Uri): Promise<string> {
  return decoder.decode(await vscode.workspace.fs.readFile(uri));
}

async function writeWorkspaceText(uri: vscode.Uri, text: string): Promise<void> {
  await vscode.workspace.fs.writeFile(uri, encoder.encode(text));
}

function currentFolderEntries(): FolderEntry[] {
  return (vscode.workspace.workspaceFolders ?? []).map((f) => ({
    name: f.name,
    path: f.uri.fsPath,
  }));
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new FolderToggleProvider();
  const treeView = vscode.window.createTreeView("folderToggle.view", {
    treeDataProvider: provider,
  });
  context.subscriptions.push(treeView);

  // Tracks reconciled state for mapping checkbox events back to paths.
  let sidecar: FolderEntry[] = [];

  async function refresh(): Promise<void> {
    const uri = vscode.workspace.workspaceFile;
    if (!uri || uri.scheme === "untitled") {
      sidecar = [];
      provider.setStates([]);
      return;
    }
    const text = await readWorkspaceText(uri);
    const fileSidecar = readSidecar(text);
    // Reconcile against the file's actual folders entries (name + path), so any
    // active folder missing from the sidecar is auto-registered with its name.
    const { sidecar: nextSidecar, states } = reconcile(fileSidecar, readFolders(text));
    sidecar = nextSidecar;
    provider.setStates(states);
    // Persist auto-registered entries, if the sidecar grew.
    if (nextSidecar.length !== fileSidecar.length) {
      await writeWorkspaceText(uri, writeSidecar(text, nextSidecar));
    }
  }

  treeView.onDidChangeCheckboxState(
    async (e) => {
      const uri = vscode.workspace.workspaceFile;
      if (!uri) return;
      const text = await readWorkspaceText(uri);
      let activePaths = readActivePaths(text);
      for (const [item, checkboxState] of e.items) {
        const path = item.id;
        if (!path) continue;
        activePaths = toggleActivePaths(
          sidecar,
          activePaths,
          path,
          checkboxState === vscode.TreeItemCheckboxState.Checked,
        );
      }
      await writeWorkspaceText(uri, applyActiveSet(text, sidecar, activePaths));
      // onDidChangeWorkspaceFolders fires after VSCode applies the new folders.
    },
    null,
    context.subscriptions,
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => void refresh()),
  );

  if (vscode.workspace.workspaceFile) {
    const watcher = vscode.workspace.createFileSystemWatcher(
      vscode.workspace.workspaceFile.fsPath,
    );
    watcher.onDidChange(() => void refresh());
    context.subscriptions.push(watcher);
  }

  void refresh();
}

export function deactivate(): void {}
```

Note on `path` semantics: the sidecar stores `path` strings exactly as authored in the `.code-workspace` (typically workspace-relative). `readActivePaths` reads those same strings from the file's `folders` array, so toggle math is purely string-based against the file — never against resolved `fsPath`. `currentFolderEntries()` (fsPath-based) is intentionally **not** used for toggle math; it is available for a future "register current folder" command (out of MVP scope) and is left unused here. Remove it if your linter forbids unused exports.

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors. If `currentFolderEntries` trips an unused-symbol error, delete that helper.

- [ ] **Step 3: Build the bundle**

Run: `npm run build`
Expected: `dist/extension.js` created, no errors.

- [ ] **Step 4: Run the full unit suite**

Run: `npm test`
Expected: PASS — all `workspaceFile` and `state` tests green.

- [ ] **Step 5: Commit**

```bash
git add src/extension.ts
git commit -m "feat: activation, checkbox toggle, and sync wiring"
```

---

## Task 7: Manual verification in the Extension Host

**Files:** none (manual check). Create a `.vscode/launch.json` to launch the host.

- [ ] **Step 1: Create `.vscode/launch.json`**

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Run Extension",
      "type": "extensionHost",
      "request": "launch",
      "args": ["--extensionDevelopmentPath=${workspaceFolder}"]
    }
  ]
}
```

- [ ] **Step 2: Create a throwaway test workspace fixture**

Create `manual-test.code-workspace` somewhere outside this repo (e.g. `/tmp/ft/manual-test.code-workspace`) with two real local folders and a sidecar listing three:

```jsonc
{
	"folders": [
		{ "name": "A", "path": "a" }
	],
	"settings": {
		"folderToggle.folders": [
			{ "name": "A", "path": "a" },
			{ "name": "B", "path": "b" },
			{ "name": "C", "path": "c" }
		]
	}
}
```

Create sibling dirs `a/`, `b/`, `c/` next to it.

- [ ] **Step 3: Launch and verify**

Press F5 (Run Extension). In the new window, open `manual-test.code-workspace`. Confirm:
1. The Explorer shows a "Workspace Folders" section listing A, B, C with A checked, B and C unchecked.
2. Checking B adds folder `b` to the workspace live; the `.code-workspace` `folders` array now contains A then B (sidecar order), tabs preserved.
3. Unchecking A removes folder `a`; the sidecar still lists A, B, C.
4. Manually editing the file's `folders` (adding a folder not in the sidecar) and saving auto-registers it into the sidecar and shows it checked.

- [ ] **Step 4: Commit the launch config**

```bash
git add .vscode/launch.json
git commit -m "chore: add extension-host launch config"
```

---

## Follow-up (post-MVP, not in this plan)

- `folderToggle.registerFolder` — context-menu command on a workspace folder to append it to the sidecar.
- `folderToggle.registerAllFolders` — append all current workspace folders to the sidecar.
- Optional `@vscode/test-electron` integration test for the tree + toggle round-trip.

---

## Self-Review

- **Spec coverage:** State model → Tasks 2/4; ordering (sidecar canonical) → Task 3 `applyActiveSet` + Task 4 `toggleActivePaths`; Explorer TreeView → Tasks 5/6 + `package.json` view; format-preserving write → Task 3; sync (folder + file watchers) → Task 6; auto-register → Task 4 `reconcile` + Task 6 persistence; empty/hint state → `viewsWelcome` in Task 1; MVP scope (manual sidecar populate) → no populate task, by design; follow-up commands → listed, deferred. All covered.
- **Placeholder scan:** No TBD/TODO; every code step shows full code; every test shows assertions.
- **Type consistency:** `FolderEntry {name?, path}`, `FolderState {entry, active}` used identically across Tasks 2–6. Functions `readSidecar`, `readActivePaths`, `writeFolders`, `writeSidecar`, `applyActiveSet`, `reconcile`, `toggleActivePaths` referenced with matching signatures everywhere.
