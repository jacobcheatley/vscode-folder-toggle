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
  const seen = new Set(sidecar.map((e) => e.path));
  const extras: FolderEntry[] = [];
  for (const folder of currentFolders) {
    if (seen.has(folder.path)) continue;
    seen.add(folder.path);
    extras.push(folder);
  }
  const nextSidecar = [...sidecar, ...extras];
  const states = nextSidecar.map((entry) => ({ entry, active: activeSet.has(entry.path) }));
  return { sidecar: nextSidecar, states };
}

/**
 * Compute the new active-path list (in sidecar order) after one checkbox change.
 * A `path` not present in `sidecar` is silently omitted from the result; callers
 * must pass a reconciled sidecar containing the toggled path.
 */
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
