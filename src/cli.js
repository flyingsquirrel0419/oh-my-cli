import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createAuthStore } from './auth.js';
import { createConfigStore } from './config.js';
import { buildWorkspaceContext, renderWorkspaceContext } from './context.js';
import { askModel } from './llm.js';
import { resolvePaths } from './paths.js';
import { getProvider, listProviders, resolveAuthMethod } from './providers.js';
import { runProjectCommand } from './runner.js';
import { createSessionStore, renderSession, renderSessionList } from './sessions.js';
import { listSkills } from './skills.js';
import { startTui } from './tui.js';
import { buildUsageBudget, createUsageStore, exportUsageCsv, listUsagePrices } from './usage.js';

export async function runCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const stdin = io.stdin || process.stdin;
  const env = io.env || process.env;
  const cwd = io.cwd || process.cwd();
  const fetchImpl = io.fetch || fetch;
  const paths = resolvePaths(env);
  const usageStore = createUsageStore({ stateDir: paths.stateDir });
  const sessionStore = createSessionStore({ stateDir: paths.stateDir });
  const configStore = createConfigStore({ configDir: paths.configDir });
  const authStore = createAuthStore({
    configDir: paths.configDir,
    env,
    fetchImpl,
    providerResolver: async (id) => getProvider(id, (await configStore.get()).providers),
    authMethodResolver: async (id, method) => resolveAuthMethod(id, method, (await configStore.get()).providers),
  });

  try {
    const { positionals, flags } = parseArgs(argv);
    const command = positionals[0] || 'tui';

    if (flags.help || command === 'help' || command === '--help') {
      stdout.write(helpText());
      return 0;
    }

    if (command === 'tui') {
      return await startTui({
        stdout,
        stdin,
        usageStore,
        sessionStore,
        authStore,
        customProviders: (await configStore.get()).providers,
      });
    }

    if (command === 'providers') {
      return await handleProviders(positionals.slice(1), flags, stdout, configStore);
    }

    if (command === 'models') {
      const providerId = positionals[1];
      const customProviders = (await configStore.get()).providers;
      const providers = providerId ? [getProvider(providerId, customProviders)] : listProviders(customProviders);
      return writeResult(stdout, { providers }, flags.json, renderModels);
    }

    if (command === 'skills') {
      return writeResult(stdout, { skills: listSkills() }, flags.json, renderSkills);
    }

    if (command === 'context') {
      const context = await buildWorkspaceContext({
        cwd: flags.cwd || cwd,
        maxFiles: Number(flags['max-files'] || 200),
      });
      return writeResult(stdout, context, flags.json, renderWorkspaceContext);
    }

    if (command === 'init') {
      return await handleInit(flags, stdout, configStore, authStore);
    }

    if (command === 'config') {
      return await handleConfig(positionals.slice(1), flags, stdout, configStore);
    }

    if (command === 'auth') {
      return await handleAuth(positionals.slice(1), flags, stdout, authStore);
    }

    if (command === 'usage') {
      return await handleUsage(positionals.slice(1), flags, stdout, usageStore);
    }

    if (command === 'sessions') {
      return await handleSessions(positionals.slice(1), flags, stdout, sessionStore);
    }

    if (command === 'ask') {
      const config = await configStore.get();
      const userPrompt = flags.prompt || positionals.slice(1).join(' ');
      return await runAskWorkflow({
        stdout,
        flags,
        cwd,
        config,
        authStore,
        usageStore,
        sessionStore,
        fetchImpl,
        userPrompt,
        includeContext: flags.context,
        skill: flags.skill || config.defaults.skill,
      });
    }

    if (command === 'plan') {
      const config = await configStore.get();
      const task = positionals.slice(1).join(' ') || 'Improve this workspace.';
      return await runAskWorkflow({
        stdout,
        flags,
        cwd,
        config,
        authStore,
        usageStore,
        sessionStore,
        fetchImpl,
        userPrompt: `Create an implementation plan for this coding task:\n${task}`,
        includeContext: true,
        skill: flags.skill || 'marathon',
      });
    }

    if (command === 'review') {
      const config = await configStore.get();
      const scope = positionals.slice(1).join(' ') || 'Review this workspace for bugs, regressions, missing tests, and risky design choices.';
      return await runAskWorkflow({
        stdout,
        flags,
        cwd,
        config,
        authStore,
        usageStore,
        sessionStore,
        fetchImpl,
        userPrompt: scope,
        includeContext: true,
        skill: flags.skill || 'squirrel',
      });
    }

    if (command === 'run') {
      const result = await runProjectCommand({
        cwd,
        args: positionals.slice(1),
        timeoutMs: Number(flags.timeout || 120_000),
      });
      await sessionStore.record({
        cwd,
        provider: 'local',
        model: 'run',
        skill: null,
        prompt: result.label,
        text: formatRunResult(result),
        usage: {},
      });
      stdout.write(flags.json ? `${JSON.stringify(result, null, 2)}\n` : formatRunResult(result));
      return result.exitCode === 0 ? 0 : 1;
    }

    if (command === 'doctor') {
      const config = await configStore.get();
      const auth = await authStore.status();
      const report = await buildDoctorReport({ paths, env, config, auth });
      stdout.write(flags.json ? `${JSON.stringify(report, null, 2)}\n` : renderDoctor(report));
      return 0;
    }

    stderr.write(`Unknown command: ${command}\n\n${helpText()}`);
    return 2;
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 1;
  }
}

