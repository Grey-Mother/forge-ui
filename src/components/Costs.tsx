import type { ReactNode } from 'react';
import type { Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { isWaitingForChecks } from '../lib/board';
import { costLabel, stationCost, ticketCost, uncosted } from '../lib/passes';
import { STATION_LABEL, STATUS_LABEL, WAITING_FOR_CHECKS } from '../lib/pipeline';

const NO_COST = 'This forge does not serve costs yet. They need a forge newer than 1.3.0.';

function Stat({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="panel px-4 py-3" title={title}>
      <dt className="label">{label}</dt>
      <dd className="mt-0.5 text-[22px] leading-7 font-semibold tabular-nums">{children}</dd>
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

/** The ticket in four numbers. */
export function CostSummary({ ticket, passes }: { ticket: Ticket; passes: number }) {
  return (
    <dl aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label="status">
        {isWaitingForChecks(ticket) ? WAITING_FOR_CHECKS : STATUS_LABEL[ticket.status]}
      </Stat>
      <Stat label="passes">{passes}</Stat>
      <Stat label="station runs">{ticket.runs.length}</Stat>
      <Stat label="cost so far" title={costGap(ticket)}>
        {costLabel(ticketCost(ticket), ticket.runs)}
      </Stat>
    </dl>
  );
}

const CELL = 'border-line border-b py-2 tabular-nums';

/** What each station cost over all its runs, and the ticket's total. */
export function StationCosts({ ticket }: { ticket: Ticket }) {
  const gap = costGap(ticket);
  return (
    <div className="border-line border-t px-5 py-4 lg:border-t-0 lg:border-l">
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
