import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runProjectCommand } from '../src/runner.js';

test('project runner executes package scripts without a shell', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-runner-'));
  try {
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        scripts: {
          check: 'printf "alpha:beta\\n"',
        },
      })
    );

    const result = await runProjectCommand({
      cwd: dir,
      args: ['check', 'alpha', 'beta'],
    });

    assert.equal(result.command, 'npm');
    assert.deepEqual(result.args, ['run', 'check', '--', 'alpha', 'beta']);
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /alpha:beta/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
