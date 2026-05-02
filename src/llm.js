import { buildProviderRequest, getProvider } from './providers.js';
import { applySkillToPrompt } from './skills.js';
import { estimateUsageCost } from './usage.js';

export async function askModel({
  providerId,
  model,
  prompt,
  skill,
  authStore,
  usageStore,
  dryRun = false,
  fetchImpl = fetch,
  customProviders = [],
}) {
  const provider = getProvider(providerId, customProviders);
  const selectedModel = model || provider.models[0];
  const effectivePrompt = applySkillToPrompt(skill, prompt);
  const request = buildProviderRequest(provider, selectedModel, effectivePrompt);

  if (dryRun) {
    return { dryRun: true, provider: provider.id, model: selectedModel, request };
  }

  const credential = await authStore.credential(provider.id);
  if (provider.kind !== 'ollama' && !credential) {
    throw new Error(`No credential for ${provider.name}. Run auth login ${provider.id}.`);
  }

  const response = await sendRequest(provider, request, credential, fetchImpl);
  const inputTokens = response.usage?.inputTokens ?? approximateTokens(effectivePrompt);
  const outputTokens = response.usage?.outputTokens ?? approximateTokens(response.text);
  await usageStore.record({
    provider: provider.id,
    model: selectedModel,
    inputTokens,
    outputTokens,
    costUsd: estimateUsageCost(provider.id, selectedModel, inputTokens, outputTokens),
  });
  return response;
}

async function sendRequest(provider, request, credential, fetchImpl) {
  const headers = { 'content-type': 'application/json' };
  if (provider.kind === 'anthropic') {
    headers['x-api-key'] = credential;
    headers['anthropic-version'] = '2023-06-01';
  } else if (provider.kind === 'gemini') {
    headers['x-goog-api-key'] = credential;
  } else if (credential) {
    headers.authorization = `Bearer ${credential}`;
  }

  const response = await fetchImpl(`${provider.baseUrl}${request.path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(request.body),
  });

  if (!response.ok) {
    throw new Error(`${provider.name} request failed: ${response.status} ${await response.text()}`);
  }

  const payload = await response.json();
  if (provider.kind === 'anthropic') {
    return {
      provider: provider.id,
      model: request.body.model,
      text: payload.content?.map((item) => item.text).join('\n') || '',
      usage: {
        inputTokens: payload.usage?.input_tokens,
        outputTokens: payload.usage?.output_tokens,
      },
      raw: payload,
    };
  }

  if (provider.kind === 'gemini') {
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text).join('\n') || '';
    return {
      provider: provider.id,
      model: request.path.match(/\/models\/([^:]+)/)?.[1],
      text,
      usage: {
        inputTokens: payload.usageMetadata?.promptTokenCount,
        outputTokens: payload.usageMetadata?.candidatesTokenCount,
      },
      raw: payload,
    };
  }

  return {
    provider: provider.id,
    model: request.body.model,
    text: payload.choices?.[0]?.message?.content || '',
    usage: {
      inputTokens: payload.usage?.prompt_tokens,
      outputTokens: payload.usage?.completion_tokens,
    },
    raw: payload,
  };
}

function approximateTokens(text = '') {
  return Math.ceil(text.trim().split(/\s+/).filter(Boolean).length * 1.33);
}
