import { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PlanContents, PlanText } from './PlanText';

const PLAN = [
  '# Add a limit',
  '## Goal',
  'Fewer calls.',
  '## Current state',
  'No limit.',
  '```sh',
  '## not a section',
  '```',
  '## Risks and open questions',
  'None.',
].join('\n');

function Reading() {
  const box = useRef<HTMLDivElement>(null);

  return (
    <>
      <PlanContents content={PLAN} box={box} />
      <div ref={box}>
        <PlanText>{PLAN}</PlanText>
      </div>
    </>
  );
}

const isOpen = (words: string): boolean => screen.getByText(words).closest('details')!.open;

it('opens what a person decides on, folds the rest, and opens a part that is picked', () => {
  Element.prototype.scrollTo = vi.fn();
  const { container } = render(<Reading />);
  expect([isOpen('Fewer calls.'), isOpen('No limit.'), isOpen('None.')]).toEqual([
    true,
    false,
    true,
  ]);

  // NOTE: comments count the parts in this order.
  const lines = [...container.querySelectorAll<HTMLElement>('[data-line]')];
  expect(lines.map((part) => Number(part.dataset.line))).toEqual([1, 2, 3, 4, 5, 7, 9, 10]);

  expect(screen.queryByRole('button', { name: 'not a section' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Current state' }));
  expect(isOpen('No limit.')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Fold all' }));
  expect(isOpen('Fewer calls.')).toBe(false);
});
