import assert from 'node:assert/strict';
import test from 'node:test';

import { askModel } from '../src/llm.js';

test('Gemini requests send API key in the documented x-goog-api-key header', async () => {
  const calls = [];
  const response = await askModel({
    providerId: 'google',
    model: 'gemini-2.5-flash',
    prompt: 'hello',
    authStore: {
      credential: async () => 'gemini-test-key',
    },
    usageStore: {
      record: async () => {},
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'hi' }] } }],
          usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
        }),
      };
    },
  });

  assert.equal(response.text, 'hi');
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'gemini-test-key');
});
