// Plan comments are anchored to a line of the plan by quoting it: the line's Markdown source,
// whitespace collapsed, cut to 160 characters. These helpers produce that quote.

const MARKER = /^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;
export const toQuote = (source: string) =>
  source.replace(MARKER, '').replace(/\s+/g, ' ').trim().slice(0, 160);

/** The quote of every commentable line in a plan: headings, list items, paragraphs, code blocks. */
export function planQuotes(plan: string): string[] {
  const out: string[] = [];
  const lines = plan.replace(/\r/g, '').split('\n');
  let para: string[] = [];
  let lastWasItem = false;
  const flush = () => {
    if (para.length) out.push(para.join(' '));
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!);
      out.push(code.join('\n'));
      lastWasItem = false;
    } else if (/^#{1,6}\s+/.test(line) || /^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      out.push(line);
      lastWasItem = !line.startsWith('#');
    } else if (!line.trim()) {
      flush();
    } else if (!para.length && lastWasItem && /^\s+\S/.test(line)) {
      out[out.length - 1] += ' ' + line.trim(); // a list item's continuation line
    } else {
      para.push(line.trim());
      lastWasItem = false;
    }
  }
  flush();
  return out.map(toQuote);
}
