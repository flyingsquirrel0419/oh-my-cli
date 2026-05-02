import { appendFile, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const priceTable = {
  'openai/gpt-4.1': { inputPerMillion: 2, outputPerMillion: 8 },
  'openai/gpt-4.1-mini': { inputPerMillion: 0.4, outputPerMillion: 1.6 },
  'openai/o4-mini': { inputPerMillion: 1.1, outputPerMillion: 4.4 },
  'anthropic/claude-sonnet-4': { inputPerMillion: 3, outputPerMillion: 15 },
  'anthropic/claude-3-7-sonnet-latest': { inputPerMillion: 3, outputPerMillion: 15 },
  'anthropic/claude-3-5-haiku-latest': { inputPerMillion: 0.8, outputPerMillion: 4 },
  'google/gemini-2.5-pro': { inputPerMillion: 1.25, outputPerMillion: 10 },
  'google/gemini-2.5-flash': { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  'mistral/mistral-large-latest': { inputPerMillion: 2, outputPerMillion: 6 },
  'mistral/codestral-latest': { inputPerMillion: 0.2, outputPerMillion: 0.6 },
};

export function createUsageStore({ stateDir }) {
  const file = path.join(stateDir, 'usage.jsonl');

  return {
    async record(event) {
      const normalized = normalizeEvent(event);
      await mkdir(stateDir, { recursive: true });
      await appendFile(file, `${JSON.stringify(normalized)}\n`, 'utf8');
      return normalized;
    },

    async events() {
      try {
        const content = await readFile(file, 'utf8');
        return content
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line));
      } catch (error) {
        if (error.code === 'ENOENT') {
          return [];
        }
        throw error;
      }
    },

    async summary() {
      return summarizeUsage(await this.events());
    },

    async report() {
      return buildUsageReport(await this.events());
    },

    async reset() {
      await rm(file, { force: true });
    },
  };
}

export function summarizeUsage(events) {
  const summary = {
    totalRequests: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    providers: {},
  };

  for (const event of events) {
    const inputTokens = Number(event.inputTokens || 0);
    const outputTokens = Number(event.outputTokens || 0);
    const costUsd = Number(event.costUsd || 0);
    const provider = event.provider || 'unknown';
    const model = event.model || 'unknown';

    summary.totalRequests += 1;
    summary.totalInputTokens += inputTokens;
    summary.totalOutputTokens += outputTokens;
    summary.totalTokens += inputTokens + outputTokens;
    summary.costUsd = roundMoney(summary.costUsd + costUsd);

    summary.providers[provider] ||= {
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      models: {},
    };
    const providerSummary = summary.providers[provider];
    providerSummary.requests += 1;
    providerSummary.inputTokens += inputTokens;
    providerSummary.outputTokens += outputTokens;
    providerSummary.totalTokens += inputTokens + outputTokens;
    providerSummary.costUsd = roundMoney(providerSummary.costUsd + costUsd);

    providerSummary.models[model] ||= {
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costUsd: 0,
    };
    const modelSummary = providerSummary.models[model];
    modelSummary.requests += 1;
    modelSummary.inputTokens += inputTokens;
    modelSummary.outputTokens += outputTokens;
    modelSummary.totalTokens += inputTokens + outputTokens;
    modelSummary.costUsd = roundMoney(modelSummary.costUsd + costUsd);
  }

  return summary;
}

export function buildUsageReport(events) {
  const report = {
    summary: summarizeUsage(events),
    days: {},
    models: {},
  };

  for (const event of events) {
    const inputTokens = Number(event.inputTokens || 0);
    const outputTokens = Number(event.outputTokens || 0);
    const totalTokens = inputTokens + outputTokens;
    const costUsd = Number(event.costUsd || 0);
    const day = String(event.ts || '').slice(0, 10) || 'unknown';
    const modelKey = `${event.provider || 'unknown'}/${event.model || 'unknown'}`;

    report.days[day] ||= emptyBucket();
    addToBucket(report.days[day], inputTokens, outputTokens, costUsd);

    report.models[modelKey] ||= emptyBucket();
    report.models[modelKey].provider = event.provider || 'unknown';
    report.models[modelKey].model = event.model || 'unknown';
    addToBucket(report.models[modelKey], inputTokens, outputTokens, costUsd);
  }

  return report;
}

