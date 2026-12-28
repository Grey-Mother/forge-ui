import type { SaveAgentSettings, PipelineAgent, ValueSource } from '../api/types';
import type { ModelList, Pipeline, Effort } from '../api/types';

// The model and effort of an agent: live settings in forge, no part of the Agents page's draft.

/** A model or an effort as an agent has it. Forge names the default's value only while it is used. */
export interface Setting<Value extends string> {
  own: Value | null;
  inherited?: Value;
}

/** One choice of a select; `null` goes back to the default. */
export interface SettingOption<Value extends string> {
  value: Value | null;
  label: string;
}

/** What to send for a chosen model, and the agent's own effort when the model takes it away. */
export interface ModelChange {
  body: SaveAgentSettings;
  dropped?: Effort;
}

const isOwn = (source?: ValueSource): boolean => source === 'agent';
const isNamed = (agent: PipelineAgent, name: string): boolean => agent.name === name;
const sourceOf = (value: string | null): ValueSource => (value === null ? 'default' : 'agent');

function settingOf<Value extends string>(value?: Value, source?: ValueSource): Setting<Value> {
  const setting: Setting<Value> = isOwn(source)
    ? { own: value ?? null }
    : { own: null, inherited: value };

  return setting;
}

export function modelOf({ model, model_from }: PipelineAgent): Setting<string> {
  const setting: Setting<string> = settingOf(model, model_from);

  return setting;
}

export function effortOf({ effort, effort_from }: PipelineAgent): Setting<Effort> {
  const setting: Setting<Effort> = settingOf(effort, effort_from);

  return setting;
}

/** The setting in words, for who cannot change it. */
export function settingText({ own, inherited }: Setting<string>): string {
  const fallback: string = inherited ? `${inherited} (default)` : 'Default';
  const text: string = own ?? fallback;

  return text;
}

/** The default, then the listed values, and the agent's own when it is not among them. */
function optionsOf<Value extends string>(
  { own, inherited }: Setting<Value>,
  listed: Value[],
): SettingOption<Value>[] {
  const isUnlisted: boolean = !!own && !listed.includes(own);
  const values: Value[] = own && isUnlisted ? [...listed, own] : listed;
  const options: SettingOption<Value>[] = [
    { value: null, label: inherited ? `Default (${inherited})` : 'Default' },
    ...values.map((value) => ({ value, label: value })),
  ];

  return options;
}

function effortsOf({ data }: ModelList, model?: string | null): Effort[] {
  const efforts: Effort[] = data.find(({ id }) => id === model)?.efforts ?? [];

  return efforts;
}

export function modelOptions(agent: PipelineAgent, list: ModelList): SettingOption<string>[] {
  const setting: Setting<string> = modelOf(agent);
  const ids: string[] = list.data.map(({ id }) => id);
  const options: SettingOption<string>[] = optionsOf(setting, ids);

  return options;
}

export function effortOptions(agent: PipelineAgent, list: ModelList): SettingOption<Effort>[] {
  const setting: Setting<Effort> = effortOf(agent);
  const efforts: Effort[] = effortsOf(list, agent.model);
  const options: SettingOption<Effort>[] = optionsOf(setting, efforts);

  return options;
}

/** Forge refuses a model that does not support the agent's saved effort, so that one goes along. */
export function modelChange(
  agent: PipelineAgent,
  model: string | null,
  list: ModelList,
): ModelChange {
  const { own } = effortOf(agent);
  const efforts: Effort[] = effortsOf(list, model);
  const dropped: Effort | undefined = model && own && !efforts.includes(own) ? own : undefined;
  // NOTE: forge leaves out a saved effort its model does not support, so one may hide behind none.
  const clearsEffort: boolean = !!dropped || !agent.effort;
  const change: ModelChange = {
    body: { model, ...(clearsEffort && { effort: null }) },
    ...(dropped && { dropped }),
  };

  return change;
}

const agentsOf = (pipeline: Pipeline): PipelineAgent[] =>
  pipeline.stations.flatMap(({ work, checks = [], advisors = [] }) => [
    work,
    ...checks,
    ...advisors,
  ]);

/** The agent as forge has it now; nothing for one that exists only in the draft. */
export function agentIn(pipeline: Pipeline, name: string): PipelineAgent | undefined {
  const agents: PipelineAgent[] = agentsOf(pipeline);
  const agent: PipelineAgent | undefined = agents.find((a) => isNamed(a, name));

  return agent;
}

function withChoice(agent: PipelineAgent, { model, effort }: SaveAgentSettings): PipelineAgent {
  const changed: PipelineAgent = {
    ...agent,
    ...(model !== undefined && { model: model ?? undefined, model_from: sourceOf(model) }),
    ...(effort !== undefined && { effort: effort ?? undefined, effort_from: sourceOf(effort) }),
  };

  return changed;
}

/** The pipeline with a choice for the agent `name`, as it shows until forge is read again. */
export function withSettings(pipeline: Pipeline, name: string, body: SaveAgentSettings): Pipeline {
  const edit = (agent: PipelineAgent): PipelineAgent =>
    isNamed(agent, name) ? withChoice(agent, body) : agent;
  const changed: Pipeline = {
    ...pipeline,
    stations: pipeline.stations.map((station) => ({
      ...station,
      work: edit(station.work),
      ...(station.checks && { checks: station.checks.map(edit) }),
      ...(station.advisors && { advisors: station.advisors.map(edit) }),
    })),
  };

  return changed;
}
