import { render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tear } from './boardMotion';

const animate = vi.fn(() => ({ onfinish: null, oncancel: null }));

beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false })));
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

it('hides a torn receipt only while its panel leaves, so the ticket can be opened again', () => {
  Object.assign(HTMLElement.prototype, { animate });
  const { container } = render(
    <>
      <div className="tk-side">
        <div className="tk-receipt">The ticket</div>
      </div>
      <div data-testid="sky" />
    </>,
  );

  const receipt = container.querySelector<HTMLElement>('.tk-receipt')!;
  const sky = container.querySelector<HTMLElement>('[data-testid="sky"]')!;
  tear(container, sky);
  expect(sky.children).toHaveLength(2);
  expect(receipt).toHaveAttribute('data-torn');
  expect(receipt).toBeVisible();
});