async function buildDoctorReport({ paths, env, config, auth = [] }) {
  const storage = {
    config: await checkWritable(paths.configDir),
    state: await checkWritable(paths.stateDir),
  };
  const authByProvider = new Map(auth.map((entry) => [entry.provider, entry]));
  const providers = Object.fromEntries(
    listProviders(config.providers).map((provider) => {
      const authEntry = authByProvider.get(provider.id);
      const envReady = provider.envVar ? Boolean(env[provider.envVar]) : provider.authMethods.some((method) => method.type === 'none');
      return [
        provider.id,
        {
          name: provider.name,
          kind: provider.kind,
          envVar: provider.envVar,
          envReady,
          authenticated: Boolean(authEntry?.authenticated || envReady),
          authType: authEntry?.type || (envReady && provider.envVar ? 'env' : null),
          authStatus: authEntry?.status || null,
          models: provider.models,
        },
      ];
    })
  );

  return {
    ok: storage.config.writable && storage.state.writable,
    node: process.version,
    paths,
    storage,
    config,
    providers,
  };
}

async function checkWritable(dir) {
  const probe = path.join(dir, `.write-test-${process.pid}-${Date.now()}`);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(probe, 'ok', 'utf8');
    await rm(probe, { force: true });
    return { path: dir, writable: true };
  } catch (error) {
    return { path: dir, writable: false, error: error.message };
  }
}

async function handleInit(flags, stdout, configStore, authStore) {
  const provider = flags.provider || 'openai';
  const values = {
    provider,
    model: flags.model || null,
    skill: flags.skill || 'marathon',
  };
  const config = await configStore.set(values);
  const auth = flags.auth
    ? await authStore.login(provider, {
        method: flags.auth,
        token: flags.token,
      })
    : await authStore.status(provider);
  const result = {
    config,
    auth,
    next: [
      'oh-my-cli providers',
      'oh-my-cli ask "explain this repo" --context',
      'oh-my-cli plan "next change"',
      'oh-my-cli run test',
    ],
  };
  return writeResult(stdout, result, flags.json, renderInit);
}

function renderInit(result) {
  return [
    'oh-my-cli initialized',
    `provider: ${result.config.defaults.provider}`,
    `model:    ${result.config.defaults.model || 'provider default'}`,
    `skill:    ${result.config.defaults.skill || 'none'}`,
    `auth:     ${result.auth.authenticated ? 'ready' : result.auth.status || 'not configured'}`,
    '',
    'Next:',
    ...result.next.map((command) => `  ${command}`),
    '',
  ].join('\n');
}

function formatRunResult(result) {
  const lines = [
    `$ ${[result.command, ...result.args].join(' ')}`,
    `exit: ${result.exitCode}${result.signal ? ` signal: ${result.signal}` : ''}`,
  ];
  if (result.stdout) {
    lines.push('', result.stdout.trimEnd());
  }
  if (result.stderr) {
    lines.push('', result.stderr.trimEnd());
  }
  return `${lines.join('\n')}\n`;
}

