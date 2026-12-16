import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CodexQuota } from "@/components/CodexQuota";
import { quotaReportSchema, type QuotaReport } from "./codex-connector";
import { codexWeek } from "./codex-week";

const sampledAt = "2026-12-16T07:00:00.000Z";
const now = Date.parse(sampledAt);
const resetAt = "2026-12-23T05:50:02.000Z";
function fixture(usedPercent: number | null = 2): QuotaReport {
  return {
    version: 1, mode: "local", eventId: "a1287ca8-f380-41c5-ac31-f647b508d605", sampledAt,
    quota: {
      plan: "prolite", credits: null, weeklyUsage: { requests: 300, totalTokens: 30_000_000, resetAt },
      limits: [{ id: "codex", primary: { usedPercent, durationMinutes: 10080, resetAt }, secondary: null }],
    },
  };
}
const render = (report: QuotaReport) => renderToStaticMarkup(createElement(CodexQuota, { report, now, detail: true }));

it("shows the main weekly window by duration and never invents a short window", () => {
  const report = quotaReportSchema.parse(fixture());
  const detail = render(report);
  expect(detail).toContain("Pro Lite");
  expect(detail).toContain("98%");
  expect(detail).toContain("早期粗估");
  expect(detail).not.toContain("5 小时额度");
  const week = codexWeek(report, now);
  expect(week.start).toBe(Date.parse("2026-12-16T05:50:02.000Z"));
  expect(week.daily).toBeCloseTo(14.1, 1);
  expect(week.estimate).toEqual({ requests: 15000, tokens: 1_500_000_000, early: true });
  const group = report.quota.limits[0];
  group.secondary = group.primary;
  group.primary = { durationMinutes: 300, usedPercent: 99, resetAt: null };
  expect(render(report)).toContain("5 小时额度");
  expect(codexWeek(report, now).remaining).toBe(98);
});

it("avoids stale, expired, unmatched or insufficient samples", () => {
  for (const used of [null, 0, 1, 100]) expect(codexWeek(fixture(used), now).estimate).toBeNull();
  const report = fixture(30);
  expect(codexWeek(report, now + 86_400_000)).toMatchObject({ stale: true, remaining: null, estimate: null, usage: null });
  expect(codexWeek(report, Date.parse(resetAt))).toMatchObject({ expired: true, estimate: null, daily: null });
  report.quota.weeklyUsage!.requests = 9;
  expect(codexWeek(report, now).estimate).toBeNull();
  report.quota.weeklyUsage!.resetAt = sampledAt;
  expect(codexWeek(report, now).usage).toBeNull();
  report.quota.limits[0].id = "other";
  expect(codexWeek(report, now).week).toBeUndefined();
  expect(render(report)).toContain("未返回周窗口");
});

it("supports older reports without treating daily usage as weekly or accepting private fields", () => {
  const report = fixture();
  report.quota.plan = null;
  delete report.quota.weeklyUsage;
  expect(codexWeek(quotaReportSchema.parse(report), now).estimate).toBeNull();
  expect(render(report)).toContain("缺少同一周期");
  const quota = fixture().quota;
  expect(quotaReportSchema.safeParse({ ...report, quota: { ...quota, weeklyUsage: { ...quota.weeklyUsage, email: "bad" } } }).success).toBe(false);
  expect(quotaReportSchema.safeParse({ ...report, quota: { ...quota, plan: "unknown" } }).success).toBe(false);
});
