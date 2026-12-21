import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { summarizeUsage } from "@/lib/usage-overview";
import { UsageOverview } from "./UsageOverview";
import { HomePrivacy } from "./HomePrivacy";

function overview(samples: (number | null)[], hidden = false) {
  const date = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
  const days = samples.flatMap((value, i) => value === null ? [] : [{
    date: date(i + 1), currency: "USD", actualCost: value * 100_000_000,
    requests: value, tokens: value * 100, sampledAt: `${date(i + 1)}T12:00:00Z`,
    modelsCurrent: true, modelsCheckedOn: date(i + 1), models: [],
  }]);
  const usage = summarizeUsage(date(samples.length), [{ id: 1, name: "Relay", createdDate: date(1), days }]);
  return renderToStaticMarkup(createElement(HomePrivacy, { value: hidden },
    createElement(UsageOverview, { usage, resources: null, billing: null, alerts: [] })));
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
