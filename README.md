# Folder Toggle

A VS Code extension for multiroot workspaces: toggle which folders are included in
your `.code-workspace` from a checkbox checklist in the Explorer sidebar — no more
hand-editing (or commenting out) blocks of folders.

Useful for a monorepo or a set of related repos where you want different subsets
active at different times — for search scope, performance, and keeping context
relevant.

## How it works

- The full set of toggleable folders lives in a sidecar setting,
  `folderToggle.folders`, inside your `.code-workspace`.
- A folder is **active** when its `path` is present in the workspace's real
  top-level `folders` array. Checking/unchecking a box adds/removes it there.
- The sidecar is the canonical, ordered list. Toggling a folder off keeps it in the
  sidecar (so you can re-enable it later); the `folders` array is always rewritten as
  the sidecar filtered to active entries, in sidecar order.
- Writes are **format-preserving** (via `jsonc-parser`): your tabs, comments, and
  other settings stay intact.
- Folders added to the workspace that aren't in the sidecar yet are **auto-registered**.

## Usage

1. Open a multiroot `.code-workspace`.
2. Open the **Workspace Folders** section in the Explorer sidebar.
3. Check/uncheck folders to include/exclude them. Changes apply immediately.

Seed the list by either:

- adding folders to the workspace normally (they auto-register), or
- running **Add All Workspace Folders** (the `+` button in the view title), or
- editing the `folderToggle.folders` array in the `.code-workspace` by hand.

### Example `.code-workspace`

```jsonc
{
  "folders": [
    { "name": "✅ .tasks", "path": "acme-platform/.tasks" },
    { "name": "🧪 tester", "path": "acme-tester" }
  ],
  "settings": {
    "folderToggle.folders": [
      { "name": "✅ .tasks", "path": "acme-platform/.tasks" },
      { "name": "🎬 ingest", "path": "acme-platform/projects/acme-ingest" },
      { "name": "☁️ orchestrator", "path": "acme-platform/projects/acme-orchestrator" },
      { "name": "🧪 tester", "path": "acme-tester" }
    ]
  }
}
```

Here `.tasks` and `tester` are active; `ingest` and `orchestrator` are registered but
toggled off.

## Install locally (without publishing)

Build a `.vsix` and install it into your normal VS Code — no marketplace needed:

```bash
npm install
npm run package          # builds folder-toggle-0.0.1.vsix
code --install-extension folder-toggle-0.0.1.vsix
```

Then reload/restart VS Code. Alternatively, in the Extensions view (`Ctrl/Cmd+Shift+X`)
use the `⋮` menu → **Install from VSIX…** and pick the file.

Requires VS Code ≥ 1.120. To remove it later:

```bash
code --uninstall-extension jacobcheatley.folder-toggle
```

## Development

```bash
npm install
npm test          # vitest unit + integration tests
npm run build     # bundle to dist/extension.js (esbuild)
```

Press `F5` in VS Code to launch an Extension Development Host.

The logic is split into pure, `vscode`-free modules (`workspaceFile`, `state`,
`controller`) that are unit-tested, plus thin `vscode`-bound wiring (`treeProvider`,
`extension`).

## License

[MIT](LICENSE)
