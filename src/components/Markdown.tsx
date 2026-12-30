import { memo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cx } from '../lib/format';
import { rehypeLines } from '../lib/planComments';
import { rehypeSections } from '../lib/planSections';

const plugins = [remarkGfm];

/** Links in rendered Markdown open in a new tab. */
export function MdLink({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** An image as a link: loading it would tell its host who reads the text, and when. */
function MdImage({ src, alt }: { src?: unknown; alt?: string }) {
  const href: string = typeof src === 'string' ? src : '';
  return <MdLink href={href}>{alt || href}</MdLink>;
}

/** Past this length, or with this many list items or quotes inside each other, parsing hangs. */
const MAX_CHARS = 100_000;
const TOO_DEEP = /^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])[ \t])[ \t]*){50}/m;
const hangs = (text: string): boolean => text.length > MAX_CHARS || TOO_DEEP.test(text);

export function Markdown({
  children,
  className,
  numbered = false,
  sections = false,
}: {
  children: string;
  className?: string;
  /** Marks each part with its line in the source, for comments on it. */
  numbered?: boolean;
  /** Folds each `##` section, as a plan has them. */
  sections?: boolean;
}) {
  if (hangs(children)) return <p className={cx('whitespace-pre-wrap', className)}>{children}</p>;

  return (
    <div className={cx('md', className)}>
      <ReactMarkdown
        remarkPlugins={plugins}
        rehypePlugins={[...(numbered ? [rehypeLines] : []), ...(sections ? [rehypeSections] : [])]}
        components={{ a: MdLink, img: MdImage }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Markdown as running text, for a line or two of it: no blocks, lists or links. */
export const InlineMarkdown = memo(function InlineMarkdown({ children }: { children: string }) {
  // NOTE: on the board, so one bad description would hang it for everyone with the ticket in view
  if (hangs(children)) return children;

  return (
    <ReactMarkdown
      remarkPlugins={plugins}
      allowedElements={['strong', 'em', 'del', 'code']}
      unwrapDisallowed
    >
      {children}
    </ReactMarkdown>
  );
});

/** Markdown that shows its start, and the rest on a click, when it is long. */
export function FoldedMarkdown({
  text,
  moreClass = 'btn btn-sm mt-2.5',
}: {
  text: string;
  moreClass?: string;
}) {
  const long = text.length > 420 || text.split('\n').length > 8;
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div
        className={cx(
          long &&
            !open &&
            'max-h-36 overflow-hidden [mask-image:linear-gradient(#000_60%,transparent)]',
        )}
      >
        <Markdown>{text}</Markdown>
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={moreClass}
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}
