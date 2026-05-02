import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildUsageBudget, buildUsageReport, createUsageStore, estimateUsageCost, exportUsageCsv, listUsagePrices } from '../src/usage.js';

test('usage store records totals by provider and model', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-usage-'));
  try {
    const store = createUsageStore({ stateDir: dir });

    await store.record({
      provider: 'openai',
      model: 'gpt-4.1',
      inputTokens: 100,
      outputTokens: 35,
      costUsd: 0.0123,
    });
    await store.record({
      provider: 'openai',
      model: 'gpt-4.1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.001,
    });
    await store.record({
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      inputTokens: 50,
      outputTokens: 25,
      costUsd: 0.02,
    });

    const summary = await store.summary();

    assert.equal(summary.totalRequests, 3);
    assert.equal(summary.totalInputTokens, 160);
    assert.equal(summary.totalOutputTokens, 65);
    assert.equal(summary.totalTokens, 225);
    assert.equal(summary.providers.openai.requests, 2);
    assert.equal(summary.providers.openai.models['gpt-4.1'].totalTokens, 150);
    assert.equal(summary.providers.anthropic.costUsd, 0.02);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('usage store estimates cost from known model token prices when cost is omitted', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-usage-cost-'));
  try {
    const store = createUsageStore({ stateDir: dir });

    await store.record({
      provider: 'openai',
      model: 'gpt-4.1',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    });

    const summary = await store.summary();
    assert.equal(summary.costUsd, 10);
    assert.equal(estimateUsageCost('openai', 'gpt-4.1', 1_000_000, 1_000_000), 10);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('usage price table can be listed for transparent cost estimates', () => {
  const prices = listUsagePrices();
  const gpt41 = prices.find((price) => price.provider === 'openai' && price.model === 'gpt-4.1');

  assert.equal(gpt41.inputPerMillion, 2);
  assert.equal(gpt41.outputPerMillion, 8);
  assert.ok(prices.length >= 8);
});

test('usage report and csv export expose daily and model breakdowns', () => {
  const events = [
    {
      ts: '2026-05-01T01:00:00.000Z',
      provider: 'openai',
      model: 'gpt-4.1',
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.01,
    },
    {
      ts: '2026-05-01T02:00:00.000Z',
      provider: 'openai',
      model: 'gpt-4.1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.002,
    },
    {
      ts: '2026-05-02T01:00:00.000Z',
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      inputTokens: 7,
      outputTokens: 3,
      costUsd: 0.003,
    },
  ];

  const report = buildUsageReport(events);
  assert.equal(report.days['2026-05-01'].requests, 2);
  assert.equal(report.days['2026-05-01'].totalTokens, 165);
  assert.equal(report.models['openai/gpt-4.1'].costUsd, 0.012);
  assert.equal(report.models['anthropic/claude-sonnet-4'].totalTokens, 10);

  const csv = exportUsageCsv(events);
  assert.match(csv, /^ts,provider,model,inputTokens,outputTokens,totalTokens,costUsd\n/);
  assert.match(csv, /2026-05-01T01:00:00.000Z,openai,gpt-4.1,100,50,150,0.01/);
});

test('usage budget reports remaining cost and token allowance', () => {
  const budget = buildUsageBudget(
    [
      {
        provider: 'openai',
        model: 'gpt-4.1',
        inputTokens: 700,
        outputTokens: 300,
        costUsd: 0.75,
      },
      {
        provider: 'anthropic',
        model: 'claude-sonnet-4',
        inputTokens: 200,
        outputTokens: 100,
        costUsd: 0.5,
      },
    ],
    { costUsd: 2, tokens: 2000 }
  );

  assert.equal(budget.ok, true);
  assert.equal(budget.cost.limit, 2);
  assert.equal(budget.cost.used, 1.25);
  assert.equal(budget.cost.remaining, 0.75);
  assert.equal(budget.cost.percentUsed, 62.5);
  assert.equal(budget.tokens.limit, 2000);
  assert.equal(budget.tokens.used, 1300);
  assert.equal(budget.tokens.remaining, 700);
  assert.equal(budget.tokens.percentUsed, 65);
});
