export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict';

export interface AutosaveOptions<T> {
  /** Persists content based on `version`; resolves to the new version. */
  save: (content: T, version: number) => Promise<number>;
  initialVersion: number;
  /** Returns true for errors meaning "someone else saved first" (HTTP 409). */
  isConflict: (err: unknown) => boolean;
  onChange?: (state: AutosaveState) => void;
  /** Save this long after the last edit. */
  debounceMs?: number;
  /** ...but never wait longer than this while edits keep coming. */
  maxWaitMs?: number;
}

export interface AutosaveState {
  status: SaveStatus;
  lastSavedAt: Date | null;
  /** The error from the most recent failed save, if the latest save failed. */
  error?: unknown;
}

/**
 * Framework-independent autosave state machine.
 *
 * - Edits are debounced (1 s) with a maximum wait (5 s) during continuous typing.
 * - At most one save is in flight; edits made meanwhile are saved right after it completes, and only
 *   the latest content is ever sent.
 * - A 409 conflict stops autosaving (the user must reload); other failures keep the content pending
 *   so a retry or the next edit saves it.
 */
export class AutosaveController<T> {
  private state: AutosaveState = { status: 'saved', lastSavedAt: null };
  private version: number;
  private pending: { content: T } | null = null;
  private inFlight = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;

  constructor(private readonly options: AutosaveOptions<T>) {
    this.version = options.initialVersion;
    this.debounceMs = options.debounceMs ?? 1000;
    this.maxWaitMs = options.maxWaitMs ?? 5000;
  }

  getState(): AutosaveState {
    return this.state;
  }

  /** True while there is content that has not been confirmed saved. */
  hasUnsavedChanges(): boolean {
    return this.pending !== null || this.inFlight;
  }

  /** Records new content and schedules a save. */
  change(content: T): void {
    if (this.state.status === 'conflict') return;
    this.pending = { content };
    if (!this.inFlight) this.setStatus('unsaved');
    this.schedule();
  }

  /** Saves pending content now (e.g. Ctrl+S, leaving the page, Retry). */
  async flush(): Promise<void> {
    this.clearTimers();
    if (this.state.status === 'conflict' || this.inFlight || this.pending === null) return;

    const { content } = this.pending;
    this.pending = null;
    this.inFlight = true;
    this.setStatus('saving');

    try {
      this.version = await this.options.save(content, this.version);
      this.inFlight = false;
      if (this.pending !== null) {
        // Edits arrived while saving: save them next.
        this.setStatus('unsaved');
        this.schedule();
      } else {
        this.setState({ status: 'saved', lastSavedAt: new Date() });
      }
    } catch (err) {
      this.inFlight = false;
      this.pending ??= { content }; // keep the newest unsaved content
      this.setState({ ...this.state, status: this.options.isConflict(err) ? 'conflict' : 'error', error: err });
    }
  }

  dispose(): void {
    this.clearTimers();
  }

  private schedule() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.flush(), this.debounceMs);
    this.maxWaitTimer ??= setTimeout(() => void this.flush(), this.maxWaitMs);
  }

  private clearTimers() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.maxWaitTimer) clearTimeout(this.maxWaitTimer);
    this.debounceTimer = null;
    this.maxWaitTimer = null;
  }

  private setStatus(status: SaveStatus) {
    this.setState({ ...this.state, status, error: status === 'saving' ? this.state.error : undefined });
  }

  private setState(next: AutosaveState) {
    this.state = next;
    this.options.onChange?.(next);
  }
}
