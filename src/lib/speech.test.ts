import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hush, speak, spoken } from './speech';

const post = vi.fn();
let worker: { onmessage?: (e: { data: unknown }) => void; onerror?: () => void };

beforeEach(() => {
  vi.useFakeTimers();
  post.mockClear();
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = post;
      terminate = vi.fn();
      onmessage?: (e: { data: unknown }) => void;
      onerror?: () => void;
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        worker = this;
      }
    },
  );
});
afterEach(() => {
  hush();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says keys and times as a person does', () => {
  expect(spoken('GM-7 takes 1h 20m so far')).toBe('G M 7 takes 1 hour 20 minutes so far');
});

it('goes on at reading speed when it is muted, and never loads the voice', () => {
  const onEnd = vi.fn();
  speak('GM-7 shipped', { isMuted: true, onEnd, onLoad: vi.fn() });
  vi.advanceTimersByTime(4000);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(post).not.toHaveBeenCalled();
});

it('waits for the voice, and goes on without it when it does not work', async () => {
  const onEnd = vi.fn();
  const onLoad = vi.fn();
  speak('GM-7 shipped', { isMuted: false, onEnd, onLoad });
  expect(post).toHaveBeenCalledWith('G M 7 shipped');
  worker.onmessage?.({ data: { loaded: 40 } });
  expect(onLoad).toHaveBeenLastCalledWith(40);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(onEnd).not.toHaveBeenCalled();
  worker.onerror?.();
  await vi.advanceTimersByTimeAsync(4000);
  expect(onEnd).toHaveBeenCalledOnce();
});

it('does not go on once stopped', () => {
  const onEnd = vi.fn();
  speak('Hello', { isMuted: true, onEnd, onLoad: vi.fn() })();
  vi.advanceTimersByTime(60_000);
  expect(onEnd).not.toHaveBeenCalled();
});
