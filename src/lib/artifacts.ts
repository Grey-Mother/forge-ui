import type { Design, Station, Ticket } from '../api/types';
import { httpsUrl, prNumber, refsOf, ticketKey, urlPath } from './board';

// Mirrors the Forge API's Artifact: a reference to something a ticket produced or builds from.
export type ArtifactType = 'plan' | 'review' | 'design' | 'pr' | 'design-update';

export interface Artifact {
  id: string;
  type: ArtifactType;
  name: string;
  ticket: Ticket;
  /** The station that produced it, when a run did. */
  station?: Station;
  /** An outside link; artifacts without one are read on the ticket's page. */
  url?: string;
  at: number;
}

export const ARTIFACT_LABEL: Record<ArtifactType, string> = {
  plan: 'Plan',
  review: 'Review notes',
  design: 'Design',
  pr: 'Pull request',
  'design-update': 'Design update',
};

/** Everything the tickets carry: plans, review notes, design updates, PRs and linked designs. */
export function artifactsOf(tickets: Ticket[], designs: Design[]): Artifact[] {
  return tickets
    .flatMap((ticket) => {
      const key = ticketKey(ticket) || ticket.title;
      const pr = httpsUrl(ticket.pr);
      const make = (type: ArtifactType, name: string, rest: Partial<Artifact> = {}): Artifact => ({
        id: `${ticket.id}:${type}:${rest.url ?? ''}`,
        type,
        name,
        ticket,
        at: ticket.updatedAt,
        ...rest,
      });
      return [
        ticket.plan &&
          make('plan', `Plan for ${key}`, {
            station: 'plan',
            at: ticket.planAt ?? ticket.updatedAt,
          }),
        pr &&
          make(
            'pr',
            `PR${prNumber(pr) ? ` #${prNumber(pr)}` : ''} · ${urlPath(pr).split('/').slice(1, 3).join('/')}`,
            { station: 'build', url: pr },
          ),
        ticket.review && make('review', `Review of ${key}`, { station: 'review' }),
        ticket.designUpdate &&
          make(
            'design-update',
            `Design update from ${key}${ticket.designApplied ? ' (applied)' : ' (pending)'}`,
            { station: 'build' },
          ),
        ...refsOf(ticket).map((url) =>
          make('design', designs.find((d) => d.url === url)?.name ?? urlPath(url), { url }),
        ),
      ].filter((a): a is Artifact => !!a);
    })
    .sort((a, b) => b.at - a.at);
}
