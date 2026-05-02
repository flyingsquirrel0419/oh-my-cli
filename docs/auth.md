# Authentication

oh-my-cli keeps provider credentials local under the configured config directory. Status output never prints stored tokens.

## Built-in providers

| Provider | Methods | Notes |
| --- | --- | --- |
| OpenAI | `api-key`, `env` | Uses `OPENAI_API_KEY`. OpenAI's public API docs describe API-key bearer auth. |
| Anthropic | `api-key`, `env` | Uses `ANTHROPIC_API_KEY` and sends it as `x-api-key`. |
| OpenRouter | `api-key`, `env` | Uses `OPENROUTER_API_KEY` as a bearer token. |
| Google Gemini | `api-key`, `env` | Uses `GEMINI_API_KEY`. |
| Groq | `api-key`, `env` | Uses `GROQ_API_KEY` as a bearer token. |
| Mistral | `api-key`, `env` | Uses `MISTRAL_API_KEY` as a bearer token. |
| xAI | `api-key`, `env` | Uses `XAI_API_KEY` as a bearer token. |
| Ollama | `none` | Talks to a local Ollama-compatible server. |

## OAuth Device Code

OAuth device-code login is available for custom OpenAI-compatible providers that publish OAuth device authorization and token endpoints:

```sh
oh-my-cli providers add oauthai \
  --base-url https://api.provider.test/v1 \
  --model code-pro \
  --device-authorization-url https://auth.provider.test/oauth/device/code \
  --token-url https://auth.provider.test/oauth/token \
  --client-id public-client \
  --scope "models:read chat:write"

oh-my-cli auth login oauthai --method device-code
oh-my-cli auth poll oauthai --timeout 120000
```

Built-in hosted providers do not advertise device-code login unless a public OAuth device-code flow is available for API access.

## References

- OpenAI API authentication: https://platform.openai.com/docs/api-reference/
- Anthropic Messages API examples: https://docs.anthropic.com/en/api/messages-examples
- OpenRouter authentication: https://openrouter.ai/docs/api-keys
- Gemini API authentication: https://ai.google.dev/gemini-api/docs/api-overview
- Groq API overview: https://console.groq.com/docs
- Mistral API keys: https://docs.mistral.ai/admin/security-access/api-keys
- xAI REST API overview: https://docs.x.ai/developers/api-reference
