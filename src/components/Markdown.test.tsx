import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { wholePart, wordsIn } from '../lib/planComments';
import { InlineMarkdown, Markdown } from './Markdown';

it('links an image instead of loading it', () => {
  const { container } = render(<Markdown>![chart](https://example.com/p.png?d=1)</Markdown>);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByRole('link', { name: 'chart' })).toHaveAttribute(
    'href',
    'https://example.com/p.png?d=1',
  );
});

it('does not show an image from its data either', () => {
  const { container } = render(<Markdown>![board](data:image/png;base64,iVBORw0KGgo=)</Markdown>);
  expect(container.querySelector('img')).toBeNull();
});

it.each([
  ['a list in a list, 2000 deep', '- '.repeat(2000) + 'end'],
  ['quotes, 2000 deep', '> '.repeat(2000) + 'end'],
  ['a megabyte', 'word '.repeat(200_000) + 'end'],
])('shows text that would hang the parser as it is: %s', (_, text) => {
  const { container } = render(<Markdown>{text}</Markdown>);
  expect(container.querySelector('ul, blockquote')).toBeNull();
  expect(container).toHaveTextContent(/end$/);
});

it('shows text that would hang the parser as it is on a card too', () => {
  const { container } = render(<InlineMarkdown>{'- '.repeat(2000) + 'end'}</InlineMarkdown>);
  expect(container).toHaveTextContent(/end$/);
});

it('still renders a long rule as a rule', () => {
  const { container } = render(<Markdown>{'a\n\n' + '-'.repeat(80) + '\n\nb'}</Markdown>);
  expect(container.querySelector('hr')).not.toBeNull();
});

describe('the lines of a numbered text', () => {
  const NESTED = '- a\n  - b\n  - c\n- d\n  goes on\n\n1. e\n\n   f\n   g';
  const TABLE = '| Name | Size |\n| - | - |\n| api | big |\n| web | small |';

  function numbered(text: string): HTMLElement {
    const { container } = render(<Markdown numbered>{text}</Markdown>);

    return container;
  }

  it.each([
    { line: 1, to: 3 },
    { line: 2, to: 2 },
    { line: 3, to: 3 },
    { line: 4, to: 5 },
    { line: 7, to: 10 },
  ])('counts a list item with what is nested in it as lines $line to $to', ({ line, to }) => {
    const plan = numbered(NESTED);
    const part = plan.querySelector<HTMLElement>(`[data-line="${line}"]`)!;
    expect(wholePart(plan, part)).toMatchObject({ start_line: line, end_line: to });
  });

  it('finds the lines of words picked across nested items', () => {
    const plan = numbered(NESTED);
    const range = document.createRange();
    range.setStart(plan.querySelector('[data-line="1"]')!, 0);
    range.setEndAfter(plan.querySelector('[data-line="2"]')!);
    expect(wordsIn(plan, range)).toMatchObject({ start_line: 1, end_line: 2 });
  });

  it('keeps the cells and the rows of a table apart in the quote', () => {
    const plan = numbered(TABLE);
    const row = plan.querySelector<HTMLElement>('[data-line="3"]')!;
    expect(wholePart(plan, row)).toMatchObject({
      start_line: 3,
      end_line: 3,
      quote: 'api | big',
    });
    const range = document.createRange();
    range.selectNodeContents(plan.querySelector('table')!);
    range.setStart(plan.querySelector('th')!.firstChild!, 0);
    range.setEnd(plan.querySelector('[data-line="4"] td')!.firstChild!, 3);
    expect(wordsIn(plan, range)).toMatchObject({
      start_line: 1,
      end_line: 4,
      quote: 'Name | Size\napi | big\nweb',
    });
  });
});
