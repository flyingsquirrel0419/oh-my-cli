import { appendFile, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export function createSessionStore({ stateDir }) {
  const file = path.join(stateDir, 'sessions.jsonl');

  return {
    async record(session) {
      const normalized = normalizeSession(session);
      await mkdir(stateDir, { recursive: true });
      await appendFile(file, `${JSON.stringify(normalized)}\n`, 'utf8');
      return normalized;
    },

    async list({ limit = 20 } = {}) {
      const sessions = await readSessions(file);
      return sessions.slice(-limit).reverse();
    },

    async get(id) {
      const sessions = await readSessions(file);
      const session = sessions.find((entry) => entry.id === id);
      if (!session) {
        throw new Error(`Unknown session: ${id}`);
      }
      return session;
    },

    async clear() {
      await rm(file, { force: true });
    },
  };
}

export function renderSessionList({ sessions }) {
  if (sessions.length === 0) {
    return 'No sessions recorded yet.\n';
  }
  return sessions
    .map((session) => {
      const prompt = session.prompt.replace(/\s+/g, ' ').slice(0, 52);
      return `${session.id} ${session.provider}/${session.model} ${session.skill || 'plain'} ${prompt}\n`;
    })
    .join('');
}

export function renderSession(session) {
  return [
    `id:       ${session.id}`,
    `time:     ${session.ts}`,
    `cwd:      ${session.cwd || 'unknown'}`,
    `provider: ${session.provider}`,
    `model:    ${session.model}`,
    `skill:    ${session.skill || 'none'}`,
    '',
    'prompt:',
    session.prompt,
    '',
    'response:',
    session.text || '',
    '',
  ].join('\n');
}

async function readSessions(file) {
  try {
    const content = await readFile(file, 'utf8');
    return content
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function normalizeSession(session) {
  const ts = session.ts || new Date().toISOString();
  return {
    id: session.id || createSessionId(ts),
    ts,
    cwd: session.cwd,
    provider: session.provider,
    model: session.model,
    skill: session.skill || null,
    prompt: session.prompt,
    text: session.text || '',
    usage: session.usage || {},
    parentSessionId: session.parentSessionId || null,
  };
}

function createSessionId(ts) {
  return `ses_${Date.parse(ts).toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
