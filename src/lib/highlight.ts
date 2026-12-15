import { useEffect, type RefObject } from 'react';

const NAME: string = 'search';

/** Every place `q` is in the text of `root`'s tickets. */
function matchesIn(root: HTMLElement, q: string): Range[] {
  const needle: string = q.trim().toLowerCase();
  if (!needle) return [];
  const ranges: Range[] = [];
  for (const ticket of root.querySelectorAll('[data-ticket]')) {
    const texts: TreeWalker = document.createTreeWalker(ticket, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text: string = texts.currentNode.nodeValue?.toLowerCase() ?? '';
      let at: number = text.indexOf(needle);
      while (at >= 0) {
        const range: Range = document.createRange();
        range.setStart(texts.currentNode, at);
        range.setEnd(texts.currentNode, at + needle.length);
        ranges.push(range);
        at = text.indexOf(needle, at + needle.length);
      }
    }
  }

  return ranges;
}

/**
 * Marks `q` in the tickets under `ref` with the browser's own highlights, styled by
 * ::highlight(search), so no card has to know about the search.
 */
export function useHighlight(ref: RefObject<HTMLElement | null>, q: string) {
  // NOTE: no dependencies, since any render can replace the text the ranges point into.
  useEffect(() => {
    if (!ref.current || !globalThis.CSS?.highlights) return;
    CSS.highlights.set(NAME, new Highlight(...matchesIn(ref.current, q)));
    return () => void CSS.highlights.delete(NAME);
  });
}