async function handleUsage(args, flags, stdout, usageStore) {
  const subcommand = args[0] || 'summary';

  if (flags.reset || subcommand === 'reset') {
    await usageStore.reset();
    stdout.write('Reset usage.\n');
    return 0;
  }

  if (subcommand === 'summary') {
    return writeResult(stdout, await usageStore.summary(), flags.json, renderUsage);
  }

  if (subcommand === 'report') {
    return writeResult(stdout, await usageStore.report(), flags.json, renderUsageReport);
  }

  if (subcommand === 'budget') {
    const events = await usageStore.events();
    const budget = buildUsageBudget(events, {
      costUsd: Number(flags.cost || flags['cost-usd'] || 0),
      tokens: Number(flags.tokens || 0),
    });
    return writeResult(stdout, budget, flags.json, renderUsageBudget);
  }

  if (subcommand === 'prices') {
    return writeResult(stdout, { unit: 'USD per 1M tokens', prices: listUsagePrices() }, flags.json, renderUsagePrices);
  }

  if (subcommand === 'export') {
    const format = flags.format || 'json';
    const events = await usageStore.events();
    if (format === 'csv') {
      stdout.write(exportUsageCsv(events));
      return 0;
    }
    if (format === 'json') {
      stdout.write(`${JSON.stringify({ events }, null, 2)}\n`);
      return 0;
    }
    throw new Error(`Unknown usage export format: ${format}`);
  }

  throw new Error(`Unknown usage command: ${subcommand}`);
}

async function runAskWorkflow({
  stdout,
  flags,
  cwd,
  config,
  authStore,
  usageStore,
  sessionStore,
  fetchImpl,
  userPrompt,
  includeContext,
  skill,
}) {
  const basePrompt = flags.session
    ? await buildSessionPrompt({
        sessionStore,
        sessionId: flags.session,
        prompt: userPrompt,
      })
    : userPrompt;
  const prompt = includeContext
    ? await buildContextPrompt({
        cwd,
        prompt: basePrompt,
        maxFiles: Number(flags['max-files'] || 80),
      })
    : basePrompt;
  const providerId = flags.provider || config.defaults.provider;
  const result = await askModel({
    providerId,
    model: flags.model || config.defaults.model,
    prompt,
    skill,
    authStore,
    usageStore,
    dryRun: flags['dry-run'],
    fetchImpl,
    customProviders: config.providers,
  });
  if (!flags['dry-run']) {
    await sessionStore.record({
      cwd,
      provider: result.provider || providerId,
      model: result.model,
      skill,
      prompt: userPrompt,
      text: result.text,
      usage: result.usage,
      parentSessionId: flags.session || null,
    });
  }
  stdout.write(flags.json ? `${JSON.stringify(result, null, 2)}\n` : `${result.text || JSON.stringify(result, null, 2)}\n`);
  return 0;
}

async function buildSessionPrompt({ sessionStore, sessionId, prompt }) {
  const session = await sessionStore.get(sessionId);
  return [
    'Previous session:',
    `id: ${session.id}`,
    `provider/model: ${session.provider}/${session.model}`,
    '',
    'Previous user prompt:',
    session.prompt,
    '',
    'Previous assistant response:',
    session.text || '',
    '',
    'New user prompt:',
    prompt,
  ].join('\n');
}

async function buildContextPrompt({ cwd, prompt, maxFiles }) {
  const context = await buildWorkspaceContext({ cwd, maxFiles });
  const files = context.files
    .slice(0, maxFiles)
    .map((file) => `- ${file.path} (${file.bytes} bytes)`)
    .join('\n');
  const languages = Object.entries(context.languages)
    .map(([language, info]) => `${language}: ${info.files} files`)
    .join(', ');

  return [
    'Workspace context:',
    `Root: ${context.root}`,
    `Package: ${context.packageName || 'none'}`,
    `Languages: ${languages || 'none'}`,
    'Files:',
    files || '- none',
    '',
    'User task:',
    prompt,
  ].join('\n');
}

