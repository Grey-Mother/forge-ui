import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { askClaude } from './ask-claude.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ask-claude-'));
const claude = (script) => {
  writeFileSync(join(dir, 'claude'), `#!/bin/sh\n${script}\n`);
  chmodSync(join(dir, 'claude'), 0o755);
};
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it('keeps one conversation, with no shell, and starts a new one after a failure', async () => {
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH}`);
  const ask = () =>
    askClaude({ comment: 'Bigger' }, { cwd: dir, signal: new AbortController().signal });

  claude('cat >/dev/null; echo "$@"');
  const first = await ask();
  expect(first).toContain('--restricted');
  expect(first).toContain('--tools Read,Edit,Write,Glob,Grep');
  const id = first.split('--session-id ')[1];
  expect(await ask()).toContain(`--resume ${id}`);

  claude('cat >/dev/null; echo "Not logged in"; exit 1');
  await expect(ask()).rejects.toThrow('Not logged in');
  claude('cat >/dev/null; echo "$@"');
  expect(await ask()).toContain('--session-id');
});
