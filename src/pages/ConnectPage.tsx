import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router';
import { isNotFound } from '../api';
import { useAnswerInteraction, useInteraction, useSession } from '../api/queries';
import type { OauthClient, OauthInteraction, TokenAccess } from '../api/types';
import { RadioCards } from '../components/RadioCards';
import { ACCESS_DOES, ACCESS_NAME } from '../lib/tokens';

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <title>{title}</title>
      <div className="panel grid w-full max-w-[460px] gap-4 p-5">
        <h1 className="text-title font-semibold [overflow-wrap:anywhere]">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function Origin({ client: { host, known, redirect_host } }: { client: OauthClient }) {
  // NOTE: a scheme can be spelled like a site, such as claude.ai:
  const goesTo = redirect_host.endsWith(':')
    ? `the program on your computer that opens “${redirect_host}” links`
    : redirect_host;

  if (known)
    return (
      <p className="text-muted text-caption">
        Published by {host}. Your answer goes to {goesTo}.
      </p>
    );

  return (
    <p role="alert" className="text-bad text-body [overflow-wrap:anywhere]">
      Forge does not know this app. It was published by <b>{host}</b>, and your answer goes to{' '}
      <b>{goesTo}</b>. Allow it only if you just started this yourself.
    </p>
  );
}

function Question({ uid, client, access }: OauthInteraction & { uid: string }) {
  const { data: me } = useSession();
  const answer = useAnswerInteraction(uid);
  // NOTE: approving can merge code, so a person has to pick that themselves.
  const [picked, setPicked] = useState<TokenAccess>(access.includes('write') ? 'write' : 'read');
  // NOTE: the browser is on its way to the client, and a second answer would be refused.
  const isSent: boolean = answer.isPending || answer.isSuccess;

  return (
    <Frame title={`Connect ${client.name}?`}>
      <p className="text-body [overflow-wrap:anywhere]">
        It will use forge as you, {me?.email}, until you revoke it in Settings, for 90 days at most.
      </p>
      <Origin client={client} />
      <RadioCards
        legend="What can it do?"
        field={{ name: 'access' }}
        cards={access.map((value) => ({
          value,
          name: ACCESS_NAME[value],
          does: ACCESS_DOES[value],
        }))}
        value={picked}
        onPick={setPicked}
      />
      <p role="status" className="text-bad text-caption empty:hidden">
        {answer.error?.message}
      </p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="btn"
          disabled={isSent}
          onClick={() => answer.mutate({ decision: 'refuse' })}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-pri"
          disabled={isSent}
          onClick={() => answer.mutate({ decision: 'allow', access: picked })}
        >
          Allow
        </button>
      </div>
    </Frame>
  );
}

/** Asks the person whether an AI client may use forge as them. */
export function ConnectPage() {
  const { uid = '' } = useParams();
  const { data, error } = useInteraction(uid);
  if (data) return <Question uid={uid} {...data} />;
  if (!error) return <Frame title="Connect an app">Loading…</Frame>;

  return (
    <Frame title={isNotFound(error) ? 'This sign-in is over' : 'This did not work'}>
      <p className="text-body">
        {!isNotFound(error) && `${error.message} `}Start again in your AI client.
      </p>
    </Frame>
  );
}

/** Where a signed-out person waited: once they are in, their client's question goes to forge again. */
export function ResumePage() {
  const { search } = useLocation();
  useEffect(() => window.location.replace(`/oauth/authorize${search}`), [search]);

  return null;
}
