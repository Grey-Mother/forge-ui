import { NotInForge, type Gap } from '../components/NotInForge';
import { PageHeader } from '../components/ui';

function GapPage({
  title,
  accent,
  lede,
  gaps,
}: {
  title: string;
  accent: string;
  lede: string;
  gaps: Gap[];
}) {
  return (
    <>
      <PageHeader title={title} accent={accent} lede={lede} />
      <div className="max-w-[900px] px-6 pb-8">
        <NotInForge title="Not in forge yet" gaps={gaps} />
      </div>
    </>
  );
}

export const Designs = () => (
  <GapPage
    title="What we're building"
    accent="from."
    lede="The designs tickets are built from: claude.ai artifacts, Figma files, docs."
    gaps={[
      {
        what: 'The list of designs',
        needs: (
          <>
            An <code>artifacts</code> table with a <code>design</code> type, and <code>GET</code>,{' '}
            <code>POST</code> and <code>DELETE /v1/artifacts</code> (GM-019). This page is then{' '}
            <code>GET /v1/artifacts?type=design</code>.
          </>
        ),
      },
      {
        what: 'Designs on a ticket',
        needs: (
          <>
            A <code>ticket_artifacts</code> link table,{' '}
            <code>POST /v1/tickets/{'{id}'}/artifacts</code>, and an <code>artifacts</code> field on{' '}
            <code>GET /v1/tickets/{'{id}'}</code> (GM-020).
          </>
        ),
      },
      {
        what: 'Design updates after a merge',
        needs: <>Design revisions that a merged pull request publishes or discards (GM-021).</>,
      },
    ]}
  />
);

export const Artifacts = () => (
  <GapPage
    title="What the factory"
    accent="made."
    lede="Plans, pull requests and review notes from every run."
    gaps={[
      {
        what: 'Plans and review notes',
        needs: (
          <>
            Forge stores each run&apos;s output document in <code>stations.output</code> but does
            not return it. It needs <code>output</code>, <code>reason</code>, <code>created</code>{' '}
            and <code>modified</code> on the station record, or a{' '}
            <code>
              GET /v1/tickets/{'{id}'}/runs/{'{run_id}'}
            </code>
            .
          </>
        ),
      },
      {
        what: 'Pull requests',
        needs: (
          <>
            A <code>pull_requests</code> table filled from the build run&apos;s output, and a{' '}
            <code>pull_requests</code> field on the ticket (GM-025).
          </>
        ),
      },
      {
        what: 'Other artifacts',
        needs: (
          <>
            The <code>artifacts</code> table and <code>/v1/artifacts</code> (GM-019), plus the
            ticket link (GM-020).
          </>
        ),
      },
    ]}
  />
);

export const Agents = () => (
  <GapPage
    title="The factory"
    accent="line."
    lede="The agents of each station, their prompts, and the agents that check their work."
    gaps={[
      {
        what: 'Agent prompts',
        needs: (
          <>
            Forge pins a <code>config_version</code> on every ticket but has no config to read. It
            needs a <code>config_versions</code> table holding each station&apos;s prompt, with{' '}
            <code>GET /v1/config</code> and <code>PUT /v1/config/agents/{'{station}'}</code>.
          </>
        ),
      },
      {
        what: 'Checking agents',
        needs: (
          <>
            The extra agents of a loop (name, prompt, order, on or off) in the same config, with the
            round limit.
          </>
        ),
      },
      {
        what: 'Who is working now',
        needs: (
          <>
            Run times on the station record (<code>created</code>, <code>modified</code>), so the
            line can show a run in progress and how long it has taken.
          </>
        ),
      },
    ]}
  />
);
