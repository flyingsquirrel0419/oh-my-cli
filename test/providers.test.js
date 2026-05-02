import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildProviderRequest,
  getProvider,
  listProviders,
  normalizeCustomProvider,
  resolveAuthMethod,
} from '../src/providers.js';

test('provider registry exposes multiple coding model providers with auth choices', () => {
  const providers = listProviders();
  const ids = providers.map((provider) => provider.id);

  assert.ok(ids.includes('openai'));
  assert.ok(ids.includes('anthropic'));
  assert.ok(ids.includes('openrouter'));
  assert.ok(ids.includes('ollama'));
  assert.ok(providers.length >= 6);

  const openai = getProvider('openai');
  assert.equal(openai.name, 'OpenAI');
  assert.ok(openai.authMethods.some((method) => method.type === 'api-key'));
  assert.ok(openai.authMethods.some((method) => method.type === 'env'));
  assert.equal(openai.authMethods.some((method) => method.type === 'device-code'), false);
});

test('auth method resolution accepts provider defaults and rejects unsupported methods', () => {
  assert.equal(resolveAuthMethod('anthropic').type, 'api-key');
  assert.throws(
    () => resolveAuthMethod('openai', 'device-code'),
    /does not support auth method/
  );
  assert.throws(
    () => resolveAuthMethod('ollama', 'device-code'),
    /does not support auth method/
  );
});

test('provider request builder uses native request shapes where needed', () => {
  const gemini = buildProviderRequest(getProvider('google'), 'gemini-2.5-flash', 'hello');
  assert.equal(gemini.path, '/models/gemini-2.5-flash:generateContent');
  assert.equal(gemini.body.contents[0].parts[0].text, 'hello');

  const openai = buildProviderRequest(getProvider('openai'), 'gpt-4.1', 'hello');
  assert.equal(openai.path, '/chat/completions');
  assert.equal(openai.body.messages[0].content, 'hello');
});

test('custom providers can expose oauth device-code login metadata', () => {
  const provider = normalizeCustomProvider({
    id: 'oauthai',
    baseUrl: 'https://oauthai.example/v1',
    model: 'code-pro',
    deviceAuthorizationUrl: 'https://oauthai.example/oauth/device/code',
    tokenUrl: 'https://oauthai.example/oauth/token',
    clientId: 'public-client',
    scope: 'models:read chat:write',
  });

  const deviceMethod = provider.authMethods.find((method) => method.type === 'device-code');
  assert.equal(deviceMethod.deviceAuthorizationUrl, 'https://oauthai.example/oauth/device/code');
  assert.equal(deviceMethod.tokenUrl, 'https://oauthai.example/oauth/token');
  assert.equal(deviceMethod.clientId, 'public-client');
  assert.equal(deviceMethod.scope, 'models:read chat:write');
});
