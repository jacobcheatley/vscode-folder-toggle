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

  it("falls back to the path basename when name is absent", () => {
    const p = new FolderToggleProvider();
    p.setFolders([{ entry: { path: "repo/projects/ingest" }, active: false }]);
    expect(p.getTreeItem(p.getChildren()[0]).label).toBe("ingest");
  });

  it("getActivePaths returns active paths in node order", () => {
    const p = new FolderToggleProvider();
    p.setFolders(states(["a", true], ["b", false], ["c", true]));
    expect(p.getActivePaths()).toEqual(["a", "c"]);
  });
});
