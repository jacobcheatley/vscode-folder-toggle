import { parse, modify, applyEdits, FormattingOptions } from "jsonc-parser";

export interface FolderEntry {
  name?: string;
  path: string;
}

const SIDECAR_KEY = "folderToggle.folders";

function toFolderEntry(e: FolderEntry): FolderEntry {
  return e.name === undefined ? { path: e.path } : { name: e.name, path: e.path };
}

function dedupeByPath(entries: FolderEntry[]): FolderEntry[] {
  const seen = new Set<string>();
  const out: FolderEntry[] = [];
  for (const e of entries) {
    if (!e || typeof e.path !== "string" || seen.has(e.path)) continue;
    seen.add(e.path);
    out.push(toFolderEntry(e));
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
  return dedupeByPath(folders as FolderEntry[]);
}

export function readActivePaths(fileText: string): string[] {
  return readFolders(fileText).map((f) => f.path);
}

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

/**
 * Filters `sidecar` to the entries whose paths appear in `activePaths`, preserving
 * sidecar order, then rewrites the top-level `folders` key with that subset.
 * Any path in `activePaths` absent from `sidecar` is silently dropped — callers
 * must pass an already-reconciled sidecar that includes every path they wish to activate.
 */
export function applyActiveSet(
  fileText: string,
  sidecar: FolderEntry[],
  activePaths: string[],
): string {
  const activeSet = new Set(activePaths);
  const active = sidecar.filter((e) => activeSet.has(e.path));
  return writeFolders(fileText, active);
}
