import { Link, useSearchParams } from 'react-router';
import { useList } from '../api/queries';
import type { Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { useTicketDialogs } from '../components/useTicketDialogs';
import {
  Avatar,
  Empty,
  Icon,
  PageHeader,
  PartTag,
  PriorityTag,
  RiskBadge,
  StatusBadge,
} from '../components/ui';
import { PRIORITY_LEVEL, httpsUrl, matchesFilter, prNumber, ticketKey } from '../lib/board';
import { ago, cx } from '../lib/format';
import { STATION_LABEL, STATUS_LABEL } from '../lib/pipeline';

const SORTS = {
  key: (a: Ticket, b: Ticket) => (a.num ?? 0) - (b.num ?? 0),
  title: (a: Ticket, b: Ticket) => a.title.localeCompare(b.title),
  station: (a: Ticket, b: Ticket) => STATIONS.indexOf(a.station) - STATIONS.indexOf(b.station),
  prio: (a: Ticket, b: Ticket) =>
    (PRIORITY_LEVEL[b.prio || 'low'] ?? 0) - (PRIORITY_LEVEL[a.prio || 'low'] ?? 0) ||
    +!a.prio - +!b.prio,
  updated: (a: Ticket, b: Ticket) => b.updatedAt - a.updatedAt,
};
type SortKey = keyof typeof SORTS;

export function Component() {
  const tickets = useList('tickets');
  const parts = useList('parts');
  const people = useList('people');
  const { openTicket, dialogs } = useTicketDialogs();
  // Filters live in the URL, so a filtered list can be shared.
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        if (v) p.set(k, v);
        else p.delete(k);
        return p;
      },
      { replace: true },
    );
  const sort = (get('sort') in SORTS ? get('sort') : 'updated') as SortKey;
  const desc = get('dir') === 'desc';

  const rows = tickets
    .filter((t) => matchesFilter(t, { q: get('q'), who: get('who'), part: get('part') }))
    .filter(
      (t) =>
        (!get('status') || t.status === get('status')) &&
        (!get('station') || t.station === get('station')),
    )
    .sort((a, b) => SORTS[sort](a, b) * (desc ? -1 : 1));

  const select = (key: string, label: string, options: (string | [string, string])[]) => (
    <select
      value={get(key)}
      onChange={(e) => set(key, e.target.value)}
      aria-label={label}
      className="field h-9 py-0 pr-7 text-[13px]"
    >
      <option value="">{label}</option>
      {options.map((o) => {
        const [value, text] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={value} value={value}>
            {text}
          </option>
        );
      })}
    </select>
  );
  const Th = ({
    id,
    children,
    className,
  }: {
    id?: SortKey;
    children: React.ReactNode;
    className?: string;
  }) => (
    <th
      className={cx('th', className)}
      aria-sort={id === sort ? (desc ? 'descending' : 'ascending') : undefined}
    >
      {id ? (
        <button
          type="button"
          className="hover:text-ink inline-flex items-center gap-1"
          onClick={() => {
            set('dir', id === sort && !desc ? 'desc' : '');
            set('sort', id === 'updated' ? '' : id);
          }}
        >
          {children}
          {id === sort && <span aria-hidden="true">{desc ? '↑' : '↓'}</span>}
        </button>
      ) : (
        children
      )}
    </th>
  );

  return (
    <>
      <PageHeader
        title="All"
        accent="tickets."
        lede={`${rows.length} of ${tickets.length} tickets`}
      >
        <button type="button" className="btn btn-pri" onClick={() => openTicket({})}>
          <Icon name="plus" />
          New ticket
        </button>
      </PageHeader>
      <div className="grid gap-3 px-6 pb-8">
        <div className="flex flex-wrap gap-2">
          <label className="field flex h-9 items-center gap-2 py-0">
            <Icon name="search" className="text-soft" />
            <input
              value={get('q')}
              onChange={(e) => set('q', e.target.value)}
              type="search"
              placeholder="Search"
              aria-label="Search tickets"
              className="placeholder:text-soft w-52 bg-transparent outline-none"
            />
          </label>
          {select(
            'status',
            'Any status',
            Object.entries(STATUS_LABEL).filter(([s]) => tickets.some((t) => t.status === s)),
          )}
          {select(
            'station',
            'Any station',
            STATIONS.map((s) => [s, STATION_LABEL[s]]),
          )}
          {select(
            'part',
            'Any part',
            parts.map((p) => p.name),
          )}
          {select(
            'who',
            'Anyone',
            people.map((p) => p.name),
          )}
          {params.size > 0 && (
            <button
              type="button"
              className="btn-ghost h-9"
              onClick={() => setParams({}, { replace: true })}
            >
              Clear
            </button>
          )}
        </div>
        <section aria-label="Tickets" className="panel overflow-x-auto">
          {rows.length ? (
            <table className="w-full min-w-[960px] border-collapse">
              <thead>
                <tr>
                  <Th id="key" className="rounded-tl-xl">
                    Key
                  </Th>
                  <Th id="title">Title</Th>
                  <Th>Part</Th>
                  <Th>Owner</Th>
                  <Th id="station">Station</Th>
                  <Th>Status</Th>
                  <Th>Risk</Th>
                  <Th id="prio">Priority</Th>
                  <Th>PR</Th>
                  <Th id="updated" className="rounded-tr-xl">
                    Updated
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const pr = httpsUrl(t.pr);
                  return (
                    <tr key={t.id} className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
                      <td className="td font-mono text-[11px] font-medium whitespace-nowrap">
                        {ticketKey(t) || '—'}
                      </td>
                      <td className="td max-w-0 w-[38%]">
                        <Link
                          to={`/tickets/${t.id}`}
                          className="block truncate font-medium hover:underline"
                        >
                          {t.title}
                        </Link>
                      </td>
                      <td className="td">
                        <PartTag
                          name={t.part}
                          color={parts.find((p) => p.name === t.part)?.color}
                        />
                      </td>
                      <td className="td">
                        <span className="text-muted flex items-center gap-1.5 text-[12.5px] whitespace-nowrap">
                          <Avatar name={t.who} size={20} />
                          {t.who || '—'}
                        </span>
                      </td>
                      <td className="td text-[12.5px]">{STATION_LABEL[t.station]}</td>
                      <td className="td">
                        <StatusBadge status={t.status} />
                      </td>
                      <td className="td">
                        <RiskBadge risk={t.risk} />
                      </td>
                      <td className="td">
                        {t.prio ? <PriorityTag prio={t.prio} /> : <span className="label">—</span>}
                      </td>
                      <td className="td font-mono text-[11px]">
                        {pr ? (
                          <a
                            href={pr}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline"
                          >
                            #{prNumber(pr) ?? 'PR'}
                          </a>
                        ) : (
                          <span className="text-soft">—</span>
                        )}
                      </td>
                      <td className="td label whitespace-nowrap">{ago(t.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>{tickets.length ? 'Nothing matches these filters' : 'No tickets yet'}</Empty>
            </div>
          )}
        </section>
      </div>
      {dialogs}
    </>
  );
}
