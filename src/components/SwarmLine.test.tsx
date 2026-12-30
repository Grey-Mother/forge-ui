import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SwarmLine } from './SwarmLine';

describe('the lines under the greeting', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const shown = (): string => screen.getByRole('button').textContent;
  const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
  const all = (): string[] =>
    Array.from({ length: 42 }, () => {
      fireEvent.click(screen.getByRole('button'));
      return shown();
    });

  it('open in the design’s order, change by themselves, and wait under a pointer', () => {
    render(<SwarmLine />);
    expect(shown()).toMatch(/^Do the git thing/);
    pass(9000);
    expect(shown()).toBe('Let Claude cook.');
    fireEvent.pointerEnter(screen.getByRole('button'));
    pass(30_000);
    expect(shown()).toBe('Let Claude cook.');
  });

  it('tell a number only when it is known', () => {
    const { unmount } = render(<SwarmLine working={1} />);
    expect(all().join()).not.toMatch(/[{}]|guys working|sandwiches/);
    unmount();
    render(<SwarmLine working={3} spent={12.5} />);
    const lines: string[] = all();
    expect(new Set(lines).size).toBe(42);
    expect(lines).toContain('Three guys working, zero guys talking. Dream team.');
    expect(lines).toContain('$12.50 for all this? That’s like two sandwiches.');
  });
});