async function handleProviders(args, flags, stdout, configStore) {
  const subcommand = args[0];

  if (!subcommand) {
    const customProviders = (await configStore.get()).providers;
    return writeResult(stdout, { providers: listProviders(customProviders) }, flags.json, renderProviders);
  }

  if (subcommand === 'add') {
    const id = args[1];
    if (!id) {
      throw new Error('Provider id is required: providers add <id>');
    }
    const provider = await configStore.addProvider({
      id,
      name: flags.name,
      baseUrl: flags['base-url'],
      model: flags.model,
      envVar: flags['env-var'],
      deviceAuthorizationUrl: flags['device-authorization-url'],
      tokenUrl: flags['token-url'],
      clientId: flags['client-id'],
      scope: flags.scope,
    });
    return writeResult(stdout, provider, flags.json, renderProvider);
  }

  if (subcommand === 'remove') {
    const id = args[1];
    if (!id) {
      throw new Error('Provider id is required: providers remove <id>');
    }
    const config = await configStore.removeProvider(id);
    return writeResult(stdout, config, flags.json, renderConfig);
  }

  throw new Error(`Unknown providers command: ${subcommand}`);
}

async function handleSessions(args, flags, stdout, sessionStore) {
  const subcommand = args[0] || 'list';

  if (subcommand === 'list') {
    const sessions = await sessionStore.list({ limit: Number(flags.limit || 20) });
    return writeResult(stdout, { sessions }, flags.json, renderSessionList);
  }

  if (subcommand === 'show') {
    const id = args[1];
    if (!id) {
      throw new Error('Session id is required: sessions show <id>');
    }
    return writeResult(stdout, await sessionStore.get(id), flags.json, renderSession);
  }

  if (subcommand === 'clear') {
    await sessionStore.clear();
    stdout.write('Cleared sessions.\n');
    return 0;
  }

  throw new Error(`Unknown sessions command: ${subcommand}`);
}

async function handleConfig(args, flags, stdout, configStore) {
  const subcommand = args[0] || 'get';

  if (subcommand === 'get') {
    return writeResult(stdout, await configStore.get(), flags.json, renderConfig);
  }

  if (subcommand === 'set') {
    const values = parseConfigPairs(args.slice(1));
    return writeResult(stdout, await configStore.set(values), flags.json, renderConfig);
  }

  if (subcommand === 'reset') {
    return writeResult(stdout, await configStore.reset(), flags.json, renderConfig);
  }

  if (subcommand === 'profile') {
    return await handleConfigProfile(args.slice(1), flags, stdout, configStore);
  }

  throw new Error(`Unknown config command: ${subcommand}`);
}

async function handleConfigProfile(args, flags, stdout, configStore) {
  const subcommand = args[0] || 'list';

  if (subcommand === 'list') {
    return writeResult(stdout, { profiles: await configStore.listProfiles() }, flags.json, renderProfiles);
  }

  if (subcommand === 'save') {
    const name = args[1];
    if (!name) {
      throw new Error('Profile name is required: config profile save <name>');
    }
    const profile = await configStore.saveProfile(name, parseConfigPairs(args.slice(2)));
    return writeResult(stdout, profile, flags.json, renderProfile);
  }

  if (subcommand === 'use') {
    const name = args[1];
    if (!name) {
      throw new Error('Profile name is required: config profile use <name>');
    }
    return writeResult(stdout, await configStore.useProfile(name), flags.json, renderConfig);
  }

  if (subcommand === 'remove') {
    const name = args[1];
    if (!name) {
      throw new Error('Profile name is required: config profile remove <name>');
    }
    return writeResult(stdout, { profiles: await configStore.removeProfile(name) }, flags.json, renderProfiles);
  }

  throw new Error(`Unknown config profile command: ${subcommand}`);
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      positionals.push(arg, ...argv.slice(index + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const [rawKey, rawValue] = arg.slice(2).split('=', 2);
    const next = argv[index + 1];
    if (rawValue !== undefined) {
      flags[rawKey] = rawValue;
    } else if (!next || next.startsWith('--')) {
      flags[rawKey] = true;
    } else {
      flags[rawKey] = next;
      index += 1;
    }
  }
  return { flags, positionals };
}

async function handleAuth(args, flags, stdout, authStore) {
  const subcommand = args[0] || 'status';
  const provider = args[1] || flags.provider;

  if (subcommand === 'status') {
    const status = await authStore.status(provider);
    stdout.write(flags.json ? `${JSON.stringify(status, null, 2)}\n` : renderAuthStatus(status));
    return 0;
  }

  if (subcommand === 'login') {
    if (!provider) {
      throw new Error('Provider is required: auth login <provider>');
    }
    const status = await authStore.login(provider, {
      method: flags.method,
      token: flags.token,
    });
    stdout.write(flags.json ? `${JSON.stringify(status, null, 2)}\n` : renderAuthStatus(status));
    return 0;
  }

  if (subcommand === 'complete') {
    if (!provider) {
      throw new Error('Provider is required: auth complete <provider>');
    }
    const status = await authStore.completeDeviceCode(provider, {
      token: flags.token,
    });
    stdout.write(flags.json ? `${JSON.stringify(status, null, 2)}\n` : renderAuthStatus(status));
    return 0;
  }

  if (subcommand === 'poll') {
    if (!provider) {
      throw new Error('Provider is required: auth poll <provider>');
    }
    const status = await authStore.pollDeviceCode(provider, {
      intervalMs: Number(flags.interval || 0),
      timeoutMs: Number(flags.timeout || 120_000),
    });
    stdout.write(flags.json ? `${JSON.stringify(status, null, 2)}\n` : renderAuthStatus(status));
    return 0;
  }

  if (subcommand === 'logout') {
    await authStore.logout(provider);
    stdout.write(provider ? `Logged out ${provider}.\n` : 'Logged out all providers.\n');
    return 0;
  }

  throw new Error(`Unknown auth command: ${subcommand}`);
}

function writeResult(stdout, payload, json, renderer) {
  stdout.write(json ? `${JSON.stringify(payload, null, 2)}\n` : renderer(payload));
  return 0;
}

function parseConfigPairs(args) {
  if (args.length === 0 || args.length % 2 !== 0) {
    throw new Error('Config set expects key/value pairs: config set provider openai model gpt-4.1 skill marathon');
  }
  const allowed = new Set(['provider', 'model', 'skill']);
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    if (!allowed.has(key)) {
      throw new Error(`Unknown config key: ${key}`);
    }
    const value = args[index + 1];
    values[key] = value === 'none' || value === 'null' ? null : value;
  }
  return values;
}

