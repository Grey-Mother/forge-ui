import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ARTIFACT_PAGE_SIZE } from '../api';
import { useArtifacts, useCan, useCreateArtifact, useDeleteArtifact } from '../api/queries';
import type { Artifact, ArtifactSort } from '../api/types';
import { ARTIFACT_SORTS, ARTIFACT_TYPES } from '../api/types';
import { Avatar, Empty, Icon, PageHeader } from '../components/ui';
import {
  ARTIFACT_LABEL,
  isArtifactType,
  openable,
  toCreateArtifact,
  urlSource,
} from '../lib/artifacts';
import { ago, cx } from '../lib/format';
import { Field, isInvalid, useProblems } from '../components/Field';
import { nudge } from '../lib/nudge';
import { useStaysTrue } from '../lib/staysTrue';
import { toast } from '../lib/toast';

const TYPE_COLOR = {
  plan: 'var(--color-plan)',
  design: 'var(--color-claude)',
  data: 'var(--color-run)',
  link: 'var(--color-soft)',
} as const;
const SORT_LABEL: Record<ArtifactSort, string> = {
  '-created': 'Newest first',
  created: 'Oldest first',
  '-modified': 'Latest change first',
  modified: 'Earliest change first',
};
const SOURCE_COLOR = {
  claude: 'var(--color-claude)',
  figma: '#a259ff',
  github: 'var(--color-ink)',
  s3: 'var(--color-warn)',
  web: 'var(--color-soft)',
} as const;

function Source({ url }: { url: string }) {
  const { kind, label } = urlSource(url);
  return (
    <span className="text-muted inline-flex min-w-0 items-center gap-1.5 font-mono text-micro">
      <i
        className={cx(
          'size-2 shrink-0',
          kind === 'web' ? 'rounded-full' : 'rotate-45 rounded-[2px]',
        )}
        style={{ background: SOURCE_COLOR[kind] }}
      />
      <span className="truncate">{label}</span>
    </span>
  );
}

function NewArtifact({ type }: { type: string }) {
  const create = useCreateArtifact();
  const { problems, setProblems, onInput } = useProblems();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = toCreateArtifact(Object.fromEntries(new FormData(form)) as Record<string, string>);
    if (isInvalid(body)) {
      setProblems(body.problems);
      nudge(form, body.problems);
      return;
    }
    setProblems({});
    create.mutate(body, {
      onSuccess: ({ artifact, existed }) => {
        toast(
          existed
            ? `That link was already saved as "${artifact.name}" (${artifact.type}). Nothing changed.`
            : `"${artifact.name}" saved.`,
        );
        if (!existed) form.reset();
      },
    });
  };
  return (
    <form
      onSubmit={submit}
      onInput={onInput}
      noValidate
      aria-label="New artifact"
      className="grid gap-1.5"
    >
      <div className="flex flex-wrap items-start gap-2">
        {/* Keyed so the type follows the tab you are on. */}
        <select
          key={type}
          name="type"
          aria-label="Type"
          defaultValue={isArtifactType(type) ? type : 'link'}
          className="field h-9 py-0"
        >
          {ARTIFACT_TYPES.map((t) => (
            <option key={t} value={t}>
              {ARTIFACT_LABEL[t]}
            </option>
          ))}
        </select>
        <Field name="name" problems={problems} className="min-w-40 flex-1">
          {(props) => (
            <input
              {...props}
              aria-label="Name"
              placeholder="Name"
              maxLength={300}
              required
              autoComplete="off"
              className="field h-9 w-full py-0"
            />
          )}
        </Field>
        <Field name="url" problems={problems} className="min-w-56 flex-[2]">
          {(props) => (
            <input
              {...props}
              aria-label="Link"
              placeholder="Link: https://, http:// or s3://"
              maxLength={512}
              required
              autoComplete="off"
              spellCheck={false}
              className="field h-9 w-full py-0"
            />
          )}
        </Field>
        <button type="submit" className="btn btn-pri" disabled={create.isPending}>
          <Icon name="plus" />
          Add
        </button>
      </div>
      <p role="alert" className="text-bad text-caption empty:hidden">
        {problems.form ?? problems.type}
      </p>
    </form>
  );
}

