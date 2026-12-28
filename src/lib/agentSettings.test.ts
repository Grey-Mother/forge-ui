import type { ModelList, PipelineAgent, Pipeline, Effort } from '../api/types';
import { effortOptions, modelOptions, withSettings } from './agentSettings';
import { settingText, modelChange, modelOf, agentIn } from './agentSettings';
import type { SettingOption, ModelChange, Setting } from './agentSettings';
import { describe, expect, it } from 'vitest';

describe('agentSettings', () => {
  const agent = (over: Partial<PipelineAgent> = {}): PipelineAgent => ({
    name: 'dod',
    title: 'DoD checker',
    description: '',
    system_prompt: '',
    skills: [],
    model_from: 'default',
    effort_from: 'default',
    ...over,
  });

  const LIST: ModelList = {
    metadata: { source: 'gateway', available: true },
    data: [
      { id: 'opus', efforts: ['low', 'high', 'max'] },
      { id: 'sonnet', efforts: ['low'] },
      { id: 'haiku', efforts: [] },
    ],
  };

  const NO_LIST: ModelList = { metadata: { source: 'gateway', available: false }, data: [] };

  const option = (value: string): SettingOption<string> => ({ value, label: value });

  describe('the options of a model', () => {
    it.each([
      {
        name: 'an inherited one',
        over: { model: 'opus' },
        list: LIST,
        options: [
          { value: null, label: 'Default (opus)' },
          option('opus'),
          option('sonnet'),
          option('haiku'),
        ],
      },
      {
        name: 'none',
        over: {},
        list: LIST,
        options: [
          { value: null, label: 'Default' },
          option('opus'),
          option('sonnet'),
          option('haiku'),
        ],
      },
      {
        name: 'an own one',
        over: { model: 'sonnet', model_from: 'agent' },
        list: LIST,
        options: [
          { value: null, label: 'Default' },
          option('opus'),
          option('sonnet'),
          option('haiku'),
        ],
      },
      {
        name: 'an own one that is not listed',
        over: { model: 'gone', model_from: 'agent' },
        list: LIST,
        options: [
          { value: null, label: 'Default' },
          option('opus'),
          option('sonnet'),
          option('haiku'),
          option('gone'),
        ],
      },
      {
        name: 'an own one without a list',
        over: { model: 'opus', model_from: 'agent' },
        list: NO_LIST,
        options: [{ value: null, label: 'Default' }, option('opus')],
      },
      {
        name: 'an inherited one without a list',
        over: { model: 'opus' },
        list: NO_LIST,
        options: [{ value: null, label: 'Default (opus)' }],
      },
    ] as const)('with $name', ({ over, list, options }) => {
      const chosen: PipelineAgent = agent(over);
      const offered: SettingOption<string>[] = modelOptions(chosen, list);
      expect(offered).toEqual(options);
    });
  });

  describe('the options of an effort', () => {
    it.each([
      {
        name: 'an inherited one',
        over: { model: 'opus', effort: 'high' },
        list: LIST,
        options: [
          { value: null, label: 'Default (high)' },
          option('low'),
          option('high'),
          option('max'),
        ],
      },
      {
        name: 'an own one that the model does not list',
        over: { model: 'sonnet', effort: 'max', effort_from: 'agent' },
        list: LIST,
        options: [{ value: null, label: 'Default' }, option('low'), option('max')],
      },
      {
        name: 'a model without levels',
        over: { model: 'haiku' },
        list: LIST,
        options: [{ value: null, label: 'Default' }],
      },
      { name: 'no model', over: {}, list: LIST, options: [{ value: null, label: 'Default' }] },
      {
        name: 'an own one without a list',
        over: { model: 'opus', effort: 'max', effort_from: 'agent' },
        list: NO_LIST,
        options: [{ value: null, label: 'Default' }, option('max')],
      },
    ] as const)('with $name', ({ over, list, options }) => {
      const chosen: PipelineAgent = agent(over);
      const offered: SettingOption<Effort>[] = effortOptions(chosen, list);
      expect(offered).toEqual(options);
    });
  });

  it.each([
    { over: { model: 'opus' }, text: 'opus (default)' },
    { over: { model: 'opus', model_from: 'agent' }, text: 'opus' },
    { over: {}, text: 'Default' },
  ] as const)('says $text for who cannot change it', ({ over, text }) => {
    const chosen: PipelineAgent = agent(over);
    const setting: Setting<string> = modelOf(chosen);
    expect(settingText(setting)).toBe(text);
  });

  describe('modelChange', () => {
    it.each([
      {
        name: 'keeps an own effort the model supports',
        over: { model: 'opus', effort: 'low', effort_from: 'agent' },
        model: 'sonnet',
        change: { body: { model: 'sonnet' } },
      },
      {
        name: 'drops an own effort the model does not support',
        over: { model: 'opus', effort: 'max', effort_from: 'agent' },
        model: 'sonnet',
        change: { body: { model: 'sonnet', effort: null }, dropped: 'max' },
      },
      {
        name: 'leaves an inherited effort alone',
        over: { model: 'opus', effort: 'max' },
        model: 'sonnet',
        change: { body: { model: 'sonnet' } },
      },
      {
        name: 'clears an effort that may hide behind none',
        over: { model: 'haiku' },
        model: 'opus',
        change: { body: { model: 'opus', effort: null } },
      },
      {
        name: 'leaves an own effort alone on the way back to the default model',
        over: { model: 'opus', model_from: 'agent', effort: 'max', effort_from: 'agent' },
        model: null,
        change: { body: { model: null } },
      },
      {
        name: 'clears a hidden effort on the way back to the default model too',
        over: { model: 'haiku', model_from: 'agent' },
        model: null,
        change: { body: { model: null, effort: null } },
      },
    ] as const)('$name', ({ over, model, change }) => {
      const chosen: PipelineAgent = agent(over);
      const sent: ModelChange = modelChange(chosen, model, LIST);
      expect(sent).toEqual(change);
    });
  });

  describe('withSettings', () => {
    const PIPELINE: Pipeline = {
      config: 'c0ffee',
      stations: [
        {
          key: 'plan',
          max_rounds: 1,
          work: agent({ name: 'planner', model: 'opus' }),
          checks: [agent({ name: 'dod', model: 'opus' }), agent({ name: 'style', model: 'opus' })],
          advisors: [agent({ name: 'cost', model: 'opus' })],
        },
        { key: 'build', max_rounds: 1, work: agent({ name: 'builder', model: 'opus' }) },
      ],
      gates: [],
    };

    const NAMES: string[] = ['planner', 'dod', 'style', 'cost', 'builder'];

    it.each([{ name: 'planner' }, { name: 'dod' }, { name: 'cost' }])(
      'sets the values of $name and takes them back, and touches no other agent',
      ({ name }) => {
        const set: Pipeline = withSettings(PIPELINE, name, { model: 'sonnet', effort: 'low' });
        expect(agentIn(set, name)).toMatchObject({
          model: 'sonnet',
          model_from: 'agent',
          effort: 'low',
          effort_from: 'agent',
        });

        const others: string[] = NAMES.filter((other) => other !== name);
        for (const other of others) expect(agentIn(set, other)).toBe(agentIn(PIPELINE, other));

        const back: Pipeline = withSettings(set, name, { model: null });
        expect(agentIn(back, name)).toMatchObject({
          model: undefined,
          model_from: 'default',
          effort: 'low',
          effort_from: 'agent',
        });
      },
    );

    it('changes nothing for a name the pipeline does not have', () => {
      expect(withSettings(PIPELINE, 'nobody', { model: 'sonnet' })).toEqual(PIPELINE);
      expect(agentIn(PIPELINE, 'nobody')).toBeUndefined();
    });
  });
});
