import { describe, expect, it } from 'vitest';
import { sectionText } from './planSections';

describe('the text of a section', () => {
  const text = (...lines: string[]): string | undefined =>
    sectionText(lines.join('\n'), 'Done when');

  it.each<{ what: string; lines: string[]; says?: string }>([
    { what: 'up to the next section', lines: ['## Done when', '- one', '## Steps'], says: '- one' },
    { what: 'up to the next title', lines: ['## Done when', '- one', '# Notes'], says: '- one' },
    { what: 'to the end when it is the last', lines: ['## Done when', '', '- one'], says: '- one' },
    { what: 'in any case', lines: ['## DONE WHEN', '- one'], says: '- one' },
    {
      what: 'with its smaller headings',
      lines: ['## Done when', '### Board', '- one', '## Steps'],
      says: '### Board\n- one',
    },
    {
      what: 'with a heading in fenced code',
      lines: ['## Done when', '```', '## Steps', '# Notes', '```', '- one'],
      says: '```\n## Steps\n# Notes\n```\n- one',
    },
    { what: 'of no section in fenced code', lines: ['```', '## Done when', '- one', '```'] },
    { what: 'of an empty section', lines: ['## Done when', '', '## Steps', '- one'] },
    { what: 'of a plan without it', lines: ['# Done when', '- one'] },
  ])('is read $what', ({ lines, says }) => {
    expect(text(...lines)).toBe(says);
  });
});
