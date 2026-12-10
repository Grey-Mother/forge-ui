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

export const Component = () => (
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
