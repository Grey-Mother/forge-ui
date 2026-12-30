import { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { wordsIn } from '../lib/planComments';
import { foldedAt } from '../lib/planSections';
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

it('says which title stands in for folded words', () => {
  render(<Reading />);
  const at = (words: string): string | null | undefined => {
    const range: Range = document.createRange();
    range.selectNodeContents(screen.getByText(words, { selector: 'details *' }).firstChild!);
    return foldedAt(range)?.textContent;
  };

  expect(at('No limit.')).toBe('Current state');
  expect(at('Current state')).toBeUndefined();
  expect(at('Fewer calls.')).toBeUndefined();
});

it('leaves out of a quote what a folded section hides', () => {
  const { container } = render(<Reading />);
  const quote = (): string | undefined => {
    const range: Range = document.createRange();
    range.setStart(screen.getByText('Fewer calls.').firstChild!, 0);
    range.setEnd(screen.getByText('None.').firstChild!, 5);
    return wordsIn(container, range)?.quote;
  };

  expect(quote()).toMatch(/^Fewer calls\.\s*Current state\s*Risks and open questions\s*None\.$/);
  screen.getByText('No limit.').closest('details')!.open = true;
  expect(quote()).toContain('No limit.');
});
