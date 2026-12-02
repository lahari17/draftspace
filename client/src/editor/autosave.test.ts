import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutosaveController, type SaveStatus } from './autosave';

class ConflictError extends Error {}

function setup(save: (content: string, version: number) => Promise<number>) {
  const statuses: SaveStatus[] = [];
  const controller = new AutosaveController<string>({
    save,
    initialVersion: 1,
    isConflict: (err) => err instanceof ConflictError,
    onChange: (s) => statuses.push(s.status),
  });
  return { controller, statuses };
}

/** A save function whose calls can be resolved/rejected manually. */
function deferredSave() {
  const calls: { content: string; version: number; resolve: (v: number) => void; reject: (e: unknown) => void }[] = [];
  const save = vi.fn(
    (content: string, version: number) =>
      new Promise<number>((resolve, reject) => calls.push({ content, version, resolve, reject })),
  );
  return { save, calls };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('AutosaveController', () => {
  it('debounces edits and saves only the latest content', async () => {
    const save = vi.fn(async (_c: string, v: number) => v + 1);
    const { controller } = setup(save);

    controller.change('a');
    await vi.advanceTimersByTimeAsync(500);
    controller.change('ab');
    await vi.advanceTimersByTimeAsync(500);
    controller.change('abc');
    expect(controller.getState().status).toBe('unsaved');
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('abc', 1);
    expect(controller.getState().status).toBe('saved');
    expect(controller.getState().lastSavedAt).toBeInstanceOf(Date);
  });

  it('saves at least every 5 seconds during continuous typing', async () => {
    const save = vi.fn(async (_c: string, v: number) => v + 1);
    const { controller } = setup(save);
    for (let i = 0; i < 12; i++) {
      controller.change(`v${i}`);
      await vi.advanceTimersByTimeAsync(500); // never pauses for a full second
    }
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toBe('v9');
  });

  it('passes the new version to the next save', async () => {
    const save = vi.fn(async (_c: string, v: number) => v + 1);
    const { controller } = setup(save);
    controller.change('a');
    await controller.flush();
    controller.change('b');
    await controller.flush();
    expect(save.mock.calls.map((c) => c[1])).toEqual([1, 2]);
  });

  it('keeps one save in flight and saves edits made meanwhile afterwards', async () => {
    const { save, calls } = deferredSave();
    const { controller } = setup(save);

    controller.change('first');
    void controller.flush();
    expect(controller.getState().status).toBe('saving');

    controller.change('second');
    void controller.flush(); // ignored while in flight
    expect(save).toHaveBeenCalledTimes(1);
    expect(controller.hasUnsavedChanges()).toBe(true);

    calls[0]!.resolve(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getState().status).toBe('unsaved');

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1]).toMatchObject({ content: 'second', version: 2 });
    calls[1]!.resolve(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getState().status).toBe('saved');
    expect(controller.hasUnsavedChanges()).toBe(false);
  });

  it('reports errors, keeps the content, and saves it on retry', async () => {
    let fail = true;
    const save = vi.fn(async (_c: string, v: number) => {
      if (fail) throw new Error('offline');
      return v + 1;
    });
    const { controller } = setup(save);

    controller.change('draft');
    await controller.flush();
    expect(controller.getState().status).toBe('error');
    expect(controller.hasUnsavedChanges()).toBe(true);

    fail = false;
    await controller.flush();
    expect(save).toHaveBeenLastCalledWith('draft', 1);
    expect(controller.getState().status).toBe('saved');
  });

  it('stops autosaving after a version conflict', async () => {
    const save = vi.fn(async () => {
      throw new ConflictError();
    });
    const { controller } = setup(save);

    controller.change('mine');
    await controller.flush();
    expect(controller.getState().status).toBe('conflict');

    controller.change('more');
    await vi.advanceTimersByTimeAsync(10_000);
    await controller.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe('conflict');
  });

  it('does nothing when there are no changes', async () => {
    const save = vi.fn(async () => 2);
    const { controller, statuses } = setup(save);
    await controller.flush();
    expect(save).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });
});
