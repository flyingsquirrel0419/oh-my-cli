import assert from 'node:assert/strict';
import test from 'node:test';

import { renderTuiFrame } from '../src/tui.js';

test('home TUI frame presents a polished command dashboard', () => {
  const frame = renderTuiFrame({
    columns: 72,
    color: false,
    customProviders: [],
    state: {
      selected: 1,
      screen: 'home',
      message: '',
      usage: {
        totalRequests: 7,
        totalTokens: 1234,
        costUsd: 0.123456,
        providers: {},
      },
      sessions: [],
      auth: [{ provider: 'openai', authenticated: true }],
    },
  });

  assert.match(frame, /oh-my-cli/);
  assert.match(frame, /coding workspace/);
  assert.match(frame, /Requests\s+7/);
  assert.match(frame, /Tokens\s+1234/);
  assert.match(frame, /Cost\s+\$0\.123456/);
  assert.match(frame, /Providers/);
  assert.match(frame, /Plan/);
  assert.match(frame, /Keys/);
  assert.match(frame, /> Usage/);
  assert.doesNotMatch(frame, /\x1b\[/);
  for (const line of frame.split('\n').filter(Boolean)) {
    assert.ok(line.length <= 72, `line exceeds requested width: ${line}`);
  }
});
