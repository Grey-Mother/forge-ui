import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cx } from '../lib/format';

const plugins = [remarkGfm];

/** Links in rendered Markdown open in a new tab. */
export function MdLink({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cx('md', className)}>
      <ReactMarkdown remarkPlugins={plugins} components={{ a: MdLink }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
