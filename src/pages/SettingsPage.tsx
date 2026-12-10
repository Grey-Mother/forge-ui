import { useState, type FormEvent, type ReactNode } from 'react';
import { exportData } from '../api';
import { useList, useRemove, useResetData, useSave, useSeedInfo } from '../api/queries';
import { Avatar, PageHeader } from '../components/ui';
import { config } from '../config';
import { PART_PALETTE } from '../lib/board';
import { newId } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { toast } from '../lib/toast';

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="panel grid gap-3 p-4">
      <header>
        <h2 className="text-[15px] font-medium">{title}</h2>
        {note && <p className="text-muted mt-0.5 text-[13px]">{note}</p>}
      </header>
      {children}
    </section>
  );
}

function AddForm({ label, onAdd }: { label: string; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean) onAdd(clean);
    setName('');
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={label}
        aria-label={label}
        maxLength={40}
        autoComplete="off"
        className="field h-8 w-52 py-0 text-[13px]"
      />
      <button type="submit" className="btn btn-sm">
        Add
      </button>
    </form>
  );
}

export function Component() {
  const people = useList('people');
  const parts = useList('parts');
  const tickets = useList('tickets');
  const agents = useList('agents');
  const seed = useSeedInfo();
  const me = usePref('me');
  const theme = usePref('theme') || 'dark';
  const savePerson = useSave('people');
  const removePerson = useRemove('people');
  const savePart = useSave('parts');
  const removePart = useRemove('parts');
  const reset = useResetData();
  const [armed, setArmed] = useState(false);
  const slack = agents.find((a) => a.id === 'slack');

  const download = async () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(await exportData(), null, 1)], { type: 'application/json' }),
    );
    Object.assign(document.createElement('a'), { href: url, download: 'forge-board.json' }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader
        title="Settings"
        lede="Who you are, the team and its parts, and where the data lives."
      />
      <div className="grid max-w-3xl gap-4 px-6 pb-10">
        <Section title="You" note="Used for your plan comments. Kept in this browser.">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-[13px]">
              <span className="label">you are</span>
              <select
                value={me}
                onChange={(e) => setPref('me', e.target.value)}
                className="field h-8 py-0 text-[13px]"
              >
                <option value="">pick your name</option>
                {people.map((p) => (
                  <option key={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <div role="group" aria-label="Theme" className="flex gap-1.5">
              {['dark', 'light'].map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  aria-pressed={theme === t}
                  onClick={() => setPref('theme', t)}
                >
                  {t} theme
                </button>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Team" note="The people a ticket can be assigned to.">
          <ul className="flex flex-wrap gap-1.5">
            {people.map((p) => {
              const open = tickets.filter((t) => t.who === p.name && t.col !== 'done').length;
              return (
                <li key={p.id} className="chip gap-2 py-1">
                  <Avatar name={p.name} size={18} />
                  {p.name}
                  <span className="text-soft">{open} open</span>
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    title={open ? 'Their tickets keep the name until reassigned' : undefined}
                    className="hover:text-bad"
                    onClick={() => removePerson.mutate(p.id)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          <AddForm
            label="Add a person"
            onAdd={(name) =>
              !people.some((p) => p.name.toLowerCase() === name.toLowerCase()) &&
              savePerson.mutate({ id: newId('p'), name })
            }
          />
        </Section>

        <Section
          title="Parts"
          note="The parts of the system a ticket belongs to. Each gets a colour on the board."
        >
          <ul className="flex flex-wrap gap-1.5">
            {parts.map((p) => {
              const used = tickets.filter((t) => t.part === p.name).length;
              return (
                <li key={p.id} className="chip gap-2 py-1">
                  <i className="size-1.5 rounded-full" style={{ background: p.color }} />
                  {p.name}
                  <span className="text-soft">{used}</span>
                  {!used && (
                    <button
                      type="button"
                      aria-label={`Remove ${p.name}`}
                      className="hover:text-bad"
                      onClick={() => removePart.mutate(p.id)}
                    >
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <AddForm
            label="Add a part"
            onAdd={(name) =>
              !parts.some((p) => p.name.toLowerCase() === name.toLowerCase()) &&
              savePart.mutate({
                id: newId('part'),
                name,
                color: PART_PALETTE[parts.length % PART_PALETTE.length]!,
              })
            }
          />
        </Section>

        <Section
          title="Forge API"
          note="Set at deploy time in /config.js (FORGE_API_BASE_URL on the container), or VITE_API_BASE_URL in dev."
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="label pt-0.5">base url</dt>
            <dd className="font-mono text-xs">{config.apiBaseUrl || 'not set'}</dd>
            <dt className="label pt-0.5">data</dt>
            <dd>
              This build keeps the board in your browser (localStorage). The API takes over in{' '}
              <code>src/api</code>.
            </dd>
            {slack?.channel && (
              <>
                <dt className="label pt-0.5">slack</dt>
                <dd>
                  Merges are announced in <code>#{slack.name ?? slack.channel}</code>
                </dd>
              </>
            )}
          </dl>
        </Section>

        <Section
          title="Data"
          note={`${tickets.length} tickets in this browser. A reset restores ${seed === 'snapshot' ? 'the local board snapshot (src/seed/board.local.json)' : 'the demo data'} and discards every change you made here.`}
        >
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={download}>
              Export as JSON
            </button>
            <button
              type="button"
              data-armed={armed}
              className="btn btn-danger"
              onClick={() => {
                if (!armed) return setArmed(true);
                reset.mutate(undefined, { onSuccess: () => toast('Data reset to the seed.') });
                setArmed(false);
              }}
            >
              {armed ? 'Click again to reset' : 'Reset data'}
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}
