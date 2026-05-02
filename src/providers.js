const providers = [
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    envVar: 'OPENAI_API_KEY',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'OPENAI_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'OPENAI_API_KEY' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    envVar: 'ANTHROPIC_API_KEY',
    models: ['claude-sonnet-4', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'ANTHROPIC_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'ANTHROPIC_API_KEY' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    envVar: 'OPENROUTER_API_KEY',
    models: ['openai/gpt-4.1', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-pro'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'OPENROUTER_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'OPENROUTER_API_KEY' },
    ],
  },
  {
    id: 'google',
    name: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    envVar: 'GEMINI_API_KEY',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'GEMINI_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'GEMINI_API_KEY' },
    ],
  },
  {
    id: 'groq',
    name: 'Groq',
    kind: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    envVar: 'GROQ_API_KEY',
    models: ['llama-3.3-70b-versatile', 'qwen-qwq-32b'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'GROQ_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'GROQ_API_KEY' },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral',
    kind: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    envVar: 'MISTRAL_API_KEY',
    models: ['mistral-large-latest', 'codestral-latest'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'MISTRAL_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'MISTRAL_API_KEY' },
    ],
  },
  {
    id: 'xai',
    name: 'xAI',
    kind: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    envVar: 'XAI_API_KEY',
    models: ['grok-3', 'grok-3-mini'],
    authMethods: [
      { type: 'api-key', label: 'API key', envVar: 'XAI_API_KEY' },
      { type: 'env', label: 'Environment variable', envVar: 'XAI_API_KEY' },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama',
    kind: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    envVar: null,
    models: ['qwen2.5-coder', 'llama3.2', 'deepseek-coder'],
    authMethods: [{ type: 'none', label: 'Local server' }],
  },
];

export function listProviders(customProviders = []) {
  return [...providers, ...customProviders.map(normalizeCustomProvider)].map(copyProvider);
}

export function getProvider(id, customProviders = []) {
  const provider = [...providers, ...customProviders.map(normalizeCustomProvider)].find((entry) => entry.id === id);
  if (!provider) {
    throw new Error(`Unknown provider: ${id}`);
  }
  return copyProvider(provider);
}

export function resolveAuthMethod(providerId, methodType, customProviders = []) {
  const provider = getProvider(providerId, customProviders);
  const method =
    provider.authMethods.find((entry) => entry.type === methodType) ||
    (!methodType ? provider.authMethods[0] : null);

  if (!method) {
    throw new Error(`${provider.name} does not support auth method: ${methodType}`);
  }
  return { ...method };
}

export function normalizeCustomProvider(raw) {
  if (!raw.id || !/^[a-z][a-z0-9-]*$/.test(raw.id)) {
    throw new Error('Provider id must start with a lowercase letter and contain only lowercase letters, numbers, and hyphens.');
  }
  if (!raw.baseUrl) {
    throw new Error('Custom provider baseUrl is required.');
  }
  const models = Array.isArray(raw.models) ? raw.models : [raw.model].filter(Boolean);
  if (models.length === 0) {
    throw new Error('Custom provider requires at least one model.');
  }
  const envVar = raw.envVar || null;
  const deviceAuthorizationUrl = raw.deviceAuthorizationUrl || null;
  const tokenUrl = raw.tokenUrl || null;
  const clientId = raw.clientId || null;
  const scope = raw.scope || null;
  const authMethods = [];
  if (envVar) {
    authMethods.push(
      { type: 'api-key', label: 'API key', envVar },
      { type: 'env', label: 'Environment variable', envVar }
    );
  }
  if (deviceAuthorizationUrl || tokenUrl || clientId) {
    if (!deviceAuthorizationUrl || !tokenUrl || !clientId) {
      throw new Error('Custom provider device-code auth requires deviceAuthorizationUrl, tokenUrl, and clientId.');
    }
    authMethods.push({
      type: 'device-code',
      label: 'OAuth device code',
      deviceAuthorizationUrl,
      tokenUrl,
      clientId,
      scope,
    });
  }
  if (authMethods.length === 0) {
    authMethods.push({ type: 'none', label: 'No authentication' });
  }
  return {
    id: raw.id,
    name: raw.name || raw.id,
    kind: 'openai-compatible',
    baseUrl: raw.baseUrl.replace(/\/$/, ''),
    envVar,
    models,
    custom: true,
    deviceAuthorizationUrl,
    tokenUrl,
    clientId,
    scope,
    authMethods,
  };
}

function copyProvider(provider) {
  return {
    ...provider,
    models: [...provider.models],
    authMethods: [...provider.authMethods],
  };
}

export function buildProviderRequest(provider, model, prompt) {
  if (!prompt || !prompt.trim()) {
    throw new Error('Prompt is required.');
  }
  if (provider.kind === 'anthropic') {
    return {
      path: '/messages',
      body: {
        model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }],
      },
    };
  }
  if (provider.kind === 'gemini') {
    return {
      path: `/models/${model}:generateContent`,
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      },
    };
  }
  return {
    path: '/chat/completions',
    body: {
      model,
      messages: [{ role: 'user', content: prompt }],
    },
  };
}
