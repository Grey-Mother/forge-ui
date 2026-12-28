import type { ReactNode } from 'react';
import type { Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { duration } from '../lib/format';
import { costLabel, stationCost, ticketCost, uncosted } from '../lib/passes';
import { STATION_LABEL } from '../lib/pipeline';

const NO_COST = 'This forge does not serve costs yet. They need a forge newer than 1.3.0.';

function Stat({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col-reverse" title={title}>
      <dt className="text-muted text-caption">{label}</dt>
      <dd className="text-[18px] leading-snug font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** Why the ticket's cost is missing or may be too low; undefined when it is the whole of it. */
function costGap({ cost_usd, runs }: Ticket): string | undefined {
  if (cost_usd === undefined) return NO_COST;
  const n: number = uncosted(runs);
  if (!n) return undefined;
  return `${n === 1 ? '1 run' : `${n} runs`} ended without sending a cost, so the total leaves ${n === 1 ? 'it' : 'them'} out.`;
}

/** From the first run asked for to the last run's end or decision, or to now while it goes on. */
function elapsed({ runs, gates = [], status }: Ticket): string {
  const from: number = Date.parse(runs[0]?.created ?? '');
  const ends: number[] = [...runs.map((r) => r.finished), ...gates.map((g) => g.decided)].flatMap(
    (end) => (end ? [Date.parse(end)] : []),
  );
  const over: boolean = status === 'done' || status === 'cancelled';
  const to: number = over ? Math.max(...ends) : Date.now();
  return Number.isFinite(to - from) ? duration(to - from) : '–';
}

/** The ticket in four numbers. */
export function CostSummary({ ticket, sentBack }: { ticket: Ticket; sentBack: number }) {
  return (
    <dl aria-label="Summary" className="flex flex-wrap gap-x-8 gap-y-2">
      <Stat label="Runs">{ticket.runs.length}</Stat>
      <Stat label="Sent back">{sentBack}</Stat>
      <Stat label="Elapsed">{elapsed(ticket)}</Stat>
      <Stat label="Cost so far" title={costGap(ticket)}>
        {costLabel(ticketCost(ticket), ticket.runs)}
      </Stat>
    </dl>
  );
}

const CELL = 'border-line border-b py-2 tabular-nums fit:py-1';

/** What each station cost over all its runs, and the ticket's total. */
export function StationCosts({ ticket }: { ticket: Ticket }) {
  const gap = costGap(ticket);
  return (
    <div className="border-line border-t px-5 py-4">
      <table className="w-full text-body">
        <caption className="label mb-1 text-left">cost by station</caption>
        <thead>
          <tr className="label text-left">
            <th className={`${CELL} font-normal`}>Station</th>
            <th className={`${CELL} text-right font-normal`}>Runs</th>
            <th className={`${CELL} text-right font-normal`}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {STATIONS.map((station) => {
            const runs = ticket.runs.filter((r) => r.station === station);
            return (
              <tr key={station}>
                <th scope="row" className={`${CELL} text-left font-normal`}>
                  {STATION_LABEL[station]}
                </th>
                <td className={`${CELL} text-right`}>{runs.length || '–'}</td>
                <td className={`${CELL} text-right`}>{costLabel(stationCost(runs), runs)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-semibold tabular-nums">
            <th scope="row" className="pt-2 text-left font-semibold">
              Total
            </th>
            <td className="pt-2 text-right">{ticket.runs.length}</td>
            <td className="pt-2 text-right">{costLabel(ticketCost(ticket), ticket.runs)}</td>
          </tr>
        </tfoot>
      </table>
      {gap && <p className="text-muted mt-2 text-caption">{gap}</p>}
    </div>
  );
}
