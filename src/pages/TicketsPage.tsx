import { useState } from 'react';
import { Link } from 'react-router';
import { useNameOf, useTickets } from '../api/queries';
import type { Station, TicketStatus } from '../api/types';
import { STATIONS, TICKET_STATUSES } from '../api/types';
import {
  Empty,
  Icon,
  PageHeader,
  PriorityTag,
  RiskBadge,
  StatusBadge,
  Tag,
} from '../components/ui';
import { Who } from '../components/Who';
import { countBy, isWaitingForChecks, matchesFilter } from '../lib/board';
import { ago } from '../lib/format';
import { STATION_LABEL, STATUS_LABEL } from '../lib/pipeline';

export function Component() {
  const tickets = useTickets();
  const nameOf = useNameOf();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<TicketStatus | ''>('');
  const [station, setStation] = useState<Station | ''>('');
  const [tag, setTag] = useState('');
  const [user, setUser] = useState('');
  const rows = tickets.filter(
    (t) =>
      (!status || t.status === status) &&
      (!station || t.station === station) &&
      matchesFilter(t, { q, tag: tag ? [tag] : [], user: user ? [user] : [] }, nameOf),
  );

  return (
    <>
      <PageHeader
        title="All"
        accent="tickets."
        lede={`${rows.length} of ${tickets.length} tickets, latest change first`}
      />
      <div className="grid gap-3 px-6 pb-8">
        <div className="flex flex-wrap gap-2">
          <label className="field flex h-9 min-w-56 flex-1 items-center gap-2 py-0">
            <Icon name="search" className="text-soft" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              type="search"
              placeholder="Search"
              aria-label="Search tickets"
              className="placeholder:text-soft w-full bg-transparent outline-none"
            />
          </label>
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TicketStatus | '')}
            className="field h-9 py-0"
          >
            <option value="">Any status</option>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <select
            aria-label="Station"
            value={station}
            onChange={(e) => setStation(e.target.value as Station | '')}
            className="field h-9 py-0"
          >
            <option value="">Any station</option>
            {STATIONS.map((s) => (
              <option key={s} value={s}>
                {STATION_LABEL[s]}
              </option>
            ))}
          </select>
          <select
            aria-label="Tag"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            className="field h-9 py-0"
          >
            <option value="">Any tag</option>
            {countBy(tickets, (t) => t.tags).map(([name]) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <select
            aria-label="Created by"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            className="field h-9 py-0"
          >
            <option value="">Anyone</option>
            {countBy(tickets, (t) => [t.user_id]).map(([email]) => (
              <option key={email} value={email}>
                {nameOf(email)}
              </option>
            ))}
          </select>
        </div>
        <section aria-label="Tickets" className="panel overflow-x-auto">
          {rows.length ? (
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <th className="th rounded-tl-xl">Key</th>
                  <th className="th">Title</th>
                  <th className="th">Tags</th>
                  <th className="th">Created by</th>
                  <th className="th">Station</th>
                  <th className="th">Status</th>
                  <th className="th">Priority</th>
                  <th className="th">Risk</th>
                  <th className="th rounded-tr-xl text-right">Changed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
                    <td className="td font-mono text-micro font-semibold whitespace-nowrap">
                      {t.key}
                    </td>
                    <td className="td w-[34%] max-w-0">
                      <Link to={`/tickets/${t.id}`} className="block truncate font-semibold">
                        {t.title}
                      </Link>
                    </td>
                    <td className="td">
                      <span className="flex gap-2">
                        {t.tags.map((name) => (
                          <Tag key={name} name={name} />
                        ))}
                      </span>
                    </td>
                    <td className="td">
                      <span className="text-muted text-caption">
                        <Who email={t.user_id} />
                      </span>
                    </td>
                    <td className="td text-caption">{STATION_LABEL[t.station]}</td>
                    <td className="td">
                      <StatusBadge status={t.status} checking={isWaitingForChecks(t)} />
                    </td>
                    <td className="td">
                      <PriorityTag prio={t.priority} />
                    </td>
                    <td className="td">
                      <RiskBadge risk={t.risk} />
                    </td>
                    <td className="td label text-right whitespace-nowrap">{ago(t.modified)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>
                {tickets.length ? 'Nothing matches the filters' : 'No tickets in forge yet'}
              </Empty>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
