import { useOrganizations, useSaveMcpServer, type McpServerSave } from '../api/queries';
import type { McpAuthType, McpServer, McpServerFields, McpStation } from '../api/types';
import { useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import { useProblems, Field, type FieldProps, type Problems } from './Field';
import { RadioCards, type RadioCard } from './RadioCards';
import { isPrivateHost } from '../lib/privateHost';
import { NETWORK_NOTE } from '../lib/constants';
import { MCP_STATIONS } from '../api/types';
import { nudge } from '../lib/nudge';
import { toast } from '../lib/toast';
import { cx } from '../lib/format';
import { Dialog } from './Dialog';

const KEEPS: string = 'Left empty, the saved token stays';

type Audience = 'all' | 'some';

const AUTH_CARDS: RadioCard<McpAuthType>[] = [
  { value: 'bearer', name: 'Bearer token', does: 'Sent as Authorization: Bearer <token>.' },
  { value: 'header', name: 'Token in a header', does: 'Sent alone in a header you name.' },
];

const AUDIENCE_CARDS: RadioCard<Audience>[] = [
  { value: 'all', name: 'All organizations', does: 'Runs of every ticket get it.' },
  { value: 'some', name: 'Only selected', does: 'Runs of the tickets of the ones you pick.' },
];

export const STATION_NAMES: Record<McpStation, string> = {
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
};

const isHeader = (type: McpAuthType): boolean => type === 'header';
const isBlank = (value?: string): boolean => value === '';
const hasAny = (problems: Problems): boolean => Object.keys(problems).length > 0;
const isEmpty = (list?: string[]): boolean => list?.length === 0;
const isOff = (flag?: boolean): boolean => flag === false;
const isAll = (audience: Audience): boolean => audience === 'all';
const focus = (input: HTMLInputElement | null): void => input?.focus();

const textOf = (data: FormData, name: string): string => String(data.get(name) ?? '').trim();
const isStation = (value: string): value is McpStation =>
  MCP_STATIONS.some((station) => station === value);

type Option = Record<'value' | 'label', string>;

interface Choices {
  authType: McpAuthType;
  audience: Audience;
}

function toFields(data: FormData, { authType, audience }: Choices): McpServerFields {
  const name: string = textOf(data, 'name');
  const url: string = textOf(data, 'url');
  const header: string = textOf(data, 'auth_header');
  const organizations: string[] = data.getAll('organizations').map(String);
  const stations: McpStation[] = data.getAll('stations').map(String).filter(isStation);
  const fields: McpServerFields = {
    name,
    url,
    auth_type: authType,
    ...(isHeader(authType) && { auth_header: header }),
    all_organizations: isAll(audience),
    ...(!isAll(audience) && { organizations }),
    stations,
  };

  return fields;
}

// NOTE: only what is missing; what the values may be is forge's to say.
function missingIn(fields: McpServerFields, token: string, isNew: boolean): Problems {
  const needs: [string, boolean, string][] = [
    ['name', !fields.name, 'Give the server a name.'],
    ['url', !fields.url, 'Give the server’s address.'],
    ['auth_header', isBlank(fields.auth_header), 'Name the header.'],
    ['token', isNew && !token, 'Paste the token.'],
    ['organizations', isEmpty(fields.organizations), 'Pick at least one organization.'],
    ['stations', isEmpty(fields.stations), 'Pick at least one station.'],
  ];

  const missing: typeof needs = needs.filter(([, isMissing]) => isMissing);
  const entries: string[][] = missing.map(([name, , says]) => [name, says]);
  const problems: Problems = Object.fromEntries(entries);

  return problems;
}

function toSave(fields: McpServerFields, token: string, id?: string): McpServerSave {
  const sent: McpServerSave = id
    ? { id, body: { ...fields, ...(token && { token }) } }
    : { body: { ...fields, token } };

  return sent;
}

interface Saving extends Pick<ReturnType<typeof useProblems>, 'problems' | 'onInput'> {
  isSaving: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}

interface Read {
  fields: McpServerFields;
  token: string;
  missing: Problems;
}

function read(form: HTMLFormElement, choices: Choices, isNew: boolean): Read {
  const data: FormData = new FormData(form);
  const fields: McpServerFields = toFields(data, choices);
  const token: string = textOf(data, 'token');
  const missing: Problems = missingIn(fields, token, isNew);
  const result: Read = { fields, token, missing };

  return result;
}

function useSaving(choices: Choices, onClose: () => void, server?: McpServer): Saving {
  const save: ReturnType<typeof useSaveMcpServer> = useSaveMcpServer();
  const { problems, setProblems, onInput }: ReturnType<typeof useProblems> = useProblems();
  const callbacks: Parameters<typeof save.mutate>[1] = {
    onSuccess: ({ name }) => {
      toast(`${name} saved. It applies from the next run.`);
      onClose();
    },
    onError: (error) => setProblems({ form: error.message }),
    // NOTE: the mutation's variables can have the token.
    onSettled: () => save.reset(),
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (save.isPending) return;
    const isNew: boolean = !server;
    const { fields, token, missing }: Read = read(e.currentTarget, choices, isNew);
    setProblems(missing);
    if (hasAny(missing)) {
      nudge(e.currentTarget, missing);
      return;
    }

    const sent: McpServerSave = toSave(fields, token, server?.id);
    save.mutate(sent, callbacks);
  };

  return { problems, onInput, onSubmit, isSaving: save.isPending };
}

function TextField({
  name,
  label,
  problems,
  ...input
}: {
  name: string;
  label: string;
  problems: Problems;
  defaultValue?: string;
  placeholder?: string;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  'data-autofocus'?: boolean;
}): ReactNode {
  return (
    <Field name={name} label={label} problems={problems}>
      {(props) => (
        <input
          {...props}
          {...input}
          autoComplete="off"
          spellCheck={false}
          className="field h-9 w-full py-0"
        />
      )}
    </Field>
  );
}

function Address({ server, problems }: { server?: McpServer; problems: Problems }): ReactNode {
  const { url: saved = '' }: Partial<McpServer> = { ...server };
  const [url, setUrl]: [string, (url: string) => void] = useState<string>(saved);
  const isPrivate: boolean = isPrivateHost(url);

  return (
    <div className="grid gap-1.5">
      <TextField
        name="url"
        label="URL"
        problems={problems}
        defaultValue={server?.url}
        placeholder="https://mcp.example.com/mcp"
        // NOTE: not on each key: a half-typed public address has no dot yet, so it looks private.
        onBlur={(e) => setUrl(e.target.value)}
      />
      <p className="text-muted text-caption">Do not put a token in the URL.</p>
      <p
        role={isPrivate ? 'alert' : undefined}
        className={cx('text-caption', isPrivate ? 'text-bad font-semibold' : 'text-muted')}
      >
        {isPrivate && 'This address looks private. '}
        {NETWORK_NOTE}
      </p>
    </div>
  );
}

// NOTE: not a controlled input, so the token is in no state and goes with the field.
function TokenInput({
  problems,
  focused,
  hint,
}: {
  problems: Problems;
  focused: boolean;
  hint?: string;
}): ReactNode {
  return (
    <div data-secret>
      <Field name="token" label="Token" problems={problems}>
        {(props) => (
          <input
            {...props}
            ref={focused ? focus : undefined}
            type="password"
            placeholder={hint}
            // NOTE: asks password managers to leave the field alone: no saved password, no offer to save.
            autoComplete="one-time-code"
            data-1p-ignore
            data-lpignore="true"
            className="field h-9 w-full py-0"
          />
        )}
      </Field>
    </div>
  );
}

function Token({ server, problems }: { server?: McpServer; problems: Problems }): ReactNode {
  const [asked, setAsked]: [boolean, (asked: boolean) => void] = useState<boolean>(false);
  const isUnreadable: boolean = isOff(server?.token_readable);
  if (!server) return <TokenInput problems={problems} focused={false} />;
  if (asked) return <TokenInput problems={problems} focused hint={KEEPS} />;
  if (isUnreadable)
    return (
      <div className="grid gap-1.5">
        <p className="text-bad text-caption">Token unreadable, replace it.</p>
        <TokenInput problems={problems} focused={false} />
      </div>
    );

  return (
    <div className="flex items-center gap-3">
      <p className="text-body">A token is set</p>
      <button type="button" className="btn btn-sm" onClick={() => setAsked(true)}>
        Replace token
      </button>
    </div>
  );
}

function Checks({
  legend,
  field,
  options,
  checked,
}: {
  legend: string;
  field: FieldProps;
  options: Option[];
  checked: string[];
}): ReactNode {
  return (
    <fieldset aria-describedby={field['aria-describedby']}>
      <legend className="text-muted mb-1.5 text-caption">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map(({ value, label }) => (
          <label key={value} className="text-body flex items-center gap-2">
            <input
              {...field}
              type="checkbox"
              value={value}
              defaultChecked={checked.includes(value)}
              className="accent-ink"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Organizations({ saved, problems }: { saved: string[]; problems: Problems }): ReactNode {
  const { data = [], error }: ReturnType<typeof useOrganizations> = useOrganizations();
  const known: string[] = data.map(({ login }) => login);
  // NOTE: a saved one forge no longer lists stays, or saving would drop it unseen.
  const logins: string[] = [...new Set([...known, ...saved])];
  const options: Option[] = logins.map((login) => ({ value: login, label: login }));

  return (
    <Field name="organizations" problems={problems}>
      {(field) => (
        <>
          <Checks legend="Organizations" field={field} options={options} checked={saved} />
          {error && (
            <p role="alert" className="text-bad text-caption mt-1">
              The organizations could not be loaded. {error.message}
            </p>
          )}
        </>
      )}
    </Field>
  );
}

function Stations({ checked, problems }: { checked: McpStation[]; problems: Problems }): ReactNode {
  const options: Option[] = MCP_STATIONS.map((value) => ({ value, label: STATION_NAMES[value] }));

  return (
    <Field name="stations" problems={problems}>
      {(field) => <Checks legend="Stations" field={field} options={options} checked={checked} />}
    </Field>
  );
}

interface ChoiceState extends Choices {
  setAuthType: (type: McpAuthType) => void;
  setAudience: (audience: Audience) => void;
}

function useChoices(server?: McpServer): ChoiceState {
  const { auth_type = 'bearer', all_organizations = true }: Partial<McpServer> = { ...server };
  const saved: Audience = all_organizations ? 'all' : 'some';
  const [authType, setAuthType]: [McpAuthType, (type: McpAuthType) => void] = useState(auth_type);
  const [audience, setAudience]: [Audience, (audience: Audience) => void] = useState(saved);

  return { authType, setAuthType, audience, setAudience };
}

interface Part {
  server?: McpServer;
  problems: Problems;
  choices: ChoiceState;
}

function SignIn({ server, problems, choices }: Part): ReactNode {
  const { authType, setAuthType }: ChoiceState = choices;

  return (
    <>
      <RadioCards
        legend="Sign-in"
        field={{ name: 'auth_type' }}
        cards={AUTH_CARDS}
        value={authType}
        onPick={setAuthType}
      />
      {isHeader(authType) && (
        <TextField
          name="auth_header"
          label="Header name"
          problems={problems}
          defaultValue={server?.auth_header}
          placeholder="X-API-Key"
        />
      )}
      <Token server={server} problems={problems} />
    </>
  );
}

function Reach({ server, problems, choices }: Part): ReactNode {
  const { audience, setAudience }: ChoiceState = choices;
  const { organizations = [], stations = [...MCP_STATIONS] }: Partial<McpServer> = { ...server };

  return (
    <>
      <RadioCards
        legend="Who gets it"
        field={{ name: 'audience' }}
        cards={AUDIENCE_CARDS}
        value={audience}
        onPick={setAudience}
      />
      {!isAll(audience) && <Organizations saved={organizations} problems={problems} />}
      <Stations checked={stations} problems={problems} />
    </>
  );
}

function Fields(part: Part): ReactNode {
  const { server, problems }: Part = part;

  return (
    <div className="grid gap-3.5 overflow-y-auto p-4">
      <TextField
        name="name"
        label="Name (lower-case letters, digits, _ and -)"
        problems={problems}
        defaultValue={server?.name}
        data-autofocus
      />
      <Address server={server} problems={problems} />
      <SignIn {...part} />
      <Reach {...part} />
    </div>
  );
}

function Footer({
  problem,
  isSaving,
  onClose,
}: {
  problem?: string;
  isSaving: boolean;
  onClose: () => void;
}): ReactNode {
  return (
    <div className="border-line flex items-center gap-2 border-t px-4 py-3">
      <p role="alert" className="text-bad text-body mr-auto [overflow-wrap:anywhere]">
        {problem}
      </p>
      <button type="button" className="btn" onClick={onClose} disabled={isSaving}>
        Cancel
      </button>
      <button type="submit" className="btn btn-pri" aria-disabled={isSaving}>
        {isSaving ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}

// NOTE: what is typed goes when it closes.
export function McpServerDialog({
  server,
  onClose,
}: {
  server?: McpServer;
  onClose: () => void;
}): ReactNode {
  const choices: ChoiceState = useChoices(server);
  const { problems, onInput, onSubmit, isSaving }: Saving = useSaving(choices, onClose, server);
  const title: string = server ? `Edit ${server.name}` : 'Add an MCP server';

  return (
    <Dialog title={title} onClose={onClose} busy={isSaving}>
      <form onSubmit={onSubmit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <Fields server={server} problems={problems} choices={choices} />
        <Footer problem={problems.form} isSaving={isSaving} onClose={onClose} />
      </form>
    </Dialog>
  );
}
