import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runCli } from '../src/cli.js';

test('providers command can render machine-readable provider metadata', async () => {
  const writes = [];
  const code = await runCli(['providers', '--json'], {
    stdout: { write: (value) => writes.push(value) },
    stderr: { write: () => {} },
    env: {},
  });

  assert.equal(code, 0);
  const payload = JSON.parse(writes.join(''));
  assert.ok(payload.providers.some((provider) => provider.id === 'openai'));
  assert.ok(payload.providers.some((provider) => provider.id === 'ollama'));
});

test('usage command reads the configured state directory', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-cli-'));
  try {
    const writes = [];
    const code = await runCli(['usage', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env: { OH_MY_CLI_STATE_DIR: dir },
    });

    assert.equal(code, 0);
    const payload = JSON.parse(writes.join(''));
    assert.equal(payload.totalRequests, 0);
    assert.equal(payload.totalTokens, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('usage prices command lists model cost estimate rates', async () => {
  const writes = [];
  const code = await runCli(['usage', 'prices', '--json'], {
    stdout: { write: (value) => writes.push(value) },
    stderr: { write: () => {} },
    env: {},
  });

  assert.equal(code, 0);
  const payload = JSON.parse(writes.join(''));
  assert.ok(payload.prices.some((price) => price.provider === 'openai' && price.model === 'gpt-4.1'));
  assert.equal(payload.unit, 'USD per 1M tokens');
});

test('usage report and export commands read recorded model usage', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-usage-report-'));
  try {
    const env = {
      OH_MY_CLI_CONFIG_DIR: path.join(dir, 'config'),
      OH_MY_CLI_STATE_DIR: path.join(dir, 'state'),
      OPENAI_API_KEY: 'sk-test',
    };
    const askCode = await runCli(['ask', 'count tokens'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
      fetch: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'token result' } }],
          usage: { prompt_tokens: 9, completion_tokens: 4 },
        }),
      }),
    });
    assert.equal(askCode, 0);

    const reportWrites = [];
    const reportCode = await runCli(['usage', 'report', '--json'], {
      stdout: { write: (value) => reportWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(reportCode, 0);
    const report = JSON.parse(reportWrites.join(''));
    assert.equal(report.summary.totalTokens, 13);
    assert.equal(report.summary.costUsd, 0.00005);
    assert.equal(report.models['openai/gpt-4.1'].requests, 1);

    const csvWrites = [];
    const csvCode = await runCli(['usage', 'export', '--format', 'csv'], {
      stdout: { write: (value) => csvWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(csvCode, 0);
    assert.match(csvWrites.join(''), /^ts,provider,model,inputTokens,outputTokens,totalTokens,costUsd\n/);
    assert.match(csvWrites.join(''), /openai,gpt-4.1,9,4,13,0\.00005/);

    const budgetWrites = [];
    const budgetCode = await runCli(['usage', 'budget', '--cost', '1', '--tokens', '20', '--json'], {
      stdout: { write: (value) => budgetWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(budgetCode, 0);
    const budget = JSON.parse(budgetWrites.join(''));
    assert.equal(budget.ok, true);
    assert.equal(budget.cost.limit, 1);
    assert.equal(budget.tokens.used, 13);
    assert.equal(budget.tokens.remaining, 7);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('auth login stores provider status without exposing the raw token', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-auth-'));
  try {
    const loginWrites = [];
    const loginCode = await runCli(['auth', 'login', 'openai', '--method', 'api-key', '--token', 'sk-test', '--json'], {
      stdout: { write: (value) => loginWrites.push(value) },
      stderr: { write: () => {} },
      env: { OH_MY_CLI_CONFIG_DIR: dir },
    });

    assert.equal(loginCode, 0);
    assert.doesNotMatch(loginWrites.join(''), /sk-test/);
    assert.equal(JSON.parse(loginWrites.join('')).authenticated, true);

    const statusWrites = [];
    const statusCode = await runCli(['auth', 'status', 'openai', '--json'], {
      stdout: { write: (value) => statusWrites.push(value) },
      stderr: { write: () => {} },
      env: { OH_MY_CLI_CONFIG_DIR: dir },
    });

    assert.equal(statusCode, 0);
    assert.equal(JSON.parse(statusWrites.join('')).type, 'api-key');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('built-in providers reject unsupported device-code login instead of simulating oauth', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-device-auth-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const errors = [];
    const loginCode = await runCli(['auth', 'login', 'openai', '--method', 'device-code', '--json'], {
      stdout: { write: () => {} },
      stderr: { write: (value) => errors.push(value) },
      env,
    });

    assert.equal(loginCode, 1);
    assert.match(errors.join(''), /OpenAI does not support auth method: device-code/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('custom provider device-code login can request and exchange oauth device credentials', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-oauth-device-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const addCode = await runCli(
      [
        'providers',
        'add',
        'oauthai',
        '--base-url',
        'https://oauthai.example/v1',
        '--model',
        'code-pro',
        '--device-authorization-url',
        'https://oauthai.example/oauth/device/code',
        '--token-url',
        'https://oauthai.example/oauth/token',
        '--client-id',
        'public-client',
        '--scope',
        'models:read chat:write',
      ],
      {
        stdout: { write: () => {} },
        stderr: { write: () => {} },
        env,
      }
    );
    assert.equal(addCode, 0);

    const calls = [];
    const fetch = async (url, init) => {
      calls.push({ url, init });
      if (url === 'https://oauthai.example/oauth/device/code') {
        return {
          ok: true,
          json: async () => ({
            device_code: 'device-secret',
            user_code: 'ABCD-EFGH',
            verification_uri: 'https://oauthai.example/activate',
            verification_uri_complete: 'https://oauthai.example/activate?user_code=ABCD-EFGH',
            expires_in: 900,
            interval: 5,
          }),
        };
      }
      if (url === 'https://oauthai.example/oauth/token') {
        return {
          ok: true,
          json: async () => ({
            access_token: 'oauth-access-token',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    };

    const loginWrites = [];
    const loginCode = await runCli(['auth', 'login', 'oauthai', '--method', 'device-code', '--json'], {
      stdout: { write: (value) => loginWrites.push(value) },
      stderr: { write: () => {} },
      env,
      fetch,
    });
    assert.equal(loginCode, 0);
    const login = JSON.parse(loginWrites.join(''));
    assert.equal(login.status, 'pending');
    assert.equal(login.userCode, 'ABCD-EFGH');
    assert.equal(login.verificationUrl, 'https://oauthai.example/activate');
    assert.equal(login.verificationUrlComplete, 'https://oauthai.example/activate?user_code=ABCD-EFGH');
    assert.doesNotMatch(loginWrites.join(''), /device-secret/);

    const completeWrites = [];
    const completeCode = await runCli(['auth', 'complete', 'oauthai', '--json'], {
      stdout: { write: (value) => completeWrites.push(value) },
      stderr: { write: () => {} },
      env,
      fetch,
    });
    assert.equal(completeCode, 0);
    assert.equal(JSON.parse(completeWrites.join('')).authenticated, true);
    assert.doesNotMatch(completeWrites.join(''), /oauth-access-token/);

    assert.equal(calls.length, 2);
    assert.match(String(calls[0].init.body), /client_id=public-client/);
    assert.match(String(calls[0].init.body), /scope=models%3Aread\+chat%3Awrite/);
    assert.match(String(calls[1].init.body), /device_code=device-secret/);
    assert.match(String(calls[1].init.body), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('auth poll completes oauth device-code login after provider authorization', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-oauth-poll-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const addCode = await runCli(
      [
        'providers',
        'add',
        'oauthai',
        '--base-url',
        'https://oauthai.example/v1',
        '--model',
        'code-pro',
        '--device-authorization-url',
        'https://oauthai.example/oauth/device/code',
        '--token-url',
        'https://oauthai.example/oauth/token',
        '--client-id',
        'public-client',
      ],
      {
        stdout: { write: () => {} },
        stderr: { write: () => {} },
        env,
      }
    );
    assert.equal(addCode, 0);

    let tokenAttempts = 0;
    const fetch = async (url) => {
      if (url === 'https://oauthai.example/oauth/device/code') {
        return {
          ok: true,
          json: async () => ({
            device_code: 'device-secret',
            user_code: 'POLL-CODE',
            verification_uri: 'https://oauthai.example/activate',
            interval: 0,
          }),
        };
      }
      tokenAttempts += 1;
      if (tokenAttempts === 1) {
        return {
          ok: false,
          json: async () => ({ error: 'authorization_pending' }),
        };
      }
      return {
        ok: true,
        json: async () => ({ access_token: 'polled-access-token' }),
      };
    };

    const loginCode = await runCli(['auth', 'login', 'oauthai', '--method', 'device-code'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
      fetch,
    });
    assert.equal(loginCode, 0);

    const pollWrites = [];
    const pollCode = await runCli(['auth', 'poll', 'oauthai', '--interval', '0', '--timeout', '1000', '--json'], {
      stdout: { write: (value) => pollWrites.push(value) },
      stderr: { write: () => {} },
      env,
      fetch,
    });

    assert.equal(pollCode, 0);
    assert.equal(JSON.parse(pollWrites.join('')).authenticated, true);
    assert.equal(tokenAttempts, 2);
    assert.doesNotMatch(pollWrites.join(''), /polled-access-token/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ask dry-run builds a provider request without network access', async () => {
  const writes = [];
  const code = await runCli(['ask', 'explain this repo', '--provider', 'openai', '--model', 'gpt-4.1-mini', '--dry-run', '--json'], {
    stdout: { write: (value) => writes.push(value) },
    stderr: { write: () => {} },
    env: {},
  });

  assert.equal(code, 0);
  const payload = JSON.parse(writes.join(''));
  assert.equal(payload.dryRun, true);
  assert.equal(payload.provider, 'openai');
  assert.equal(payload.request.body.model, 'gpt-4.1-mini');
  assert.equal(payload.request.body.messages[0].content, 'explain this repo');
});

test('skills command lists built-in coding skill presets', async () => {
  const writes = [];
  const code = await runCli(['skills', '--json'], {
    stdout: { write: (value) => writes.push(value) },
    stderr: { write: () => {} },
    env: {},
  });

  assert.equal(code, 0);
  const payload = JSON.parse(writes.join(''));
  assert.ok(payload.skills.some((skill) => skill.id === 'squirrel'));
  assert.ok(payload.skills.some((skill) => skill.id === 'marathon'));
});

test('ask dry-run can apply a built-in skill preset', async () => {
  const writes = [];
  const code = await runCli(['ask', 'fix tests', '--skill', 'squirrel', '--dry-run', '--json'], {
    stdout: { write: (value) => writes.push(value) },
    stderr: { write: () => {} },
    env: {},
  });

  assert.equal(code, 0);
  const payload = JSON.parse(writes.join(''));
  assert.match(payload.request.body.messages[0].content, /Squirrel mode/);
  assert.match(payload.request.body.messages[0].content, /fix tests/);
});

test('context command renders workspace summary as json', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-context-cli-'));
  try {
    await mkdir(path.join(dir, 'src'));
    await writeFile(path.join(dir, 'src', 'main.js'), 'export const value = 1;\n');

    const writes = [];
    const code = await runCli(['context', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env: {},
      cwd: dir,
    });

    assert.equal(code, 0);
    const payload = JSON.parse(writes.join(''));
    assert.equal(payload.fileCount, 1);
    assert.equal(payload.languages.JavaScript.files, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('config command stores defaults used by ask', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-config-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const setCode = await runCli(
      ['config', 'set', 'provider', 'google', 'model', 'gemini-2.5-flash', 'skill', 'marathon'],
      {
        stdout: { write: () => {} },
        stderr: { write: () => {} },
        env,
      }
    );
    assert.equal(setCode, 0);

    const configWrites = [];
    const getCode = await runCli(['config', 'get', '--json'], {
      stdout: { write: (value) => configWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(getCode, 0);
    assert.equal(JSON.parse(configWrites.join('')).defaults.provider, 'google');

    const askWrites = [];
    const askCode = await runCli(['ask', 'ship it', '--dry-run', '--json'], {
      stdout: { write: (value) => askWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(askCode, 0);
    const payload = JSON.parse(askWrites.join(''));
    assert.equal(payload.provider, 'google');
    assert.equal(payload.model, 'gemini-2.5-flash');
    assert.match(payload.request.body.contents[0].parts[0].text, /Marathon mode/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('config profiles save and switch provider model skill defaults', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-config-profile-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const saveCode = await runCli(
      ['config', 'profile', 'save', 'gemini-fast', 'provider', 'google', 'model', 'gemini-2.5-flash', 'skill', 'marathon'],
      {
        stdout: { write: () => {} },
        stderr: { write: () => {} },
        env,
      }
    );
    assert.equal(saveCode, 0);

    const listWrites = [];
    const listCode = await runCli(['config', 'profile', 'list', '--json'], {
      stdout: { write: (value) => listWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(listCode, 0);
    assert.equal(JSON.parse(listWrites.join('')).profiles[0].name, 'gemini-fast');

    const useCode = await runCli(['config', 'profile', 'use', 'gemini-fast'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(useCode, 0);

    const askWrites = [];
    const askCode = await runCli(['ask', 'ship it', '--dry-run', '--json'], {
      stdout: { write: (value) => askWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(askCode, 0);
    const payload = JSON.parse(askWrites.join(''));
    assert.equal(payload.provider, 'google');
    assert.equal(payload.model, 'gemini-2.5-flash');
    assert.match(payload.request.body.contents[0].parts[0].text, /Marathon mode/);

    const removeCode = await runCli(['config', 'profile', 'remove', 'gemini-fast'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(removeCode, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init command configures defaults and optional env auth', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-init-'));
  try {
    const env = {
      OH_MY_CLI_CONFIG_DIR: dir,
      GEMINI_API_KEY: 'gemini-test',
    };
    const writes = [];
    const code = await runCli(
      [
        'init',
        '--provider',
        'google',
        '--model',
        'gemini-2.5-flash',
        '--skill',
        'marathon',
        '--auth',
        'env',
        '--json',
      ],
      {
        stdout: { write: (value) => writes.push(value) },
        stderr: { write: () => {} },
        env,
      }
    );

    assert.equal(code, 0);
    const payload = JSON.parse(writes.join(''));
    assert.equal(payload.config.defaults.provider, 'google');
    assert.equal(payload.config.defaults.model, 'gemini-2.5-flash');
    assert.equal(payload.config.defaults.skill, 'marathon');
    assert.equal(payload.auth.authenticated, true);

    const askWrites = [];
    const askCode = await runCli(['ask', 'hello', '--dry-run', '--json'], {
      stdout: { write: (value) => askWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });

    assert.equal(askCode, 0);
    const request = JSON.parse(askWrites.join(''));
    assert.equal(request.provider, 'google');
    assert.equal(request.model, 'gemini-2.5-flash');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor json reports writable storage, config defaults, and provider auth readiness', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-doctor-'));
  try {
    const env = {
      OH_MY_CLI_CONFIG_DIR: path.join(dir, 'config'),
      OH_MY_CLI_STATE_DIR: path.join(dir, 'state'),
      OPENAI_API_KEY: 'sk-test',
    };
    const writes = [];
    const code = await runCli(['doctor', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env,
    });

    assert.equal(code, 0);
    const payload = JSON.parse(writes.join(''));
    assert.equal(payload.ok, true);
    assert.equal(payload.storage.config.writable, true);
    assert.equal(payload.storage.state.writable, true);
    assert.equal(payload.config.defaults.provider, 'openai');
    assert.equal(payload.providers.openai.envReady, true);
    assert.equal(payload.providers.openai.authenticated, true);
    assert.doesNotMatch(writes.join(''), /sk-test/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('successful ask records an inspectable session', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-session-cli-'));
  try {
    const env = {
      OH_MY_CLI_CONFIG_DIR: path.join(dir, 'config'),
      OH_MY_CLI_STATE_DIR: path.join(dir, 'state'),
      OPENAI_API_KEY: 'sk-test',
    };
    const askWrites = [];
    const askCode = await runCli(['ask', 'summarize repo', '--provider', 'openai', '--json'], {
      stdout: { write: (value) => askWrites.push(value) },
      stderr: { write: () => {} },
      env,
      cwd: '/work/demo',
      fetch: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'summary text' } }],
          usage: { prompt_tokens: 12, completion_tokens: 4 },
        }),
      }),
    });

    assert.equal(askCode, 0);
    assert.equal(JSON.parse(askWrites.join('')).text, 'summary text');

    const listWrites = [];
    const listCode = await runCli(['sessions', 'list', '--json'], {
      stdout: { write: (value) => listWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(listCode, 0);
    const sessions = JSON.parse(listWrites.join('')).sessions;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].provider, 'openai');
    assert.equal(sessions[0].prompt, 'summarize repo');

    const showWrites = [];
    const showCode = await runCli(['sessions', 'show', sessions[0].id, '--json'], {
      stdout: { write: (value) => showWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(showCode, 0);
    assert.equal(JSON.parse(showWrites.join('')).text, 'summary text');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ask can continue from a previous recorded session', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-session-continue-'));
  try {
    const env = {
      OH_MY_CLI_CONFIG_DIR: path.join(dir, 'config'),
      OH_MY_CLI_STATE_DIR: path.join(dir, 'state'),
      OPENAI_API_KEY: 'sk-test',
    };
    const firstCode = await runCli(['ask', 'summarize repo', '--provider', 'openai'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
      fetch: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'summary text' } }],
          usage: { prompt_tokens: 4, completion_tokens: 2 },
        }),
      }),
    });
    assert.equal(firstCode, 0);

    const listWrites = [];
    const listCode = await runCli(['sessions', 'list', '--json'], {
      stdout: { write: (value) => listWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(listCode, 0);
    const previous = JSON.parse(listWrites.join('')).sessions[0];

    let continuedPrompt = '';
    const secondCode = await runCli(['ask', 'what changed next?', '--provider', 'openai', '--session', previous.id], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
      fetch: async (_url, init) => {
        continuedPrompt = JSON.parse(init.body).messages[0].content;
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: 'next answer' } }],
            usage: { prompt_tokens: 10, completion_tokens: 3 },
          }),
        };
      },
    });

    assert.equal(secondCode, 0);
    assert.match(continuedPrompt, /Previous session/);
    assert.match(continuedPrompt, /summarize repo/);
    assert.match(continuedPrompt, /summary text/);
    assert.match(continuedPrompt, /what changed next\?/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('custom OpenAI-compatible provider can be added and used by ask', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-custom-provider-'));
  try {
    const env = { OH_MY_CLI_CONFIG_DIR: dir };
    const addWrites = [];
    const addCode = await runCli(
      [
        'providers',
        'add',
        'localai',
        '--name',
        'LocalAI',
        '--base-url',
        'http://localhost:8080/v1',
        '--model',
        'code-large',
        '--env-var',
        'LOCALAI_API_KEY',
        '--json',
      ],
      {
        stdout: { write: (value) => addWrites.push(value) },
        stderr: { write: () => {} },
        env,
      }
    );

    assert.equal(addCode, 0);
    assert.equal(JSON.parse(addWrites.join('')).id, 'localai');

    const providerWrites = [];
    const providerCode = await runCli(['providers', '--json'], {
      stdout: { write: (value) => providerWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(providerCode, 0);
    assert.ok(JSON.parse(providerWrites.join('')).providers.some((provider) => provider.id === 'localai'));

    const configCode = await runCli(['config', 'set', 'provider', 'localai', 'model', 'code-large'], {
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(configCode, 0);

    const askWrites = [];
    const askCode = await runCli(['ask', 'use custom provider', '--dry-run', '--json'], {
      stdout: { write: (value) => askWrites.push(value) },
      stderr: { write: () => {} },
      env,
    });
    assert.equal(askCode, 0);
    const payload = JSON.parse(askWrites.join(''));
    assert.equal(payload.provider, 'localai');
    assert.equal(payload.model, 'code-large');
    assert.equal(payload.request.path, '/chat/completions');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ask can include bounded workspace context in the model prompt', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-ask-context-'));
  try {
    await mkdir(path.join(dir, 'src'));
    await writeFile(path.join(dir, 'src', 'main.js'), 'export const answer = 42;\n');

    const writes = [];
    const code = await runCli(['ask', 'what should change?', '--context', '--dry-run', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env: {},
      cwd: dir,
    });

    assert.equal(code, 0);
    const prompt = JSON.parse(writes.join('')).request.body.messages[0].content;
    assert.match(prompt, /Workspace context/);
    assert.match(prompt, /src\/main\.js/);
    assert.match(prompt, /what should change\?/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plan command builds a marathon repo-aware coding plan request', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-plan-'));
  try {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'planner' }));

    const writes = [];
    const code = await runCli(['plan', 'add provider tests', '--dry-run', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env: {},
      cwd: dir,
    });

    assert.equal(code, 0);
    const prompt = JSON.parse(writes.join('')).request.body.messages[0].content;
    assert.match(prompt, /Marathon mode/);
    assert.match(prompt, /Workspace context/);
    assert.match(prompt, /Create an implementation plan/);
    assert.match(prompt, /add provider tests/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('review command builds a squirrel repo-aware review request', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-review-'));
  try {
    await writeFile(path.join(dir, 'README.md'), '# Demo\n');

    const writes = [];
    const code = await runCli(['review', '--dry-run', '--json'], {
      stdout: { write: (value) => writes.push(value) },
      stderr: { write: () => {} },
      env: {},
      cwd: dir,
    });

    assert.equal(code, 0);
    const prompt = JSON.parse(writes.join('')).request.body.messages[0].content;
    assert.match(prompt, /Squirrel mode/);
    assert.match(prompt, /Workspace context/);
    assert.match(prompt, /Review this workspace/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('run command executes a project check and records a session', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-run-command-'));
  try {
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        scripts: {
          check: 'echo checked workspace',
        },
      })
    );

    const env = { OH_MY_CLI_STATE_DIR: path.join(dir, 'state') };
    const runWrites = [];
    const runCode = await runCli(['run', 'check', '--json'], {
      stdout: { write: (value) => runWrites.push(value) },
      stderr: { write: () => {} },
      env,
      cwd: dir,
    });

    assert.equal(runCode, 0);
    const result = JSON.parse(runWrites.join(''));
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /checked workspace/);

    const sessionWrites = [];
    const sessionsCode = await runCli(['sessions', 'list', '--json'], {
      stdout: { write: (value) => sessionWrites.push(value) },
      stderr: { write: () => {} },
      env,
      cwd: dir,
    });
    assert.equal(sessionsCode, 0);
    const sessions = JSON.parse(sessionWrites.join('')).sessions;
    assert.equal(sessions[0].provider, 'local');
    assert.equal(sessions[0].model, 'run');
    assert.match(sessions[0].text, /checked workspace/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
