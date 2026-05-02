import path from 'node:path';

import { getProvider, listProviders, normalizeCustomProvider } from './providers.js';
import { getSkill } from './skills.js';
import { readJson, writeJson } from './store.js';

const defaultConfig = {
  defaults: {
    provider: 'openai',
    model: null,
    skill: null,
  },
  providers: [],
  profiles: [],
};

export function createConfigStore({ configDir }) {
  const file = path.join(configDir, 'config.json');

  return {
    async get() {
      return normalizeConfig(await readJson(file, defaultConfig));
    },

    async set(values) {
      const config = await this.get();
      const next = normalizeConfig({
        ...config,
        defaults: {
          ...config.defaults,
          ...values,
        },
      });
      await writeJson(file, next);
      return next;
    },

    async addProvider(provider) {
      const config = await this.get();
      const normalized = normalizeCustomProvider(provider);
      if (listProviders().some((entry) => entry.id === normalized.id)) {
        throw new Error(`Built-in provider already exists: ${normalized.id}`);
      }
      const providers = [
        ...config.providers.filter((entry) => entry.id !== normalized.id),
        normalized,
      ].sort((a, b) => a.id.localeCompare(b.id));
      const next = normalizeConfig({ ...config, providers });
      await writeJson(file, next);
      return normalized;
    },

    async removeProvider(id) {
      const config = await this.get();
      const providers = config.providers.filter((entry) => entry.id !== id);
      const defaults =
        config.defaults.provider === id
          ? { ...config.defaults, provider: defaultConfig.defaults.provider, model: null }
          : config.defaults;
      const next = normalizeConfig({ ...config, defaults, providers });
      await writeJson(file, next);
      return next;
    },

    async saveProfile(name, values) {
      const config = await this.get();
      const profile = normalizeProfile({ name, ...values }, config.providers);
      const profiles = [
        ...config.profiles.filter((entry) => entry.name !== name),
        profile,
      ].sort((a, b) => a.name.localeCompare(b.name));
      const next = normalizeConfig({ ...config, profiles });
      await writeJson(file, next);
      return profile;
    },

    async listProfiles() {
      return (await this.get()).profiles;
    },

    async useProfile(name) {
      const config = await this.get();
      const profile = config.profiles.find((entry) => entry.name === name);
      if (!profile) {
        throw new Error(`Unknown config profile: ${name}`);
      }
      const next = normalizeConfig({
        ...config,
        defaults: {
          provider: profile.provider,
          model: profile.model,
          skill: profile.skill,
        },
      });
      await writeJson(file, next);
      return next;
    },

    async removeProfile(name) {
      const config = await this.get();
      const next = normalizeConfig({
        ...config,
        profiles: config.profiles.filter((entry) => entry.name !== name),
      });
      await writeJson(file, next);
      return next.profiles;
    },

    async reset() {
      await writeJson(file, defaultConfig);
      return this.get();
    },
  };
}

function normalizeConfig(config) {
  const customProviders = (config.providers || []).map(normalizeCustomProvider);
  const defaults = { ...defaultConfig.defaults, ...(config.defaults || {}) };
  const provider = getProvider(defaults.provider, customProviders);
  if (defaults.model && !provider.models.includes(defaults.model)) {
    throw new Error(`${provider.name} does not include model preset: ${defaults.model}`);
  }
  if (defaults.skill) {
    getSkill(defaults.skill);
  }
  const profiles = (config.profiles || []).map((profile) => normalizeProfile(profile, customProviders));
  return { defaults, providers: customProviders, profiles };
}

function normalizeProfile(profile, customProviders) {
  if (!profile.name || !/^[a-zA-Z0-9._-]+$/.test(profile.name)) {
    throw new Error('Profile name must contain only letters, numbers, dots, underscores, or hyphens.');
  }
  const provider = getProvider(profile.provider, customProviders);
  if (profile.model && !provider.models.includes(profile.model)) {
    throw new Error(`${provider.name} does not include model preset: ${profile.model}`);
  }
  if (profile.skill) {
    getSkill(profile.skill);
  }
  return {
    name: profile.name,
    provider: profile.provider,
    model: profile.model || null,
    skill: profile.skill || null,
  };
}
