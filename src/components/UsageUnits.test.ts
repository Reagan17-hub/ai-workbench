import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CodexModelUsage } from "./CodexModelUsage";
import { DshSnapshot } from "./DshSnapshot";
import { PiSnapshot } from "./PiSnapshot";
import { WorkbuddySnapshot } from "./WorkbuddySnapshot";

const today = "2026-12-16";
const sampledAt = today + "T04:00:00.000Z";
const now = Date.parse(sampledAt);

it("summarizes the eight Beijing dates before rounding the Codex model counts", () => {
  const days = [
    ["2026-12-09", 6_734_600, 63],
    ["2026-12-14", 73_960_324, 657],
    ["2026-12-15", 11_788_468, 122],
    [today, 302_423, 9],
  ] as const;
  const html = renderToStaticMarkup(createElement(CodexModelUsage, {
    today, days: days.map(([date, tokens, requests], i) => ({
      date, sampledAt, tokens, requests, currency: null, actualCost: null, modelsCurrent: true,
      modelsCheckedOn: date, models: [{ model: i <= 1 ? "first" : String(i), tokens, requests,
        inputTokens: tokens, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, currency: null, actualCost: null }],
    })),
  }));
  expect(html).toContain("3 个模型");
  expect(html).toContain("851 次响应");
  expect(html).toContain('title="92,785,815 Token">9278.6万 Token');
  expect(html).toContain("8069.5万 Token");
});

it("uses the same units on local connector cards and their detail pages", () => {
  const report = { version: 1, mode: "local", deviceId: "device", sampledAt, eventId: "fixture" } as const;
  const row = { date: today, model: "model", requests: 12_000, totalTokens: 230_000_000, cachedInputTokens: 0, outputTokens: 0 };
  const providerRow = { ...row, provider: "test", uncachedInputTokens: row.totalTokens, cacheWriteTokens: 0 };
  const summary = { windowDays: 8, sessionsScanned: 1, sessionsIncluded: 1, sessionsIgnored: 0, allowedProviders: [], ignoredProviders: [] };
  for (const compact of [true, false]) {
    const cards = [
      createElement(WorkbuddySnapshot, { now, compact, report: { ...report,
        quota: { windowDays: 8, creditsWindow: null, creditsToday: null, contextTokens: null, contextWindow: null, planLabel: null },
        usage: [{ ...row, inputTokens: row.totalTokens, reasoningOutputTokens: 0, credits: null }] } }),
      createElement(DshSnapshot, { now, compact, report: { ...report,
        summary: { ...summary, estimatedCostWindowCny: null, estimatedCostTodayCny: null },
        usage: [{ ...providerRow, estimatedCostCny: null }] } }),
      createElement(PiSnapshot, { now, compact, report: { ...report,
        summary: { ...summary, estimatedCostWindowUsd: null, estimatedCostTodayUsd: null },
        usage: [{ ...providerRow, estimatedCostUsd: null }] } }),
    ];
    for (const card of cards) {
      const html = renderToStaticMarkup(card);
      expect(html).toContain("2.3亿");
      expect(html).toContain("1.2万 次");
    }
  }
});
