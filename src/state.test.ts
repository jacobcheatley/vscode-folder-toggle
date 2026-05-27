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

  it("dedupes duplicate-path entries when auto-registering", () => {
    const { sidecar } = reconcile(SIDECAR, [{ path: "p/dup" }, { path: "p/dup" }]);
    expect(sidecar.map((e) => e.path)).toEqual(["p/a", "p/b", "p/c", "p/dup"]);
  });

  it("handles empty sidecar and empty folders", () => {
    expect(reconcile([], [])).toEqual({ sidecar: [], states: [] });
  });

  it("is idempotent when re-run with the already-extended sidecar", () => {
    const first = reconcile(SIDECAR, [{ name: "new", path: "p/new" }]);
    const second = reconcile(first.sidecar, [{ name: "new", path: "p/new" }]);
    expect(second.sidecar).toEqual(first.sidecar);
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

  it("omits a toggled-on path that is not in the sidecar", () => {
    expect(toggleActivePaths(SIDECAR, [], "p/unknown", true)).toEqual([]);
  });
});
