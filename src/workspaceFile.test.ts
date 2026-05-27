import { describe, it, expect } from "vitest";
import { readSidecar, readFolders, readActivePaths, FolderEntry } from "./workspaceFile";
import { writeFolders, writeSidecar, applyActiveSet } from "./workspaceFile";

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

  it("filters out null and path-less entries", () => {
    const text = `{ "folders": [ null, { "name": "no path" }, { "path": 5 }, { "name": "ok", "path": "p/ok" } ] }`;
    expect(readFolders(text)).toEqual<FolderEntry[]>([{ name: "ok", path: "p/ok" }]);
  });

  it("dedupes by path, first occurrence wins", () => {
    const text = `{ "folders": [ { "name": "a", "path": "p" }, { "name": "b", "path": "p" } ] }`;
    expect(readFolders(text)).toEqual<FolderEntry[]>([{ name: "a", path: "p" }]);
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
    expect(out).toMatch(/\n\t+"path"/);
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
