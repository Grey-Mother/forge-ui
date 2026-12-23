import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { NotFound } from './NotFound';

afterEach(() => vi.restoreAllMocks());

it('leads to the board, and brings the agent back to its ring and lets it go again', async () => {
  let tick: FrameRequestCallback = () => {};
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((next) => {
    tick = next;
    return 0;
  });
  const { container } = render(<NotFound />, { wrapper: MemoryRouter });
  expect(screen.getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');

  let now = 1;
  const play = (seconds: number) => {
    for (let i = 0; i < seconds / 0.05; i++) tick((now += 50));
  };
  // NOTE: how far the agent is from the middle of the ring, whose radius is 84.
  const fromMiddle = (): number => {
    const [x, y] = screen.getByRole('button').style.transform.match(/-?[\d.]+/g) ?? [];
    return Math.hypot(Number(x) - 320, Number(y) - 180);
  };

  play(1);
  expect(fromMiddle()).toBeGreaterThan(120);
  await userEvent.click(screen.getByRole('button', { name: 'Bring it back' }));
  play(3);
  expect(fromMiddle()).toBeCloseTo(84, 0);
  await userEvent.click(screen.getByRole('button', { name: 'Let it go' }));
  play(5);
  expect(fromMiddle()).toBeGreaterThan(120);
  expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/);
});
