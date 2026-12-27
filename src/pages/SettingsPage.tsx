import { cabinet } from '@lucasmarkes/hairline';
import { useState, type FormEvent, type ReactNode } from 'react';
import { API_BASE, isInvalidRequest } from '../api';
import { useHealth, useMe, useOrganizations, useUpdateMe } from '../api/queries';
import type { Me, Organization } from '../api/types';
import { AiPlans } from '../components/AiPlans';
import { RoleMark } from '../components/Engraving';
import { Field, useProblems } from '../components/Field';
import { Figure } from '../components/Figure';
import { McpSetup } from '../components/McpSetup';
import { Avatar, PageHeader } from '../components/ui';
import { cx } from '../lib/format';
import { nudge } from '../lib/nudge';
import { MAX_NICKNAME, ROLE_NAME, fullRole, nameOf } from '../lib/people';
import { setPref, usePref } from '../lib/prefs';
import { toast } from '../lib/toast';

/** One subject of the page: what it is on the left, its card on the right; stacked on a phone. */
function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="border-line grid gap-x-10 gap-y-4 border-t py-8 md:grid-cols-[220px_minmax(0,1fr)]"
    >
      <div>
        <h2 className="text-title font-semibold">{title}</h2>
        <p className="text-muted mt-1 text-body text-pretty">{note}</p>
      </div>
      {children}
    </section>
  );
}

const REFUSED: string = 'Forge can’t use this one. Leave out @ and hidden characters.';

/** The person as everyone else sees them, changing while they type, and the field to change it. */
function Profile({ me }: { me: Me }) {
  const update = useUpdateMe();
  const { problems, setProblems, onInput } = useProblems();
  const [nickname, setNickname] = useState(me.nickname ?? '');
  const typed: string = nickname.trim();
  const changed: boolean = typed !== (me.nickname ?? '');
  const shown: string = nameOf({ ...me, nickname: typed || undefined });
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (update.isPending || !changed) return;
    setProblems({});
    update.mutate(
      { nickname },
      {
        onSuccess: (saved) => {
          // NOTE: what was typed while it was saving stays.
          setNickname((now) => (now === nickname ? (saved.nickname ?? '') : now));
          toast(
            saved.nickname
              ? `You are now ${saved.nickname}.`
              : 'Your nickname is gone. People see your own name again.',
          );
        },
        onError: (error) => {
          const refused = { nickname: isInvalidRequest(error) ? REFUSED : error.message };
          setProblems(refused);
          nudge(form, refused);
        },
      },
    );
  };

  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center gap-4 p-5">
        <Avatar name={me.email} label={shown} size={56} />
        <div className="min-w-0">
          <p
            dir="auto"
            className="text-left font-serif text-[30px] leading-9 italic [overflow-wrap:anywhere]"
          >
            {shown}
          </p>
          <p className="text-muted text-caption [overflow-wrap:anywhere]">{me.email}</p>
        </div>
      </div>
      <form onSubmit={save} onInput={onInput} noValidate className="border-line border-t p-5">
        <Field name="nickname" label="Nickname" problems={problems}>
          {(props) => (
            <input
              {...props}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={me.name ?? me.email}
              maxLength={MAX_NICKNAME}
              autoComplete="nickname"
              dir="auto"
              className="field h-9 w-full py-0"
            />
          )}
        </Field>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted text-caption">
            Leave it empty to use the name from your Google account.
          </p>
          <button
            type="submit"
            className="btn btn-pri ml-auto"
            aria-disabled={update.isPending || !changed}
          >
            {update.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
      <div className="border-line flex gap-2.5 border-t px-5 py-4">
        <RoleMark role={me.role} />
        <p className="text-muted text-caption">
          <b className="text-ink font-semibold">{ROLE_NAME[me.role]}.</b> {fullRole(me.role)}
        </p>
      </div>
    </div>
  );
}

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

function ThemePicker() {
  const theme = usePref('theme') === 'dark' ? 'dark' : 'light';
  return (
    <div role="radiogroup" aria-label="Theme" className="views justify-self-start">
      {THEMES.map(({ value, label }) => (
        <label key={value} className="cursor-pointer">
          <input
            type="radio"
            name="theme"
            className="sr-only"
            checked={theme === value}
            onChange={() => setPref('theme', value)}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function Status({ ok, name, says }: { ok: boolean; name: string; says: string }) {
  return (
    <li className="flex items-center gap-2.5">
      <i className={cx('size-2 rounded-full', ok ? 'bg-ok' : 'bg-bad')} />
      <span className="font-semibold">{name}</span>
      <span className="text-muted">{says}</span>
    </li>
  );
}

function Health() {
  const { data, error, isPending } = useHealth();
  if (isPending) return <p className="label animate-breathe">asking forge…</p>;
  if (error) return <p className="text-bad text-body">{error.message}</p>;
  return (
    <ul className="grid gap-2 text-body">
      <Status ok={data.status === 'ok'} name="forge" says={data.status} />
      {data.dependencies.map((d) => (
        <Status key={d.name} ok={d.status === 'healthy'} name={d.name} says={d.status} />
      ))}
    </ul>
  );
}

/**
 * The GitHub organizations forge works in, read only: they change with forge's own settings.
 * Nothing shows for a forge that names none, which is one from before it had them.
 */
function Organizations() {
  const organizations: Organization[] = useOrganizations().data ?? [];
  if (!organizations.length) return null;
  return (
    <Section
      title="GitHub"
      note="The organizations forge works in. A ticket belongs to one, and its agents work only there."
    >
      <ul aria-label="GitHub organizations" className="panel divide-line divide-y text-body">
        {organizations.map((organization) => (
          <li key={organization.login} className="flex items-center gap-2.5 px-5 py-3">
            <span className="font-semibold [overflow-wrap:anywhere]">{organization.name}</span>
            {organization.default && (
              <span className="label" title="A ticket that names no organization gets this one">
                default
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Component() {
  const me = useMe();

  return (
    <>
      <PageHeader
        title="Your"
        accent="settings."
        lede="Your name, how it looks, your AI plans and clients, and how forge is."
      />
      <div className="mt-2 max-w-[920px] px-6 pb-10">
        {me && (
          <Section title="Profile" note="How everyone sees you on tickets and decisions.">
            <Profile me={me} />
          </Section>
        )}
        <Section title="Appearance" note="Only in this browser.">
          <ThemePicker />
        </Section>
        {me && (
          <Section title="AI plans" note="Runs of the tickets you create use your own Claude plan.">
            <AiPlans />
          </Section>
        )}
        {me && (
          <Section
            title="MCP"
            note="Work with forge from Claude Code, Cursor or another AI client."
          >
            <McpSetup me={me} />
          </Section>
        )}
        <Organizations />
        <Section title="Forge" note="The server behind every page. This UI stores nothing itself.">
          <div className="panel flex items-center gap-x-6 p-5 max-[480px]:flex-col max-[480px]:items-start">
            <Figure draw={cabinet} className="w-[180px] shrink-0" />
            <div className="grid min-w-0 gap-4">
              <Health />
              <p className="text-muted text-caption">
                Reached at <code>{API_BASE}</code> on this address.
              </p>
            </div>
          </div>
        </Section>
      </div>
    </>
  );
}
