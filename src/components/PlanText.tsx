import { memo, useMemo, type RefObject } from 'react';
import { cx } from '../lib/format';
import type { Heading } from '../lib/planComments';
import { goToLine, isForBuilder, sectionsOf } from '../lib/planSections';
import { Markdown } from './Markdown';

/** A plan to read: what a person decides on is open, what the build agent works from is folded. */
// NOTE: kept out of every keystroke in a comment, so the words picked in it stay picked.
export const PlanText = memo(function PlanText({ children }: { children: string }) {
  return (
    <Markdown numbered sections className="md-plan text-(--tk-text)">
      {children}
    </Markdown>
  );
});

function Sections({
  title,
  sections,
  onPick,
}: {
  title: string;
  sections: Heading[];
  onPick: (line: number) => void;
}) {
  if (!sections.length) return null;

  return (
    <div>
      <h3 className="text-muted px-2 pb-1 text-caption">{title}</h3>
      <ul>
        {sections.map(({ line, text }) => (
          <li key={line}>
            <button
              type="button"
              onClick={() => onPick(line)}
              className="hover:bg-panel2 w-full rounded-md px-2 py-1 text-left text-body transition-colors"
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The plan's sections beside it, by who they are for. `box` is what scrolls. */
export function PlanContents({
  content,
  box,
  className,
}: {
  content: string;
  box: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const sections: Heading[] = useMemo(() => sectionsOf(content), [content]);
  if (!sections.length) return null;
  const pick = (line: number) => goToLine(box.current, line);
  const fold = (open: boolean) =>
    box.current?.querySelectorAll('details').forEach((section) => (section.open = open));

  return (
    <nav
      aria-label="Parts of the plan"
      className={cx(
        'border-line hidden w-[220px] flex-none flex-col gap-5 overflow-y-auto border-r px-3 py-6 min-[1200px]:flex',
        className,
      )}
    >
      <Sections
        title="For you to review"
        sections={sections.filter(({ text }) => !isForBuilder(text))}
        onPick={pick}
      />
      <Sections
        title="For the build agent"
        sections={sections.filter(({ text }) => isForBuilder(text))}
        onPick={pick}
      />
      <div className="flex gap-1">
        <button type="button" className="tk-btn h-7 px-2 text-caption" onClick={() => fold(true)}>
          Open all
        </button>
        <button type="button" className="tk-btn h-7 px-2 text-caption" onClick={() => fold(false)}>
          Fold all
        </button>
      </div>
    </nav>
  );
}
