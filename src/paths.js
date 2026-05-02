import os from 'node:os';
import path from 'node:path';

export function resolvePaths(env = process.env) {
  const home = env.HOME || os.homedir();
  return {
    configDir:
      env.OH_MY_CLI_CONFIG_DIR ||
      path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'oh-my-cli'),
    stateDir:
      env.OH_MY_CLI_STATE_DIR ||
      path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'oh-my-cli'),
  };
}