export function buildUsageBudget(events, limits = {}) {
  const summary = summarizeUsage(events);
  const costLimit = Number(limits.costUsd || 0);
  const tokenLimit = Number(limits.tokens || 0);
  const budget = {
    ok: true,
    summary,
    cost: buildLimitStatus(summary.costUsd, costLimit, true),
    tokens: buildLimitStatus(summary.totalTokens, tokenLimit, false),
  };
  budget.ok = budget.cost.ok && budget.tokens.ok;
  return budget;
}

export function estimateUsageCost(provider, model, inputTokens = 0, outputTokens = 0) {
  const price = priceTable[`${provider}/${model}`] || priceTable[model];
  if (!price) {
    return 0;
  }
  return roundMoney((Number(inputTokens || 0) / 1_000_000) * price.inputPerMillion + (Number(outputTokens || 0) / 1_000_000) * price.outputPerMillion);
}

export function listUsagePrices() {
  return Object.entries(priceTable)
    .map(([key, price]) => {
      const separator = key.indexOf('/');
      return {
        provider: key.slice(0, separator),
        model: key.slice(separator + 1),
        inputPerMillion: price.inputPerMillion,
        outputPerMillion: price.outputPerMillion,
      };
    })
    .sort((a, b) => `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`));
}

export function exportUsageCsv(events) {
  const rows = ['ts,provider,model,inputTokens,outputTokens,totalTokens,costUsd'];
  for (const event of events) {
    const inputTokens = Number(event.inputTokens || 0);
    const outputTokens = Number(event.outputTokens || 0);
    rows.push(
      [
        csvCell(event.ts || ''),
        csvCell(event.provider || ''),
        csvCell(event.model || ''),
        inputTokens,
        outputTokens,
        inputTokens + outputTokens,
        Number(event.costUsd || 0),
      ].join(',')
    );
  }
  return `${rows.join('\n')}\n`;
}

function normalizeEvent(event) {
  const inputTokens = Number(event.inputTokens || 0);
  const outputTokens = Number(event.outputTokens || 0);
  const costUsd =
    event.costUsd === undefined || event.costUsd === null
      ? estimateUsageCost(event.provider, event.model, inputTokens, outputTokens)
      : Number(event.costUsd || 0);
  return {
    ts: event.ts || new Date().toISOString(),
    provider: event.provider,
    model: event.model,
    inputTokens,
    outputTokens,
    costUsd: roundMoney(costUsd),
  };
}

function emptyBucket() {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
  };
}

function addToBucket(bucket, inputTokens, outputTokens, costUsd) {
  bucket.requests += 1;
  bucket.inputTokens += inputTokens;
  bucket.outputTokens += outputTokens;
  bucket.totalTokens += inputTokens + outputTokens;
  bucket.costUsd = roundMoney(bucket.costUsd + costUsd);
}

function buildLimitStatus(used, limit, money) {
  const normalizedUsed = money ? roundMoney(used) : used;
  const remaining = limit > 0 ? limit - normalizedUsed : null;
  return {
    configured: limit > 0,
    ok: limit <= 0 || normalizedUsed <= limit,
    limit: limit > 0 ? limit : null,
    used: normalizedUsed,
    remaining: remaining === null ? null : money ? roundMoney(remaining) : remaining,
    percentUsed: limit > 0 ? roundPercent((normalizedUsed / limit) * 100) : null,
  };
}

function csvCell(value) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function roundMoney(value) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function roundPercent(value) {
  return Math.round(value * 10) / 10;
}