function Row({ artifact, canDelete }: { artifact: Artifact; canDelete: boolean }) {
  const remove = useDeleteArtifact();
  const [armed, setArmed] = useState(false);
  return (
    <tr className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
      <td className="td">
        <span
          className="inline-flex items-center gap-1.5 font-mono text-micro whitespace-nowrap"
          style={{ color: TYPE_COLOR[artifact.type] }}
        >
          <i className="size-1.5 rounded-full bg-current" />
          {ARTIFACT_LABEL[artifact.type]}
        </span>
      </td>
      <td className="td w-[38%] max-w-0">
        {openable(artifact.url) ? (
          <a
            href={artifact.url}
            target="_blank"
            rel="noopener noreferrer"
            title={artifact.url}
            className="flex items-center gap-1.5 font-semibold underline-offset-2 hover:underline"
          >
            <span className="truncate">{artifact.name}</span>
            <Icon name="arrow" size={11} className="text-soft" />
          </a>
        ) : (
          <span title={artifact.url} className="block truncate font-semibold">
            {artifact.name}
          </span>
        )}
      </td>
      <td className="td max-w-0 w-[20%]">
        <Source url={artifact.url} />
      </td>
      <td className="td">
        <span className="text-muted flex items-center gap-1.5 text-caption">
          <Avatar name={artifact.user_id} size={20} />
          {artifact.user_id}
        </span>
      </td>
      <td className="td label whitespace-nowrap">
        <time dateTime={artifact.created}>{ago(artifact.created)}</time>
      </td>
      <td className="td text-right">
        {canDelete && (
          <button
            type="button"
            data-armed={armed}
            disabled={remove.isPending}
            aria-label={
              armed ? `Click again to delete ${artifact.name}` : `Delete ${artifact.name}`
            }
            onClick={() =>
              armed
                ? remove.mutate(artifact.id, {
                    onSuccess: () => toast(`"${artifact.name}" deleted.`),
                  })
                : setArmed(true)
            }
            onBlur={() => setArmed(false)}
            className="btn btn-sm btn-danger whitespace-nowrap"
          >
            {armed ? 'Click again' : 'Delete'}
          </button>
        )}
      </td>
    </tr>
  );
}

export function Component() {
  const canAdd: boolean = useCan('artifacts:write');
  const couldAdd: boolean = useStaysTrue(canAdd);
  const canDelete: boolean = useCan('artifacts:delete');
  const [params, setParams] = useSearchParams();
  const typeParam = params.get('type');
  const type = isArtifactType(typeParam) ? typeParam : undefined;
  const sortParam = params.get('sort') as ArtifactSort;
  const sort = ARTIFACT_SORTS.includes(sortParam) ? sortParam : '-created';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState('');
  const { data, error, isPending, isPlaceholderData } = useArtifacts({ type, sort, page });

  // The filters live in the URL, so a view can be linked to. Changing one goes back to page 1.
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const total = data?.metadata.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / ARTIFACT_PAGE_SIZE));
  const needle = q.trim().toLowerCase();
  const rows = (data?.data ?? []).filter(
    (a) => !needle || a.name.toLowerCase().includes(needle) || a.url.toLowerCase().includes(needle),
  );

  return (
    <>
      <PageHeader
        title="What the factory"
        accent="works from."
        lede="References to plans, designs, data sets and other links. Forge keeps the link, never the content."
      />
      <div className="grid gap-3 px-6 pb-8">
        {couldAdd && <NewArtifact type={type ?? ''} />}
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Type" className="flex flex-wrap gap-1.5">
            {(['', ...ARTIFACT_TYPES] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={(type ?? '') === t}
                onClick={() => set('type', t)}
              >
                {t ? `${ARTIFACT_LABEL[t]}${t === 'data' ? '' : 's'}` : 'All'}
              </button>
            ))}
          </div>
          <label className="field ml-auto flex h-9 items-center gap-2 py-0">
            <Icon name="search" className="text-soft" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              type="search"
              placeholder="Search this page"
              aria-label="Search the names and links on this page"
              className="placeholder:text-soft w-40 bg-transparent outline-none"
            />
          </label>
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => set('sort', e.target.value === '-created' ? '' : e.target.value)}
            className="field h-9 py-0"
          >
            {ARTIFACT_SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <section
          aria-label="Artifacts"
          aria-busy={isPlaceholderData}
          className={cx(
            'panel overflow-x-auto transition-opacity',
            isPlaceholderData && 'opacity-60',
          )}
        >
          {error ? (
            <p className="text-bad p-4 text-body">{error.message}</p>
          ) : isPending ? (
            <p className="label animate-breathe p-4">loading…</p>
          ) : rows.length ? (
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr>
                  <th className="th rounded-tl-xl">Type</th>
                  <th className="th">Name</th>
                  <th className="th">From</th>
                  <th className="th">Added by</th>
                  <th className="th">Created</th>
                  <th className="th rounded-tr-xl" />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <Row key={a.id} artifact={a} canDelete={canDelete} />
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>
                {needle
                  ? 'Nothing on this page matches the search'
                  : type
                    ? `No ${ARTIFACT_LABEL[type].toLowerCase()} artifacts yet`
                    : 'No artifacts yet'}
              </Empty>
            </div>
          )}
        </section>
        <nav aria-label="Pages" className="label flex items-center gap-2">
          <span className="mr-auto tabular-nums">
            {total} {total === 1 ? 'artifact' : 'artifacts'}
            {pages > 1 && ` · page ${page} of ${pages}`}
          </span>
          {pages > 1 && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page <= 1}
                onClick={() => set('page', page > 2 ? String(page - 1) : '')}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page >= pages}
                onClick={() => set('page', String(page + 1))}
              >
                Next
              </button>
            </>
          )}
        </nav>
      </div>
    </>
  );
}
