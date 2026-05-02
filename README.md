# oh-my-cli

A compact coding CLI/TUI inspired by Codex CLI, Claude Code, and OpenCode-style provider switching.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/flyingsquirrel0419/oh-my-cli/main/install.sh | sh
```

To pin a release explicitly:

```sh
curl -fsSL https://raw.githubusercontent.com/flyingsquirrel0419/oh-my-cli/main/install.sh | OH_MY_CLI_VERSION=0.1.0 sh
```

For a local release artifact:

```sh
npm run pack:release
OH_MY_CLI_SHA256="$(awk '{print $1}' dist/oh-my-cli-0.1.0.tar.gz.sha256)" \
  OH_MY_CLI_REPO_URL="file://$PWD/dist/oh-my-cli-0.1.0.tar.gz" sh install.sh
```

For local development:

```sh
npm test
npm run pack:release
node bin/oh-my-cli.js
```

Release packaging is documented in [docs/release.md](docs/release.md). Provider login behavior is documented in [docs/auth.md](docs/auth.md).

## Commands

- `oh-my-cli` opens the keyboard TUI dashboard.
- `oh-my-cli init --provider openai --skill marathon --auth env` configures first-run defaults.
- `oh-my-cli providers` lists OpenAI, Anthropic, OpenRouter, Gemini, Groq, Mistral, xAI, and Ollama.
- `oh-my-cli providers add localai --base-url http://localhost:8080/v1 --model code-large --env-var LOCALAI_API_KEY` adds a custom OpenAI-compatible provider.
- `oh-my-cli providers add oauthai --base-url https://api.provider.test/v1 --model code-pro --device-authorization-url https://auth.provider.test/device --token-url https://auth.provider.test/token --client-id public-client --scope "models:read chat:write"` adds a custom provider with OAuth device-code login.
- `oh-my-cli skills` lists `squirrel` and `marathon` coding presets.
- `oh-my-cli context` summarizes the current workspace for repo-aware coding prompts.
- `oh-my-cli config set provider openai model gpt-4.1 skill marathon` stores defaults for repeated use.
- `oh-my-cli config profile save gemini-fast provider google model gemini-2.5-flash skill marathon` saves a named default set.
- `oh-my-cli config profile use gemini-fast` switches provider, model, and skill defaults together.
- `oh-my-cli auth login <provider> --method api-key --token ...` stores a local credential.
- Built-in hosted providers support API key and environment-variable auth; Ollama supports local unauthenticated use.
- `oh-my-cli auth login oauthai --method device-code` starts OAuth device-code login when a custom provider was configured with device and token URLs.
- `oh-my-cli auth complete oauthai` exchanges an approved OAuth device code for an access token.
- `oh-my-cli auth poll oauthai --timeout 120000` waits for an OAuth device-code login to be approved and then stores the access token.
- `oh-my-cli ask "prompt" --provider openai --model gpt-4.1 --skill marathon --context` sends a repo-aware chat request and records usage.
- `oh-my-cli ask "follow up" --session <id>` continues from a previous recorded coding session.
- `oh-my-cli plan "add provider tests"` creates a marathon, repo-aware implementation plan.
- `oh-my-cli review` creates a squirrel, repo-aware code review prompt.
- `oh-my-cli run test` executes a project script and records the result in sessions.
- `oh-my-cli usage` shows local request/token/cost totals.
- `oh-my-cli usage report` shows daily/model breakdowns and `usage export --format csv` exports rows for spreadsheets.
- Known model usage gets an estimated USD cost when providers return tokens but no cost.
- `oh-my-cli usage prices` lists the model rates used for local cost estimates.
- `oh-my-cli usage budget --cost 5 --tokens 200000` checks whether local usage is still inside configured limits.
- `oh-my-cli sessions list` shows recent successful coding requests and `sessions show <id>` opens one.
- `oh-my-cli doctor` checks storage paths, Node.js, and environment credentials.

## Storage

- Config and auth: `$XDG_CONFIG_HOME/oh-my-cli` or `~/.config/oh-my-cli`
- Usage state: `$XDG_STATE_HOME/oh-my-cli` or `~/.local/state/oh-my-cli`

Override with `OH_MY_CLI_CONFIG_DIR` and `OH_MY_CLI_STATE_DIR`.
