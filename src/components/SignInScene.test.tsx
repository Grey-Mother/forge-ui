import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SignInMotion } from '../lib/signInMotion';
import { BEAT } from '../lib/signInScene';
import { SignInScene } from './SignInScene';

afterEach(() => vi.restoreAllMocks());

it('takes a card through all four stations, and adds a star for it', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(760);
  // NOTE: the page's own clock stands still, so only the steps below move it.
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
  render(<SignInScene pose="idle">Hello</SignInScene>);
  const root: HTMLElement = screen.getByRole('main');
  const motion = new SignInMotion(root);
  const rocket = root.querySelector<SVGElement>('[data-rocket]');
  const stars = () => root.querySelectorAll('.sign-in-star.on').length;

  motion.step(0.05);
  expect(stars()).toBe(5);
  let launched = false;
  // NOTE: the review and the launch run slower than a beat, so a round is longer than four of them.
  for (let frame = 0; frame < (BEAT * 6.5) / 0.05; frame++) {
    motion.step(0.05);
    launched ||= rocket?.style.opacity === '1';
    // NOTE: reading the whole drawing is slow, so not on every frame.
    if (frame % 10 === 0) expect(root.innerHTML).not.toMatch(/NaN|undefined|Infinity/);
  }
  expect(launched).toBe(true);
  expect(stars()).toBe(6);
});
