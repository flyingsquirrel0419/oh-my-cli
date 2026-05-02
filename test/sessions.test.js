import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createSessionStore } from '../src/sessions.js';

test('session store records and retrieves recent coding runs', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-sessions-'));
  try {
    const store = createSessionStore({ stateDir: dir });
    const session = await store.record({
      provider: 'openai',
      model: 'gpt-4.1',
      skill: 'marathon',
      prompt: 'fix tests',
      text: 'done',
      cwd: '/repo',
      usage: { inputTokens: 10, outputTokens: 5 },
    });

    assert.match(session.id, /^ses_/);
    const sessions = await store.list();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].prompt, 'fix tests');
    assert.equal((await store.get(session.id)).text, 'done');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
