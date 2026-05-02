import path from 'node:path';

import { getProvider, resolveAuthMethod } from './providers.js';
import { readJson, writeJson } from './store.js';

export function createAuthStore({
  configDir,
  env = process.env,
  fetchImpl = fetch,
  providerResolver = getProvider,
  authMethodResolver = resolveAuthMethod,
}) {
  const file = path.join(configDir, 'auth.json');

  return {
    async login(providerId, options = {}) {
      const provider = await providerResolver(providerId);
      const method = await authMethodResolver(providerId, options.method);
      const auth = await readJson(file, { providers: {} });

      if (method.type === 'none') {
        auth.providers[provider.id] = {
          type: 'none',
          label: 'local',
          updatedAt: new Date().toISOString(),
        };
      } else if (method.type === 'env') {
        auth.providers[provider.id] = {
          type: 'env',
          envVar: method.envVar,
          updatedAt: new Date().toISOString(),
        };
      } else if (method.type === 'api-key') {
        const token = options.token || env[method.envVar];
        if (!token) {
          throw new Error(`Missing API key. Pass --token or set ${method.envVar}.`);
        }
        auth.providers[provider.id] = {
          type: 'api-key',
          token,
          updatedAt: new Date().toISOString(),
        };
      } else if (method.type === 'device-code') {
        const device = method.deviceAuthorizationUrl
          ? await requestDeviceCode({ method, fetchImpl })
          : {
              userCode: createDeviceCode(provider.id),
              verificationUrl: method.verificationUrl,
            };
        auth.providers[provider.id] = {
          type: 'device-code',
          status: 'pending',
          userCode: device.userCode,
          deviceCode: device.deviceCode,
          verificationUrl: device.verificationUrl,
          verificationUrlComplete: device.verificationUrlComplete,
          expiresAt: device.expiresIn ? new Date(Date.now() + device.expiresIn * 1000).toISOString() : undefined,
          interval: device.interval,
          tokenUrl: method.tokenUrl,
          clientId: method.clientId,
          updatedAt: new Date().toISOString(),
        };
      }

      await writeJson(file, auth);
      return this.status(provider.id);
    },

    async logout(providerId) {
      const auth = await readJson(file, { providers: {} });
      if (providerId) {
        delete auth.providers[providerId];
      } else {
        auth.providers = {};
      }
      await writeJson(file, auth);
    },

    async completeDeviceCode(providerId, options = {}) {
      const provider = await providerResolver(providerId);
      const auth = await readJson(file, { providers: {} });
      const entry = auth.providers[provider.id];

      if (!entry || entry.type !== 'device-code') {
        throw new Error(`No pending device-code login for ${provider.name}. Run auth login ${provider.id} --method device-code first.`);
      }
      const token = options.token || (await exchangeDeviceCode({ entry, fetchImpl }));

      auth.providers[provider.id] = {
        ...entry,
        status: 'complete',
        token,
        completedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await writeJson(file, auth);
      return this.status(provider.id);
    },

    async pollDeviceCode(providerId, options = {}) {
      const provider = await providerResolver(providerId);
      const startedAt = Date.now();
      const timeoutMs = Number(options.timeoutMs ?? 120_000);
      let intervalMs = Number(options.intervalMs ?? 0);

      while (Date.now() - startedAt <= timeoutMs) {
        try {
          return await this.completeDeviceCode(provider.id);
        } catch (error) {
          if (error.code === 'authorization_pending') {
            await sleep(intervalMs);
            continue;
          }
          if (error.code === 'slow_down') {
            intervalMs += 5_000;
            await sleep(intervalMs);
            continue;
          }
          throw error;
        }
      }
      throw new Error(`Timed out waiting for device-code authorization for ${provider.name}.`);
    },

    async status(providerId) {
      const auth = await readJson(file, { providers: {} });
      const entries = Object.entries(auth.providers).map(([id, value]) => sanitizeAuth(id, value, env));
      if (providerId) {
        const entry = entries.find((item) => item.provider === providerId);
        return entry || { provider: providerId, authenticated: false };
      }
      return entries;
    },

    async credential(providerId) {
      const provider = await providerResolver(providerId);
      const auth = await readJson(file, { providers: {} });
      const entry = auth.providers[providerId];
      if (!entry) {
        return provider.envVar ? env[provider.envVar] : null;
      }
      if (entry.type === 'api-key') {
        return entry.token;
      }
      if (entry.type === 'env') {
        return env[entry.envVar];
      }
      if (entry.type === 'device-code' && entry.status === 'complete') {
        return entry.token;
      }
      return null;
    },
  };
}

function sanitizeAuth(provider, entry, env) {
  const authenticated =
    entry.type === 'none' ||
    entry.type === 'api-key' ||
    (entry.type === 'env' && Boolean(env[entry.envVar])) ||
    (entry.type === 'device-code' && entry.status === 'complete');
  return {
    provider,
    authenticated,
    type: entry.type,
    envVar: entry.envVar,
    status: entry.status,
    verificationUrl: entry.verificationUrl,
    userCode: entry.userCode,
    verificationUrlComplete: entry.verificationUrlComplete,
    expiresAt: entry.expiresAt,
    interval: entry.interval,
    completedAt: entry.completedAt,
    updatedAt: entry.updatedAt,
  };
}

async function requestDeviceCode({ method, fetchImpl }) {
  const body = new URLSearchParams({
    client_id: method.clientId,
  });
  if (method.scope) {
    body.set('scope', method.scope);
  }
  const response = await fetchImpl(method.deviceAuthorizationUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body,
  });
  const payload = await parseAuthResponse(response);
  return {
    deviceCode: payload.device_code,
    userCode: payload.user_code,
    verificationUrl: payload.verification_uri || payload.verification_url,
    verificationUrlComplete: payload.verification_uri_complete || payload.verification_url_complete,
    expiresIn: payload.expires_in,
    interval: payload.interval,
  };
}

async function exchangeDeviceCode({ entry, fetchImpl }) {
  if (!entry.tokenUrl || !entry.deviceCode || !entry.clientId) {
    throw new Error('Missing device-code result token. Pass --token.');
  }
  const response = await fetchImpl(entry.tokenUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: entry.deviceCode,
      client_id: entry.clientId,
    }),
  });
  const payload = await parseAuthResponse(response);
  if (!payload.access_token) {
    throw new Error('Device-code exchange did not return an access_token.');
  }
  return payload.access_token;
}

async function parseAuthResponse(response) {
  const payload = await response.json();
  if (!response.ok) {
    const detail = payload.error_description || payload.error || JSON.stringify(payload);
    const error = new Error(`device-code auth failed: ${detail}`);
    error.code = payload.error;
    throw error;
  }
  return payload;
}

async function sleep(ms) {
  if (ms <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function createDeviceCode(providerId) {
  const raw = `${providerId}-${Date.now().toString(36)}`.toUpperCase();
  return raw.replace(/[^A-Z0-9]/g, '').slice(0, 12).padEnd(12, '0');
}
