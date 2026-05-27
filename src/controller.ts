import {
  readSidecar,
  readFolders,
  writeSidecar,
  applyActiveSet,
  FolderEntry,
} from "./workspaceFile";
import { reconcile, FolderState } from "./state";

/** The view operations the coordinator drives. */
export interface CoordinatorView {
  setActive(path: string, active: boolean): void; // granular: one row
  setFolders(states: FolderState[]): void; // structural: rebuild
}

export interface CoordinatorDeps {
  getText(): Promise<string | null>; // workspace file text, or null if none/untitled
  setText(text: string): Promise<void>;
  view: CoordinatorView;
  reportError(message: string): void;
}

export interface CheckboxChange {
  path: string;
  checked: boolean;
}

/**
 * Owns the authoritative in-memory model and all IO. Every mutation/refresh
 * runs on a single serialized queue. Toggles update the model and persist the
 * file WITHOUT touching the view (VSCode already reflects the click). External
 * refreshes are diffed into granular `setActive` calls, falling back to a
 * structural `setFolders` only when the set of folders changes.
 */
export class FolderToggleController {
  private sidecar: FolderEntry[] = [];
  private active = new Set<string>();
  private lastWritten: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: CoordinatorDeps) {}

  refresh(): Promise<void> {
    return this.enqueue(() => this.doRefresh());
  }

  toggle(changes: CheckboxChange[]): Promise<void> {
    return this.enqueue(() => this.doToggle(changes));
  }

  registerAll(): Promise<void> {
    return this.enqueue(() => this.doRegisterAll());
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work, work);
    return this.queue;
  }

  private async doToggle(changes: CheckboxChange[]): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) return;
      for (const change of changes) {
        if (change.checked) {
          if (this.sidecar.some((e) => e.path === change.path)) this.active.add(change.path);
        } else {
          this.active.delete(change.path);
        }
      }
      const activePaths = this.sidecar
        .map((e) => e.path)
        .filter((p) => this.active.has(p));
      // Folders are derived from the in-memory `sidecar` (last-writer-wins; an
      // unrefreshed external sidecar edit racing a toggle would be overwritten — acceptable).
      await this.persist(applyActiveSet(text, this.sidecar, activePaths));
      // No view call: VSCode already shows the click and the model matches it.
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to toggle folder: ${err}`);
    }
  }

  private async doRefresh(): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) {
        this.sidecar = [];
        this.active = new Set();
        this.deps.view.setFolders([]);
        return;
      }
      if (text === this.lastWritten) return; // our own write — already reflected
      await this.reconcileInto(text);
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to sync workspace folders: ${err}`);
    }
  }

  private async doRegisterAll(): Promise<void> {
    try {
      const text = await this.deps.getText();
      if (text === null) return;
      await this.reconcileInto(text);
    } catch (err) {
      this.deps.reportError(`Folder Toggle: failed to add workspace folders: ${err}`);
    }
  }

  /**
   * Reconcile `text`, diff against the model to drive the view granularly or
   * structurally, update the model, and persist any auto-register growth.
   */
  private async reconcileInto(text: string): Promise<void> {
    const fileSidecar = readSidecar(text);
    const { sidecar, states } = reconcile(fileSidecar, readFolders(text));

    const nextPaths = sidecar.map((e) => e.path);
    const curPaths = this.sidecar.map((e) => e.path);
    const samePathSequence =
      nextPaths.length === curPaths.length && nextPaths.every((p, i) => p === curPaths[i]);

    if (samePathSequence) {
      for (const state of states) {
        if (this.active.has(state.entry.path) !== state.active) {
          this.deps.view.setActive(state.entry.path, state.active);
        }
      }
    } else {
      this.deps.view.setFolders(states);
    }

    this.sidecar = sidecar;
    this.active = new Set(states.filter((s) => s.active).map((s) => s.entry.path));

    if (sidecar.length !== fileSidecar.length) {
      await this.persist(writeSidecar(text, sidecar));
    }
  }

  private async persist(text: string): Promise<void> {
    this.lastWritten = text;
    await this.deps.setText(text);
  }
}
