import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useList, useRemove, useSave } from '../api/queries';
import type { Design, Ticket } from '../api/types';
import { useTicketDialogs } from '../components/useTicketDialogs';
import { Empty, Icon, PageHeader } from '../components/ui';
import { httpsUrl, refLabel, refsOf, ticketKey, urlPath } from '../lib/board';
import { newId, plural } from '../lib/format';
import { toast } from '../lib/toast';

function Tile({
  url,
  design,
  tickets,
  partColor,
  onNewTicket,
}: {
  url: string;
  design?: Design;
  tickets: Ticket[];
  partColor: (part?: string) => string | undefined;
  onNewTicket: () => void;
}) {
  const remove = useRemove('designs');
  const [armed, setArmed] = useState(false);
  const name = design?.name ?? urlPath(url);
  return (
    <article className="panel hover:shadow-lift animate-pop flex flex-col overflow-hidden transition-shadow">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={-1}
        aria-hidden="true"
        className="border-line bg-panel2 grid aspect-[16/7] place-content-center gap-1 border-b bg-[radial-gradient(circle_at_1px_1px,var(--color-line)_1px,transparent_0)] bg-[size:16px_16px] p-4 text-center"
      >
        <span className="text-muted font-serif text-2xl leading-tight italic">{name}</span>
      </a>
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="label flex items-center justify-between">
          <span>{refLabel(url)}</span>
          <span>{plural(tickets.length, 'ticket')}</span>
        </div>
        <div>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium [overflow-wrap:anywhere] hover:underline"
          >
            {name}
            <Icon name="arrow" size={11} />
          </a>
          {design && <div className="label truncate">{urlPath(url)}</div>}
        </div>
        {tickets.length > 0 && (
          <ul className="border-line grid gap-0.5 border-t pt-2">
            {tickets.slice(0, 6).map((t) => (
              <li key={t.id}>
                <Link
                  to={`/tickets/${t.id}`}
                  className="hover:bg-panel2 -mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px]"
                >
                  <span className="font-mono text-[11px] font-medium whitespace-nowrap">
                    {ticketKey(t)}
                  </span>
                  <i
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: partColor(t.part) ?? 'var(--color-soft)' }}
                  />
                  <span className="truncate">{t.title}</span>
                </Link>
              </li>
            ))}
            {tickets.length > 6 && <li className="label px-0.5">+ {tickets.length - 6} more</li>}
          </ul>
        )}
        <div className="mt-auto flex gap-1.5 pt-1">
          <button type="button" className="chip" onClick={onNewTicket}>
            + Ticket
          </button>
          {design && (
            <button
              type="button"
              className={`chip ml-auto ${armed ? '!text-bad !border-bad' : ''}`}
              onClick={() => (armed ? remove.mutate(design.id) : setArmed(true))}
            >
              {armed ? 'Click to remove' : 'Remove'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function Component() {
  const designs = useList('designs');
  const tickets = useList('tickets');
  const parts = useList('parts');
  const save = useSave('designs');
  const { openTicket, dialogs } = useTicketDialogs();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');

  // A tile per design, plus any link a ticket still carries after its design was removed.
  const byUrl = new Map<string, { design?: Design; tickets: Ticket[] }>(
    designs.map((d) => [d.url, { design: d, tickets: [] }]),
  );
  for (const t of tickets)
    for (const u of refsOf(t)) {
      if (!byUrl.has(u)) byUrl.set(u, { tickets: [] });
      byUrl.get(u)!.tickets.push(t);
    }
  const last = (x: { design?: Design; tickets: Ticket[] }) =>
    Math.max(x.design?.createdAt ?? 0, ...x.tickets.map((t) => t.updatedAt));
  const tiles = [...byUrl].sort((a, b) => last(b[1]) - last(a[1]));

  const add = (e: FormEvent) => {
    e.preventDefault();
    const link = httpsUrl(url.trim());
    const title = name.trim().replace(/\s+/g, ' ');
    if (!link) return toast('Paste a full https:// link.');
    if (designs.some((d) => d.url === link)) return toast('That design is already here.');
    if (!title) return;
    save.mutate({ id: newId('d'), name: title, url: link, createdAt: Date.now() });
    setName('');
    setUrl('');
  };

  return (
    <>
      <PageHeader
        title="What we're building"
        accent="from."
        lede="Designs the tickets link to: claude.ai artifacts, Figma files, docs. Pick them when you create a ticket; the build agent reads them before it writes code."
      />
      <div className="grid gap-4 px-6 pb-8">
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Design name"
            aria-label="Design name"
            maxLength={80}
            autoComplete="off"
            required
            className="field h-9 w-60 py-0"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            type="url"
            placeholder="Link: claude.ai artifact, Figma, doc…"
            aria-label="Design link"
            maxLength={500}
            autoComplete="off"
            required
            className="field h-9 min-w-56 flex-1 py-0"
          />
          <button type="submit" className="btn btn-pri">
            Add design
          </button>
        </form>
        {tiles.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {tiles.map(([u, x]) => (
              <Tile
                key={u}
                url={u}
                design={x.design}
                tickets={x.tickets.sort((a, b) => b.updatedAt - a.updatedAt)}
                partColor={(p) => parts.find((x) => x.name === p)?.color}
                onNewTicket={() => openTicket({ refs: [u] })}
              />
            ))}
          </div>
        ) : (
          <Empty>No designs yet. Add one above, then pick it when you create a ticket.</Empty>
        )}
      </div>
      {dialogs}
    </>
  );
}
