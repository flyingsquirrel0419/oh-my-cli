import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function runProjectCommand({ cwd = process.cwd(), args = [], timeoutMs = 120_000 }) {
  const commandSpec = await resolveCommand({ cwd, args });
  const startedAt = new Date().toISOString();
  const result = await spawnCommand({
    cwd,
    command: commandSpec.command,
    args: commandSpec.args,
    timeoutMs,
  });
  return {
    ...commandSpec,
    ...result,
    cwd,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
}

async function resolveCommand({ cwd, args }) {
  if (args[0] === '--') {
    if (!args[1]) {
      throw new Error('Command is required after --.');
    }
    return {
      label: args.slice(1).join(' '),
      command: args[1],
      args: args.slice(2),
    };
  }

  const packageJson = await readPackageJson(cwd);
  const script = args[0] || (packageJson.scripts?.test ? 'test' : null);
  if (!script) {
    throw new Error('No script provided and package.json has no test script.');
  }
  if (!packageJson.scripts?.[script]) {
    throw new Error(`package.json has no script: ${script}`);
  }

  return {
    label: `npm run ${script}`,
    command: 'npm',
    args: script === 'test' && args.length === 0 ? ['test'] : ['run', script, '--', ...args.slice(1)],
  };
}

async function readPackageJson(cwd) {
  try {
    return JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error('No package.json found. Use `oh-my-cli run -- <command> [args...]` for a direct command.');
    }
    throw error;
  }
}

async function spawnCommand({ cwd, command, args, timeoutMs }) {
  return await new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ exitCode: 127, stdout, stderr: `${stderr}${error.message}\n`, timedOut });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: timedOut ? 124 : code ?? 1,
        signal,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}
