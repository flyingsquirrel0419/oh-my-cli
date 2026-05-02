import readline from 'node:readline';

import { listProviders } from './providers.js';
import { listSkills } from './skills.js';

const cyan = '\x1b[36m';
const gray = '\x1b[90m';
const reset = '\x1b[0m';
const reverse = '\x1b[7m';

const actions = [
  ['Providers', 'Connect providers, auth, and model presets'],
  ['Usage', 'Token, request, cost, daily/model reports'],
  ['Sessions', 'Inspect previous coding runs'],
  ['Skills', 'Choose squirrel or marathon mode'],
  ['Context', 'Summarize this workspace for prompts'],
  ['Init', 'Configure defaults and first auth'],
  ['Plan', 'Create a repo-aware implementation plan'],
  ['Review', 'Run a focused code review prompt'],
  ['Run', 'Execute a project check or command'],
  ['Doctor', 'Check storage, Node.js, and auth readiness'],
  ['Help', 'Show command shortcuts'],
  ['Quit', 'Exit'],
];

export async function startTui({
  stdout = process.stdout,
  stdin = process.stdin,
  usageStore,
  sessionStore,
  authStore,
  customProviders = [],
}) {
  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write('TUI requires an interactive terminal. Try `oh-my-cli --help`.\n');
    return 1;
  }

  const state = {
    selected: 0,
    screen: 'home',
    message: '',
    usage: await usageStore.summary(),
    sessions: sessionStore ? await sessionStore.list({ limit: 5 }) : [],
    auth: await authStore.status(),
  };

  readline.emitKeypressEvents(stdin);
  stdin.setRawMode(true);

  const render = () => {
    stdout.write('\x1b[2J\x1b[H');
    stdout.write(
      renderTuiFrame({
        columns: stdout.columns || 80,
        color: true,
        customProviders,
        state,
      })
    );
  };

  render();

  return await new Promise((resolve) => {
    stdin.on('keypress', (_, key) => {
      if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
        stdin.setRawMode(false);
        stdout.write('\x1b[?25h\n');
        resolve(0);
        return;
      }
      if (key.name === 'escape' || key.name === 'h') {
        state.screen = 'home';
      } else if (state.screen === 'home' && key.name === 'down') {
        state.selected = Math.min(actions.length - 1, state.selected + 1);
      } else if (state.screen === 'home' && key.name === 'up') {
        state.selected = Math.max(0, state.selected - 1);
      } else if (state.screen === 'home' && key.name === 'return') {
        const action = actions[state.selected][0].toLowerCase();
        if (action === 'quit') {
          stdin.setRawMode(false);
          stdout.write('\x1b[?25h\n');
          resolve(0);
          return;
        }
        state.screen = action.toLowerCase();
      }
      render();
    });
  });
}

export function renderTuiFrame({ state, customProviders = [], columns = 80, color = true }) {
  const width = Math.max(56, Math.min(columns || 80, 88));
  const lines = [
    border(width),
    row(titleLine(width, color), width),
    row('coding workspace', width),
    border(width),
    row(statusLine(state), width),
    row(`Auth ready ${readyAuthCount(state.auth)} provider(s)`, width),
    border(width),
  ];

  const screen = state.screen || 'home';
  if (screen === 'home') {
    lines.push(...renderHomeRows(state, width, color));
  } else {
    lines.push(...renderScreenRows(screen, state, customProviders, width));
  }

  if (state.message) {
    lines.push(border(width), row(state.message, width));
  }
  lines.push(border(width), row('Keys  Up/Down move   Enter open   Esc/h home   q quit', width), border(width));
  return `${lines.join('\n')}\n`;
}

function renderHomeRows(state, width, color) {
  const rows = [row('Commands', width)];
  for (const [title, detail] of actions) {
    const index = actions.findIndex((entry) => entry[0] === title);
    const marker = index === state.selected ? selectedMarker(color) : ' ';
    rows.push(row(`${marker} ${title.padEnd(10)} ${detail}`, width));
  }
  return rows;
}

function renderScreenRows(screen, state, customProviders, width) {
  if (screen === 'providers') {
    return [
      row('Providers', width),
      ...listProviders(customProviders).map((provider) => {
        const auth = state.auth.find((entry) => entry.provider === provider.id);
        const status = auth?.authenticated || provider.authMethods.some((method) => method.type === 'none') ? 'ready' : 'setup needed';
        return row(`${provider.id.padEnd(11)} ${provider.name.padEnd(16)} ${provider.models[0].padEnd(24)} ${status}`, width);
      }),
    ];
  }
  if (screen === 'usage') {
    const entries = Object.entries(state.usage.providers || {});
    return [
      row('Usage by provider', width),
      ...(entries.length ? entries.map(([id, usage]) => row(`${id.padEnd(11)} ${usage.requests} req ${usage.totalTokens} tokens`, width)) : [row('No usage recorded yet.', width)]),
    ];
  }
  if (screen === 'sessions') {
    return [
      row('Recent sessions', width),
      ...(state.sessions.length
        ? state.sessions.map((session) => row(`${session.id} ${session.provider}/${session.model} ${session.prompt}`, width))
        : [row('No sessions recorded yet.', width)]),
    ];
  }
  if (screen === 'skills') {
    return [row('Skills', width), ...listSkills().map((skill) => row(`${skill.id.padEnd(10)} ${skill.description}`, width))];
  }
  const hints = {
    context: 'Run `oh-my-cli context` for a repo summary.',
    init: 'Run `oh-my-cli init --provider openai --skill marathon --auth env`.',
    plan: 'Run `oh-my-cli plan "task"` for a marathon plan.',
    review: 'Run `oh-my-cli review` for a squirrel review.',
    run: 'Run `oh-my-cli run test` or `oh-my-cli run -- npm test`.',
    help: 'Commands: init, providers, models, skills, context, plan, review, run, auth, ask, usage, sessions, doctor.',
  };
  return [row(screen[0].toUpperCase() + screen.slice(1), width), row(hints[screen] || 'Select a command from the home screen.', width)];
}

function statusLine(state) {
  const usage = state.usage || {};
  return `Requests ${usage.totalRequests || 0}   Tokens ${usage.totalTokens || 0}   Cost $${Number(usage.costUsd || 0).toFixed(6)}`;
}

function readyAuthCount(auth = []) {
  return auth.filter((entry) => entry.authenticated).length;
}

function titleLine(width, color) {
  const title = color ? `${cyan}oh-my-cli${reset}` : 'oh-my-cli';
  const tag = color ? `${gray}command center${reset}` : 'command center';
  return `${title}${' '.repeat(Math.max(1, width - 29))}${tag}`;
}

function selectedMarker(color) {
  return color ? `${reverse}>${reset}` : '>';
}

function border(width) {
  return `+${'-'.repeat(width - 2)}+`;
}

function row(text, width) {
  const plain = stripAnsi(text);
  const innerWidth = width - 4;
  const value = plain.length > innerWidth ? `${plain.slice(0, Math.max(0, innerWidth - 1))}.` : text;
  return `| ${value}${' '.repeat(Math.max(0, innerWidth - stripAnsi(value).length))} |`;
}

function stripAnsi(value) {
  return String(value).replace(/\x1b\[[0-9;]*m/g, '');
}
