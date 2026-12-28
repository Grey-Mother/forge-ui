import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ClientScene, ease, rompAt } from './ClientScene';

afterEach(() => vi.restoreAllMocks());

it('shows only what the role allows, and types the first question', () => {
  let frame: FrameRequestCallback = () => undefined;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((next) => {
    frame = next;
    return 1;
  });
  render(<ClientScene access={['read']} />);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Show me the forge board',
    'Where is GM-123, and what does its plan say?',
  ]);

  const typed = document.querySelector('[data-part="typed"]');
  expect(typed).toHaveTextContent('');
  // NOTE: two seconds, in the steps a frame may take.
  for (let ms = 0; ms <= 2000; ms += 50) frame(ms);
  expect(typed).toHaveTextContent('Show me the forge board');

  const agent = screen.getByRole('button', { name: 'Poke the agent' });
  expect(agent.style.scale).toBe('1');
  fireEvent.click(agent);
  for (let ms = 2050; ms <= 3000; ms += 50) frame(ms);
  expect(Number(agent.style.scale)).toBeLessThan(0.5);
});

it('runs a lap when poked, then up to the client, and is home after each', () => {
  const far = (pokes: number, t: number): number => {
    const { x, y } = rompAt(pokes, t);
    return Math.round(Math.hypot(x, y));
  };
  expect(far(1, 1)).toBe(48);
  expect(rompAt(2, 1.1)).toMatchObject({ x: -146, y: -248 });
  for (const pokes of [1, 2])
    expect([far(pokes, 0), far(pokes, 2.35), far(pokes, 9)]).toEqual([0, 0, 0]);
});

it('eases from 0 to 1 and stays there', () => {
  expect([0, 1, 2, 3, 9].map((t) => ease(t, 1, 3))).toEqual([0, 0, 0.5, 1, 1]);
});
