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

    await h.deps.setText(EXTERNAL_FLIP);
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

    await c.refresh();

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
