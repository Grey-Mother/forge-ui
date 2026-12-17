import { useState, type FormEvent } from 'react';
import { API_BASE } from '../api';
import { useHealth } from '../api/queries';
import { PageHeader } from '../components/ui';
import { cx } from '../lib/format';
import { setPref, toUserId, usePref } from '../lib/prefs';
import { toast } from '../lib/toast';

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="panel p-4">
      <h2 className="text-title font-semibold">{title}</h2>
      <p className="text-muted mt-0.5 mb-3 text-body">{note}</p>
      {children}
    </section>
  );
}

function Health() {
  const { data, error, isPending } = useHealth();
  if (isPending) return <p className="label animate-breathe">asking forge…</p>;
  if (error) return <p className="text-bad text-body">{error.message}</p>;
  const dot = (ok: boolean) => <i className={cx('size-2 rounded-full', ok ? 'bg-ok' : 'bg-bad')} />;
  return (
    <ul className="grid gap-1.5 text-body">
      <li className="flex items-center gap-2 font-semibold">
        {dot(data.status === 'ok')} forge is {data.status}
      </li>
      {data.dependencies.map((d) => (
        <li key={d.name} className="text-muted flex items-center gap-2">
          {dot(d.status === 'healthy')} {d.name}: {d.status}
        </li>
      ))}
    </ul>
  );
}

export function Component() {
  const me = usePref('me');
  const theme = usePref('theme') === 'dark' ? 'dark' : 'light';
  const [name, setName] = useState(me);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const id = toUserId(name);
    setPref('me', id);
    setName(id);
    toast(id ? `You are ${id}.` : 'Name cleared: you can read, but not submit or delete.');
  };

  return (
    <>
      <PageHeader title="Settings" lede="Who you are to forge, and how this UI reaches it." />
      <div className="grid max-w-[760px] gap-4 px-6 pb-10">
        <Section
          title="You"
          note="Sent to forge as X-User-Id on every request, and saved as the creator of tickets you submit. Kept in this browser. Forge has no sign-in yet, so anyone can use any name."
        >
          <form onSubmit={save} className="flex flex-wrap items-center gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Your user id"
              placeholder="your name"
              autoComplete="username"
              spellCheck={false}
              maxLength={100}
              className="field w-56"
            />
            <button type="submit" className="btn btn-pri" disabled={toUserId(name) === me}>
              Save
            </button>
          </form>
        </Section>
        <Section title="Theme" note="Kept in this browser.">
          <div role="group" aria-label="Theme" className="flex gap-1.5">
            {(['light', 'dark'] as const).map((t) => (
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
        </Section>
        <Section
          title="Forge API"
          note="Every ticket on every page comes from forge. Nothing is stored in this UI."
        >
          <dl className="mb-3 grid gap-1.5 text-body">
            <div className="flex gap-3">
              <dt className="label w-20 pt-0.5">api base</dt>
              <dd>
                <code className="font-mono text-caption">{API_BASE}</code>{' '}
                <span className="text-muted">
                  on this origin, proxied to forge (set by FORGE_API_URL).
                </span>
              </dd>
            </div>
          </dl>
          <Health />
        </Section>
      </div>
    </>
  );
}
