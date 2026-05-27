# VSCode Folder Toggle — Design

**Date:** 2026-05-27
**Status:** Approved (pending implementation plan)

## Problem

A multiroot `.code-workspace` (monorepo / several smaller repos) lists many folders.
Today, switching which subsets are "active" — for search scope, performance, and
relevant context — means manually commenting/uncommenting blocks of folders in the
`.code-workspace` file. Tedious and error-prone.

Goal: a simple checkbox checklist of folders to include/exclude from the workspace,
living in the Explorer sidebar, that rewrites the workspace file for you.

## State Model

- **Universe** of toggleable folders is stored in a sidecar key inside the
  `.code-workspace` `settings` object:

  ```jsonc
  "settings": {
    "folderToggle.folders": [
      { "name": "🎬 ingest", "path": "acme-platform/projects/acme-ingest" },
      { "name": "☁️ orchestrator", "path": "acme-platform/projects/acme-orchestrator" }
    ]
  }
  ```

  Each entry mirrors a workspace `folders` entry shape: `{ name?, path }`.

- **Active state is derived, never stored separately.** A universe entry is "active"
  iff its `path` matches a `path` in the real top-level `folders` array. This means a
  single source of truth for active state (the `folders` array) and no active/inactive
  drift.

- **Toggle ON** = ensure the entry is present in `folders`.
  **Toggle OFF** = remove the entry from `folders`, keep it in the sidecar.

## Ordering (canonical rule)

- **Sidecar order is canonical.** The `folders` array is always written as the sidecar
  list filtered to active entries, in sidecar order. Toggling never reshuffles existing
  active folders.
- Import / population adds entries to the sidecar in source order.
- Auto-registration appends new entries to the end of the sidecar (preserving the
  existing relative order of prior entries).

## UI — Explorer Sidebar Section

- Contribute a `TreeView` into the `explorer` view container — a collapsible section
  below the built-in file tree. (VSCode's built-in file tree cannot host custom
  checkboxes for workspace folders; a contributed view in the same container is the
  closest equivalent to "in the files view".)
- One item per universe folder. Item uses `TreeItem.checkboxState`
  (`TreeItemCheckboxState.Checked` / `.Unchecked`), available in VSCode API ≥ 1.72.
- Item label = the entry `name` (emoji included); falls back to the `path` basename if
  no name.
- `TreeView.onDidChangeCheckboxState` is the toggle entry point.
- When no `.code-workspace` is open (single-folder window), the view renders an empty /
  hint state explaining it requires a multiroot workspace file.

## Apply — Format-Preserving File Rewrite

- The extension writes the `.code-workspace` file directly (it already owns the sidecar
  key). VSCode watches the workspace file and applies `folders` changes live.
- Edits are made with **`jsonc-parser`** (`modify` + `applyEdits`), surgically editing
  only the `folders` array (and, when needed, the sidecar key). Tabs, comments, color
  customizations, and all other content stay byte-intact.
- The core transform is a **pure function**:

  ```
  applyActiveSet(fileText: string, sidecar: FolderEntry[], activePaths: string[]) -> newFileText
  ```

  It rebuilds the `folders` array as `sidecar.filter(e => activePaths.includes(e.path))`
  and writes it back via jsonc edits. Pure, deterministic, unit-testable.

## Sync

- Refresh the tree (recompute checkbox states) on:
  - `vscode.workspace.onDidChangeWorkspaceFolders` (folders changed by any route),
  - a `FileSystemWatcher` on the `.code-workspace` file (manual edits, git checkout).
- Refresh reconciles the sidecar with current folders, triggering auto-registration
  (below) when needed.

## Edge Cases

- **Active-but-unregistered folder:** a folder present in `folders` but absent from the
  sidecar is shown as a checked item and **auto-registered** — appended to the sidecar
  (preserving order) — so unchecking it later can restore it and nothing is silently
  lost. Auto-registration happens when a folder is added to the workspace / detected
  during sync.
- **Relative paths** are preserved exactly as authored; no normalization of `path`
  strings.
- **Duplicate paths** in the sidecar are de-duplicated by `path` (first occurrence wins)
  during read.

## Scope

**MVP**
- Sidecar populated by manual edit of the workspace file.
- Explorer TreeView with per-folder checkboxes.
- Format-preserving toggle write (pure transform + jsonc).
- Sync on folder change / file change, with auto-registration.
- Empty/hint state when no `.code-workspace` is open.

**Follow-up (post-MVP)**
- `folderToggle.registerFolder` — context-menu command on a workspace folder to add it
  to the sidecar.
- `folderToggle.registerAllFolders` — add all current workspace folders to the sidecar.

**Explicitly out of scope (YAGNI)**
- One-time import by parsing existing commented-out folder blocks.
- Base-directory scanning / auto-discovery of candidate repos.
- Presets / folder groups.
- `updateWorkspaceFolders()` API path and hybrid reconciliation.

## Stack & Testing

- TypeScript VSCode extension; `jsonc-parser` dependency; esbuild bundle. Node 24.
- **Unit tests** on the pure `applyActiveSet` transform and the sidecar read/dedup/order
  logic — the risky parts.
- Optional `@vscode/test-electron` integration test exercising tree population and a
  checkbox toggle round-trip.

## Components

| Component | Responsibility | Depends on |
|-----------|----------------|------------|
| `workspaceFile` (read/write) | Parse sidecar + folders from file text; apply active set via jsonc, format-preserving | `jsonc-parser` |
| `state` | Compute universe, active set, auto-registration reconcile (pure) | `workspaceFile` types |
| `treeProvider` | `TreeDataProvider` with checkbox items; maps universe→items | `state` |
| `extension` (activation) | Wire view, checkbox handler, watchers, commands | all above, `vscode` |
