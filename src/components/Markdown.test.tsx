import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { InlineMarkdown, Markdown } from './Markdown';

it('links an image instead of loading it', () => {
  const { container } = render(<Markdown>![chart](https://example.com/p.png?d=1)</Markdown>);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByRole('link', { name: 'chart' })).toHaveAttribute(
    'href',
    'https://example.com/p.png?d=1',
  );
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