function renderConfig(config) {
  return [
    `provider: ${config.defaults.provider}`,
    `model:    ${config.defaults.model || 'provider default'}`,
    `skill:    ${config.defaults.skill || 'none'}`,
    '',
  ].join('\n');
}

function renderProfiles({ profiles }) {
  if (profiles.length === 0) {
    return 'No config profiles saved.\n';
  }
  return profiles.map(renderProfile).join('');
}

function renderProfile(profile) {
  return `${profile.name.padEnd(16)} ${profile.provider}/${profile.model || 'provider default'} skill: ${profile.skill || 'none'}\n`;
}

function renderProviders({ providers }) {
  return providers
    .map((provider) => {
      const methods = provider.authMethods.map((method) => method.type).join(', ');
      return `${provider.id.padEnd(11)} ${provider.name.padEnd(16)} ${provider.kind.padEnd(18)} auth: ${methods}\n`;
    })
    .join('');
}

function renderProvider(provider) {
  const methods = provider.authMethods.map((method) => method.type).join(', ');
  return `${provider.id.padEnd(11)} ${provider.name.padEnd(16)} ${provider.kind.padEnd(18)} auth: ${methods}\n`;
}

function renderModels({ providers }) {
  return providers
    .map((provider) => `${provider.name}\n${provider.models.map((model) => `  - ${model}`).join('\n')}\n`)
    .join('\n');
}

function renderSkills({ skills }) {
  return skills.map((skill) => `${skill.id.padEnd(10)} ${skill.description}\n`).join('');
}

function renderUsage(summary) {
  const lines = [
    `Requests: ${summary.totalRequests}`,
    `Tokens:   ${summary.totalTokens} (${summary.totalInputTokens} in / ${summary.totalOutputTokens} out)`,
    `Cost:     $${summary.costUsd.toFixed(6)}`,
  ];
  for (const [provider, usage] of Object.entries(summary.providers)) {
    lines.push(`${provider}: ${usage.requests} requests, ${usage.totalTokens} tokens, $${usage.costUsd.toFixed(6)}`);
  }
  return `${lines.join('\n')}\n`;
}

function renderUsageReport(report) {
  const lines = [renderUsage(report.summary).trim(), '', 'Daily:'];
  for (const [day, usage] of Object.entries(report.days)) {
    lines.push(`${day}: ${usage.requests} requests, ${usage.totalTokens} tokens, $${usage.costUsd.toFixed(6)}`);
  }
  lines.push('', 'Models:');
  for (const [model, usage] of Object.entries(report.models)) {
    lines.push(`${model}: ${usage.requests} requests, ${usage.totalTokens} tokens, $${usage.costUsd.toFixed(6)}`);
  }
  return `${lines.join('\n')}\n`;
}

