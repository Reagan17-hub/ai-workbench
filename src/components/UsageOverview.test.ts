import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { UsageMetric, UsagePeriod } from "@/lib/usage-analytics";
import { summarizeUsage } from "@/lib/usage-overview";
import { UsageOverview } from "./UsageOverview";
import { HomePrivacy } from "./HomePrivacy";

function overview(
  samples: (number | null)[],
  hidden = false,
  options: { initialPeriod?: UsagePeriod; initialTrendMetric?: UsageMetric } = {},
) {
  const date = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
  const days = samples.flatMap((value, i) => value === null ? [] : [{
    date: date(i + 1), currency: "USD", actualCost: value * 100_000_000,
    requests: value, tokens: value * 100, sampledAt: `${date(i + 1)}T12:00:00Z`,
    modelsCurrent: true, modelsCheckedOn: date(i + 1), models: [],
  }]);
  const usage = summarizeUsage(date(samples.length), [{ id: 1, name: "Relay", createdDate: date(1), days }]);
  return renderToStaticMarkup(createElement(HomePrivacy, { value: hidden },
    createElement(UsageOverview, { usage, resources: null, billing: null, alerts: [], ...options })));
}

it("distinguishes a missing date from a reported zero in the trend", () => {
  const markup = overview([3, null, 0, 2]);
  expect(markup).toContain("2026-12-02 · 无数据");
  expect(markup).toContain("2026-12-03 · 0 Tokens");
  expect(markup).not.toMatch(/NaN|Infinity/);
  expect(overview([0, 0])).not.toMatch(/NaN|Infinity/);
});

it("removes the spending sparkline along with the cost when privacy is enabled", () => {
  const visible = overview([2, 3]);
  const hidden = overview([2, 3], true);
  expect(visible).toContain("USD 5.00");
  expect(hidden).not.toContain("USD 5.00");
  expect(visible.match(/<linearGradient/g)).toHaveLength(4);
  expect(hidden.match(/<linearGradient/g)).toHaveLength(3);
});

it("calculates the daily mean from reported dates, including zero but excluding gaps", () => {
  const markup = overview([3, null, 0, 6]);
  expect(markup).toContain("3 / 4 天");
  expect(markup).toContain("<dd>300</dd>");
  expect(markup).toContain("<dd>12/04</dd>");
});

it("formats low-frequency daily average requests with decimals while keeping true zero and totals intact", () => {
  const sparse = overview([0, 0, 0, 0, 0, 0, 1], false, { initialTrendMetric: "requests" });
  expect(sparse).toContain("7 / 7 天");
  expect(sparse).toContain("<dd>0.14 次</dd>");
  expect(sparse).toContain(">1 次</span>");
  expect(sparse).not.toContain(">1.00 次</span>");

  const withGap = overview([0, null, 0, 0, 0, 0, 1], false, { initialTrendMetric: "requests" });
  expect(withGap).toContain("6 / 7 天");
  expect(withGap).toContain("<dd>0.17 次</dd>");
  expect(withGap).toContain(">1 次</span>");

  const allZero = overview([0, 0, 0, 0, 0, 0, 0], false, { initialTrendMetric: "requests" });
  expect(allZero).toContain("7 / 7 天");
  expect(allZero).toContain("<dd>0 次</dd>");
  expect(allZero).not.toContain("<dd>0.00");
  expect(allZero).toContain(">0 次</span>");
});

it("labels leaders with the active period scope when today view shows a 7-day trend", () => {
  const mkDay = (date: string, model: string, tokens: number) => ({
    date,
    currency: "USD",
    actualCost: null,
    requests: 1,
    tokens,
    sampledAt: `${date}T12:00:00Z`,
    modelsCurrent: true,
    modelsCheckedOn: date,
    models: [{
      model,
      currency: "USD",
      actualCost: null,
      requests: 1,
      tokens,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
    }],
  });
  const usage = summarizeUsage("2026-12-10", [
    { id: 1, name: "Source A", createdDate: "2026-12-01", days: [mkDay("2026-12-09", "model-a", 900)] },
    { id: 2, name: "Source B", createdDate: "2026-12-01", days: [mkDay("2026-12-10", "model-b", 10)] },
  ]);
  const dayMarkup = renderToStaticMarkup(createElement(HomePrivacy, { value: false },
    createElement(UsageOverview, { usage, resources: null, billing: null, alerts: [], initialPeriod: "day" })));

  expect(dayMarkup).toContain("最近 7 天用量趋势");
  expect(dayMarkup).toContain("900 Tokens");
  expect(dayMarkup).toContain("<dt>今日用量最高来源</dt>");
  expect(dayMarkup).toContain("<dt>今日用量最高模型</dt>");
  expect(dayMarkup).toContain("<span>Source B</span><small>10 Tokens</small>");
  expect(dayMarkup).toContain("<span>model-b</span><small>10 Tokens</small>");
  expect(dayMarkup).not.toContain("<dt>用量最高来源</dt>");
  expect(dayMarkup).not.toContain("<dt>用量最高模型</dt>");

  const weekMarkup = renderToStaticMarkup(createElement(HomePrivacy, { value: false },
    createElement(UsageOverview, { usage, resources: null, billing: null, alerts: [], initialPeriod: "week" })));
  expect(weekMarkup).toContain("<dt>本周用量最高来源</dt>");
  expect(weekMarkup).toContain("<dt>本周用量最高模型</dt>");
  expect(weekMarkup).toContain("<span>Source A</span><small>900 Tokens</small>");
  expect(weekMarkup).toContain("<span>model-a</span><small>900 Tokens</small>");

  const yesterdayOnly = summarizeUsage("2026-12-10", [
    { id: 1, name: "Source A", createdDate: "2026-12-01", days: [mkDay("2026-12-09", "model-a", 900)] },
  ]);
  const emptyTodayMarkup = renderToStaticMarkup(createElement(HomePrivacy, { value: false },
    createElement(UsageOverview, { usage: yesterdayOnly, resources: null, billing: null, alerts: [], initialPeriod: "day" })));
  expect(emptyTodayMarkup).toContain("900 Tokens");
  expect(emptyTodayMarkup).not.toContain("用量最高来源");
  expect(emptyTodayMarkup).not.toContain("用量最高模型");
});
