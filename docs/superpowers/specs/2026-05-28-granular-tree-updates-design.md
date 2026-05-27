# Granular Tree Updates — Design

**Date:** 2026-05-28
**Status:** Approved (pending implementation plan)

## Problem

Toggling a folder checkbox is laggy and visually disruptive:

- Clicking a second checkbox shortly after the first does not register / reverts.
- The whole Explorer view refreshes on every toggle, causing a layout shift.

Root cause: `FolderToggleProvider.setStates()` fires `onDidChangeTreeData.fire()`
with no argument, which rebuilds the **entire** tree. The `FolderToggleController`
calls `render()` (→ `setStates`) on every toggle, so each click triggers a full
rebuild that fights VSCode's optimistic checkbox handling and shifts layout.

## Goals

1. The view updates as fast as possible in response to a toggle.
2. Checkboxes are responsive and toggle correctly, including rapid successive clicks.
3. No whole-view refresh / layout shift. Render changes only in the affected
   checkboxes wherever possible.

## Principle

The in-memory model is the source of truth. VSCode owns the checkbox visual on
click. We re-render the minimum: a single row for a state flip, and only fall
back to a full rebuild when the set of folders actually changes.

## Component 1: Provider — stable nodes + granular fire

`src/treeProvider.ts` is reworked to support targeted refresh.

- A **stable node object per folder path** is held and reused across updates:
  `interface FolderNode { entry: FolderEntry; active: boolean }`. A
  `Map<string, FolderNode>` indexes nodes by `path`.
- `getChildren()` returns the same node references each call (until the set
  changes), so `onDidChangeTreeData.fire(node)` targets a node VSCode knows.
- `getTreeItem(node)` builds the `TreeItem`: `id = node.entry.path`, label =
  `name` (fallback to path basename), `checkboxState` from `node.active`.
- `onDidChangeTreeData: Event<FolderNode | void>`.
- `setActive(path: string, active: boolean): void` — if the node exists and its
  `active` differs, mutate it and `fire(node)`. Re-renders **only that row**;
  no-op if unchanged.
- `setFolders(states: FolderState[]): void` — rebuild the node list + map from
  `states`, then `fire(undefined)`. Used only when the set of folders changes.
- `getActivePaths(): string[]` — current active paths, in node order (helper for
  tests / coordinator if needed).

Checkbox state is managed by VSCode (default `manageCheckboxStateManually`
unset/false): on click VSCode updates the checkbox visual and fires
`onDidChangeCheckboxState`. Because a toggle does not re-render, the visual
persists and cannot be reverted by a stale render.

## Component 2: Coordinator — in-memory model + IO

`src/controller.ts` is reworked (slimmed) to drive granular rendering instead of
whole-tree renders. It remains `vscode`-free via injected dependencies.

```ts
interface CoordinatorView {
  setActive(path: string, active: boolean): void; // granular, one row
  setFolders(states: FolderState[]): void;         // structural, full rebuild
}
interface CoordinatorDeps {
  getText(): Promise<string | null>; // workspace file text, or null if none/untitled
  setText(text: string): Promise<void>;
  view: CoordinatorView;
  reportError(message: string): void;
}
```

In-memory state: `sidecar: FolderEntry[]` and `active: Set<string>`
(authoritative). A serialized promise queue orders all writes/refreshes so they
cannot interleave.

- **toggle(changes: { path: string; checked: boolean }[])**
  - Update the in-memory `active` set for each change.
  - Persist: read current file text, `applyActiveSet(text, sidecar, [...active])`,
    write it, record as the last write.
  - Do **not** call `view` at all — VSCode already shows the click and the model
    now matches it. Instant, shift-free, revert-proof.

- **refresh()** (external edits, activation, after registerAll)
  - Read file text. If `null` → `view.setFolders([])`, clear model, return.
  - If text equals the last write → return (self-write guard; suppresses the
    watcher/`onDidChangeWorkspaceFolders` feedback from our own writes).
  - Otherwise reconcile (`reconcile(readSidecar, readFolders)`) and **diff vs the
    in-memory model**:
    - **Same path set** (same paths, same order) → for each path whose active
      state changed, call `view.setActive(path, active)`. Update the model.
    - **Path set changed** (added/removed/reordered) → `view.setFolders(states)`
      (one structural rebuild). Update the model. If the reconcile grew the
      sidecar (auto-register), persist the grown text.

- **registerAll()**
  - Read file text; reconcile; if the sidecar grew, persist; then drive the view
    via the same diff (structural rebuild, since the path set changed).

### Diff rule

"Same path set" means the ordered list of paths from the reconciled sidecar
equals the model's current ordered list of paths. Active-only changes are
granular; any membership/order change is structural.

## Structural-change limitation (intentional)

VSCode's flat tree root has no incremental row-insert API; changing the children
count requires `fire(undefined)`. So adding/removing a folder (registerAll, a new
workspace folder, an external add/remove) does one full rebuild. This is a true
structural change and is acceptable. It **never** happens on a toggle or an
active/inactive flip — those are always granular `setActive`, so clicking is
always shift-free.

## Data flow

```
click checkbox
  -> VSCode updates checkbox visual + fires onDidChangeCheckboxState
  -> extension maps e.items -> changes -> coordinator.toggle(changes)
  -> coordinator updates active set, writes file (NO view call)
  -> file write fires watcher / onDidChangeWorkspaceFolders
  -> coordinator.refresh() reads file == lastWritten -> no-op (no shift)

external edit
  -> watcher fires -> coordinator.refresh()
  -> file != lastWritten -> diff
     -> active flips: view.setActive(path, active) per changed row (granular)
     -> folder added/removed: view.setFolders(states) (one rebuild)
```

## Error handling

All coordinator entry points wrap their body in try/catch and call
`reportError`. The extension wires `reportError` to `console.error` +
`vscode.window.showErrorMessage`. Failures never throw out of event handlers.

## Testing

- **Coordinator** (`src/controller.test.ts`, `vscode`-free, fake view + IO):
  - toggle updates the file and does **not** call `view.setActive`/`setFolders`.
  - rapid sequential toggles converge to the correct file and active set.
  - external active-flip (same path set) → `view.setActive` for changed paths
    only; `setFolders` not called.
  - external folder add/remove → `view.setFolders` called.
  - self-write refresh (text == last write) → no view calls, no extra write.
  - auto-register growth on refresh is persisted.
  - registerAll on an empty sidecar populates and renders.
  - no workspace → `view.setFolders([])`, no write.
  - errors are reported, not thrown.
- **Provider** (`src/treeProvider.test.ts` where feasible without a live tree):
  - `setActive` mutates only the targeted node and fires that node; no-op when
    unchanged.
  - `setFolders` rebuilds nodes and fires `undefined`.
  - node identity is stable across `setActive` calls.
  - Behaviors that need a live TreeView (actual single-row repaint, no layout
    shift) are verified manually in the Extension Host.

## Components summary

| File | Responsibility | vscode? |
|------|----------------|---------|
| `src/treeProvider.ts` | Stable nodes; granular `setActive` + structural `setFolders` | Yes |
| `src/controller.ts` | In-memory model, serialized IO, toggle=persist-only, diff→granular/structural | No |
| `src/extension.ts` | Wire checkbox/command/watcher events to the coordinator; provide deps | Yes |
| `src/workspaceFile.ts`, `src/state.ts` | Unchanged pure read/write + reconcile | No |

## Out of scope

- Incremental row insertion (VSCode API has none for flat roots).
- `manageCheckboxStateManually` (default VSCode handling is sufficient).
- Changes to the sidecar format, ordering rules, or auto-register semantics.
