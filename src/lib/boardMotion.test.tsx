import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tear, useCardMotion } from './boardMotion';

const animate = vi.fn(() => ({ onfinish: null, oncancel: null }));

beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false })));
afterEach(() => {
  animate.mockClear();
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

/** A lane that shows `shown` of the tickets `all`. */
function Board({
  all,
  shown = all,
  held = false,
}: {
  all: string[];
  shown?: string[];
  held?: boolean;
}) {
  const [page, sky] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  useCardMotion(page, sky, held, all);

  return (
    <div ref={page}>
      <div data-lane="backlog">
        {shown.map((id) => (
          <div key={id} data-card={id}>
            {id}
          </div>
        ))}
      </div>
      <div ref={sky} data-testid="sky" />
    </div>
  );
}

describe('a new ticket', () => {
  beforeEach(() => void Object.assign(HTMLElement.prototype, { animate }));

  it('lands alone, and not when the board opens', () => {
    const { rerender, getByTestId } = render(<Board all={['GM-1', 'GM-2']} />);
    expect(getByTestId('sky')).toBeEmptyDOMElement();
    rerender(<Board all={['GM-3', 'GM-1', 'GM-2']} />);
    expect(getByTestId('sky')).toHaveTextContent(/^GM-3$/);
  });

  it('is not one that a filter hid', () => {
    const { rerender, getByTestId } = render(<Board all={['GM-1', 'GM-2']} shown={['GM-1']} />);
    rerender(<Board all={['GM-1', 'GM-2']} />);
    expect(getByTestId('sky')).toBeEmptyDOMElement();
  });

  it('lands after the card in the hand is put down', () => {
    const { rerender, getByTestId } = render(<Board all={['GM-1']} />);
    rerender(<Board all={['GM-2', 'GM-1']} held />);
    expect(getByTestId('sky')).toBeEmptyDOMElement();
    rerender(<Board all={['GM-2', 'GM-1']} />);
    expect(getByTestId('sky')).toHaveTextContent(/^GM-2$/);
  });

  it('does not move with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { rerender, getByTestId } = render(<Board all={['GM-1']} />);
    rerender(<Board all={['GM-2', 'GM-1']} />);
    expect(getByTestId('sky')).toBeEmptyDOMElement();
  });
});
