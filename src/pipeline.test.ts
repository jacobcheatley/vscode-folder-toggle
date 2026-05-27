import { describe, it, expect } from "vitest";
import {
  readSidecar,
  readFolders,
  readActivePaths,
  writeSidecar,
  applyActiveSet,
} from "./workspaceFile";
import { reconcile, toggleActivePaths } from "./state";

// Integration test for the pure read/reconcile/write pipeline against a
// realistic .code-workspace (emoji names, JSONC comments, color settings),
// proving the round-trip preserves formatting and applies toggles in sidecar
// order. The coordinator's orchestration is covered separately in
// controller.test.ts; this exercises the underlying workspaceFile + state
// functions end-to-end on a real-looking file.
// NOTE: comments INSIDE the "folders" array are NOT preserved across a toggle —
// the extension rewrites that whole array, so any comment within it is dropped
// (by design: the sidecar replaces the old "comment-out a block" workflow).
// Comments at the top level or inside "settings" ARE preserved, as asserted below.
const WORKSPACE = `{
\t// top-level comment the user kept around
\t"folders": [
\t\t{
\t\t\t"name": "✅ .tasks",
\t\t\t"path": "acme-platform/.tasks"
\t\t},
\t\t{
\t\t\t"name": "🧪 video-tester",
\t\t\t"path": "acme-tester"
\t\t}
\t],
\t"settings": {
\t\t"folderToggle.folders": [
\t\t\t{ "name": "✅ .tasks", "path": "acme-platform/.tasks" },
\t\t\t{ "name": "🎬 ingest", "path": "acme-platform/projects/acme-ingest" },
\t\t\t{ "name": "☁️ orchestrator", "path": "acme-platform/projects/acme-orchestrator" },
\t\t\t{ "name": "🧪 video-tester", "path": "acme-tester" }
\t\t],
\t\t"peacock.color": "#ff3d00",
\t\t"explorer.compactFolders": true
\t}
}`;

/** Mirror of the extension's checkbox-handler write step. */
function toggle(text: string, path: string, active: boolean): string {
  const sidecar = readSidecar(text);
  const activePaths = toggleActivePaths(sidecar, readActivePaths(text), path, active);
  return applyActiveSet(text, sidecar, activePaths);
}

describe("toggle pipeline (integration)", () => {
  it("reconcile derives correct initial checkbox states", () => {
    const sidecar = readSidecar(WORKSPACE);
    const { states } = reconcile(sidecar, readFolders(WORKSPACE));
    expect(states.map((s) => [s.entry.path, s.active])).toEqual([
      ["acme-platform/.tasks", true],
      ["acme-platform/projects/acme-ingest", false],
      ["acme-platform/projects/acme-orchestrator", false],
      ["acme-tester", true],
    ]);
  });

  it("toggling a folder ON inserts it in sidecar order, not click order", () => {
    // ingest comes before video-tester in the sidecar, so enabling it must
    // place it before the already-active video-tester.
    const out = toggle(WORKSPACE, "acme-platform/projects/acme-ingest", true);
    expect(readActivePaths(out)).toEqual([
      "acme-platform/.tasks",
      "acme-platform/projects/acme-ingest",
      "acme-tester",
    ]);
  });

  it("toggling a folder OFF removes it but keeps it in the sidecar", () => {
    const out = toggle(WORKSPACE, "acme-platform/.tasks", false);
    expect(readActivePaths(out)).toEqual(["acme-tester"]);
    // still available to re-enable later
    expect(readSidecar(out).map((e) => e.path)).toContain("acme-platform/.tasks");
  });

  it("preserves comments, emoji, and unrelated settings across a toggle", () => {
    const out = toggle(WORKSPACE, "acme-platform/projects/acme-orchestrator", true);
    expect(out).toContain("// top-level comment the user kept around");
    expect(out).toContain('"peacock.color": "#ff3d00"');
    expect(out).toContain('"explorer.compactFolders": true');
    expect(out).toContain("☁️ orchestrator");
    // no space-indentation leaked in (tabs preserved)
    expect(out).not.toMatch(/\n {2,}"path"/);
  });

  it("auto-registers an externally-added folder and persists it to the sidecar", () => {
    // Simulate a folder added to the workspace that the sidecar doesn't know about.
    const withExtra = applyActiveSet(
      writeSidecar(WORKSPACE, readSidecar(WORKSPACE)),
      readSidecar(WORKSPACE),
      readActivePaths(WORKSPACE),
    ).replace(
      '\t\t{\n\t\t\t"name": "🧪 video-tester",\n\t\t\t"path": "acme-tester"\n\t\t}',
      '\t\t{\n\t\t\t"name": "🧪 video-tester",\n\t\t\t"path": "acme-tester"\n\t\t},\n\t\t{ "name": "🆕 newcomer", "path": "acme-extra" }',
    );
    const { sidecar: nextSidecar } = reconcile(
      readSidecar(withExtra),
      readFolders(withExtra),
    );
    const persisted = readSidecar(writeSidecar(withExtra, nextSidecar));
    expect(persisted.map((e) => e.path)).toEqual([
      "acme-platform/.tasks",
      "acme-platform/projects/acme-ingest",
      "acme-platform/projects/acme-orchestrator",
      "acme-tester",
      "acme-extra",
    ]);
    expect(persisted[4]).toEqual({ name: "🆕 newcomer", path: "acme-extra" });
  });

  it("round-trips: toggle on then off returns to the original active set", () => {
    const path = "acme-platform/projects/acme-ingest";
    const on = toggle(WORKSPACE, path, true);
    const off = toggle(on, path, false);
    expect(readActivePaths(off)).toEqual(readActivePaths(WORKSPACE));
  });
});