function renderUsageBudget(budget) {
  const lines = [`Budget: ${budget.ok ? 'ok' : 'over limit'}`];
  lines.push(renderLimitLine('Cost', budget.cost, (value) => `$${Number(value).toFixed(6)}`));
  lines.push(renderLimitLine('Tokens', budget.tokens, (value) => String(value)));
  return `${lines.join('\n')}\n`;
}

function renderUsagePrices({ unit, prices }) {
  const lines = [`Prices (${unit})`, 'provider/model input output'];
  for (const price of prices) {
    lines.push(`${price.provider}/${price.model} ${price.inputPerMillion} ${price.outputPerMillion}`);
  }
  return `${lines.join('\n')}\n`;
}

function renderLimitLine(label, status, formatValue) {
  if (!status.configured) {
    return `${label}: ${formatValue(status.used)} used, no limit configured`;
  }
  return `${label}: ${formatValue(status.used)} / ${formatValue(status.limit)} (${status.percentUsed}% used, ${formatValue(status.remaining)} remaining)`;
}

function renderAuthStatus(status) {
  const entries = Array.isArray(status) ? status : [status];
  if (entries.length === 0) {
    return 'No providers configured.\n';
  }
  return entries
    .map((entry) => {
      const state = entry.authenticated ? 'ready' : entry.status || 'not configured';
      const device = entry.userCode ? ` code=${entry.userCode} url=${entry.verificationUrl}` : '';
      return `${entry.provider}: ${state} (${entry.type || 'none'})${device}\n`;
    })
    .join('');
}

function renderDoctor(report) {
  const configured = Object.entries(report.providers)
    .filter(([, provider]) => provider.authenticated)
    .map(([id]) => id);
  return [
    'oh-my-cli doctor',
    `ok:     ${report.ok ? 'yes' : 'no'}`,
    `config: ${report.paths.configDir} (${report.storage.config.writable ? 'writable' : 'not writable'})`,
    `state:  ${report.paths.stateDir} (${report.storage.state.writable ? 'writable' : 'not writable'})`,
    `node:   ${report.node}`,
    `default provider: ${report.config.defaults.provider}`,
    `auth ready: ${configured.join(', ') || 'none'}`,
    '',
  ].join('\n');
}

function helpText() {
  return `oh-my-cli

Usage:
  oh-my-cli                      Open the TUI dashboard
  oh-my-cli providers [--json]   List providers and auth methods
  oh-my-cli providers add <id> --base-url url --model model [--name label] [--env-var VAR]
                         [--device-authorization-url url --token-url url --client-id id --scope scopes]
  oh-my-cli providers remove <id>
  oh-my-cli models [provider]    List model presets
  oh-my-cli skills [--json]      List built-in coding skill presets
  oh-my-cli context [--json]     Summarize the current workspace
  oh-my-cli init --provider openai [--model model] [--skill marathon] [--auth env|api-key] [--token key]
  oh-my-cli config get|set|reset Configure default provider, model, and skill
  oh-my-cli config profile list|save|use|remove <name>
  oh-my-cli auth status [provider] [--json]
  oh-my-cli auth login <provider> [--method api-key|env|device-code|none] [--token key]
                         device-code is available for custom OAuth providers
  oh-my-cli auth complete <provider> [--token key]
  oh-my-cli auth poll <provider> [--interval ms] [--timeout ms]
  oh-my-cli auth logout [provider]
  oh-my-cli ask "prompt" --provider openai --model gpt-4.1 [--skill squirrel|marathon] [--context] [--session id] [--dry-run] [--json]
  oh-my-cli plan "task" [--dry-run] [--json]
  oh-my-cli review [scope] [--dry-run] [--json]
  oh-my-cli run [script|-- command] [--json] [--timeout ms]
  oh-my-cli usage [summary|report|budget|prices|export|reset] [--json] [--cost usd] [--tokens n] [--format csv]
  oh-my-cli sessions list|show|clear [--json]
  oh-my-cli doctor

Environment:
  OH_MY_CLI_CONFIG_DIR   Override auth/config storage
  OH_MY_CLI_STATE_DIR    Override usage storage
`;
}
