import { effortOptions, modelOptions, settingText, modelChange } from '../lib/agentSettings';
import type { ModelChange, SettingOption, Setting } from '../lib/agentSettings';
import type { SaveAgentSettings, PipelineAgent, ModelList } from '../api/types';
import { useId, type ReactNode, type ChangeEvent } from 'react';
import { useSaveAgentSettings, useCan } from '../api/queries';
import { effortOf, modelOf } from '../lib/agentSettings';
import type { Effort } from '../api/types';
import { dateTime } from '../lib/format';

const ROW: string = 'grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-2 text-caption';
const ROW_LABEL: string = 'text-muted font-medium';

function SettingSelect<Value extends string>({
  label,
  setting,
  options,
  noteId,
  onChoose,
}: {
  label: string;
  setting: Setting<Value>;
  options: SettingOption<Value>[];
  noteId: string;
  onChoose: (value: Value | null) => void;
}): ReactNode {
  const choose = (e: ChangeEvent<HTMLSelectElement>): void => {
    const chosen: SettingOption<Value> | undefined = options[e.target.selectedIndex];
    if (chosen) onChoose(chosen.value);
  };

  return (
    <label className={ROW}>
      <span className={ROW_LABEL}>{label}</span>
      <select
        className="field w-full"
        aria-describedby={noteId}
        value={setting.own ?? ''}
        onChange={choose}
      >
        {options.map(({ value, label: text }) => (
          <option key={text} value={value ?? ''}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function SettingSelects({
  agent,
  models,
  noteId,
}: {
  agent: PipelineAgent;
  models: ModelList;
  noteId: string;
}): ReactNode {
  const { mutate } = useSaveAgentSettings();
  const chooseModel = (model: string | null): void => {
    const change: ModelChange = modelChange(agent, model, models);
    mutate({ name: agent.name, ...change });
  };

  const chooseEffort = (effort: Effort | null): void => {
    const body: SaveAgentSettings = { effort };
    mutate({ name: agent.name, body });
  };

  return (
    <>
      <SettingSelect
        label="Model"
        setting={modelOf(agent)}
        options={modelOptions(agent, models)}
        noteId={noteId}
        onChoose={chooseModel}
      />
      <SettingSelect
        label="Effort"
        setting={effortOf(agent)}
        options={effortOptions(agent, models)}
        noteId={noteId}
        onChoose={chooseEffort}
      />
    </>
  );
}

function SettingTexts({ agent }: { agent: PipelineAgent }): ReactNode {
  const model: Setting<string> = modelOf(agent);
  const effort: Setting<Effort> = effortOf(agent);

  return (
    <dl className="flex flex-col gap-1.5">
      <div className={ROW}>
        <dt className={ROW_LABEL}>Model</dt>
        <dd className="[overflow-wrap:anywhere]">{settingText(model)}</dd>
      </div>
      <div className={ROW}>
        <dt className={ROW_LABEL}>Effort</dt>
        <dd>{settingText(effort)}</dd>
      </div>
    </dl>
  );
}

/** An agent's model and effort. A choice is saved in forge at once, apart from the page's draft. */
export function AgentSettings({
  agent,
  models,
}: {
  agent: PipelineAgent;
  models: ModelList;
}): ReactNode {
  const canManage: boolean = useCan('models:manage');
  const noteId: string = useId();

  return (
    <div className="flex flex-col gap-1.5">
      {canManage ? (
        <SettingSelects agent={agent} models={models} noteId={noteId} />
      ) : (
        <SettingTexts agent={agent} />
      )}
      <p id={noteId} className="text-soft text-caption text-pretty">
        Live, not part of your draft. A change applies from the next run, for everyone.
      </p>
    </div>
  );
}

/** Says that forge cannot fetch the list of models, why, and what still works. */
export function ModelsBanner({ models }: { models: ModelList }): ReactNode {
  const { available, fetched, error = 'it gave no reason' } = models.metadata;
  if (available) return null;
  const reason: string = error.replace(/\.$/, '');

  return (
    <p
      role="status"
      className="border-human/40 bg-human/8 mx-6 mb-4 rounded-lg border px-3 py-2 text-body [overflow-wrap:anywhere]"
    >
      <strong className="font-semibold">Forge can&apos;t fetch the list of models:</strong> {reason}
      . Saved settings and runs keep working.{' '}
      {fetched
        ? `You can still choose from the list of ${dateTime(fetched)}.`
        : 'Until it can, no other model can be chosen.'}
    </p>
  );
}
