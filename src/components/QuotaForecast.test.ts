import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuotaForecast, type QuotaForecastProps } from "@/components/QuotaForecast";
import { accountPlanForecasts } from "@/components/ResourceCard";
import { SharedQuotaCard } from "@/components/SharedQuotaCard";
import { computeQuotaForecast, DAY_MS, WEEKLY_CYCLE } from "@/lib/quota-forecast";
import type { HomeSharedQuotaSummary } from "@/lib/shared-quota";
import type { Account } from "@/lib/types";

const HOUR_MS = 60 * 60 * 1000;
const startMs = Date.parse("2026-12-17T00:00:00+08:00");
const resetMs = startMs + 7 * DAY_MS;

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function render(props: QuotaForecastProps): string {
  return renderToStaticMarkup(createElement(QuotaForecast, props));
}

describe("QuotaForecast component", () => {
  it("renders compact and detail variants for safe (day 1) and tight statuses", () => {
    const safe = computeQuotaForecast({
      usedPercent: 10,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 8 * HOUR_MS),
      now: startMs + 8 * HOUR_MS,
      cycle: WEEKLY_CYCLE,
    });

    const compactSafe = render({ forecast: safe, variant: "compact" });
    expect(compactSafe).toContain("7天预计 70%");
    expect(compactSafe).toContain("不会超额 · 首日");
    expect(compactSafe).toContain("qf-mini");
    expect(compactSafe).toContain("qf-actual-line");
    expect(compactSafe).toContain("qf-forecast-line");
    expect(compactSafe).not.toContain("qf-danger-zone");

    const detailSafe = render({ forecast: safe, variant: "detail", windowLabel: "周额度" });
    expect(detailSafe).toContain("周额度 · 趋势预测");
    expect(detailSafe).toContain("不会超额");
    expect(detailSafe).toContain("首日推算");
    expect(detailSafe).toContain("按当前节奏（日均 10%），7 天预计用 70%，不会超额，预计结余约 30%。");
    expect(detailSafe).toContain("当前日均");
    expect(detailSafe).toContain("均匀基准");
    expect(detailSafe).toContain("采样时剩余可用");
    expect(detailSafe).toContain("qf-chart");
    expect(detailSafe).toContain('aria-label="额度使用趋势曲线（12/17 至 12/24 重置）：采样时进度 4.8%，已用 10% → 预计 70%"');
    expect(detailSafe).toContain('class="qf-legend-readout safe">已用 10% → 预计 70%</span>');
    expect(detailSafe).toContain("均匀线");
    expect(detailSafe).toContain("12/24 重置");
    expect(detailSafe).not.toContain("qf-xaxis-exceed");

    const tight = computeQuotaForecast({
      usedPercent: 54,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 4 * DAY_MS),
      now: startMs + 4 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    expect(render({ forecast: tight, variant: "compact" })).toContain("7天预计 94.5%");
    expect(render({ forecast: tight, variant: "compact" })).toContain("接近上限");
    const detailTight = render({ forecast: tight, variant: "detail" });
    expect(detailTight).toContain("接近上限");
    expect(detailTight).not.toContain("首日推算");
  });

  it("renders exceed forecasts for future exhaust dates, exhaustPassed, and shared-pool scopeLabel", () => {
    // Day 1 heavy: 20% -> 140%, exhaust at start + 5d = 12/22 00:00+08:00 (Day 5, early by 2d)
    const exceed = computeQuotaForecast({
      usedPercent: 20,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 8 * HOUR_MS),
      now: startMs + 8 * HOUR_MS,
      cycle: WEEKLY_CYCLE,
    });

    const compactExceed = render({ forecast: exceed, variant: "compact" });
    expect(compactExceed).toContain("7天预计 140%");
    expect(compactExceed).toContain("预计 12/22（第5天）超额");
    expect(compactExceed).toContain("qf-danger-zone");
    expect(compactExceed).toContain("qf-dot-exceed");

    const detailExceed = render({ forecast: exceed, variant: "detail" });
    expect(detailExceed).toContain("预计超额");
    expect(detailExceed).toContain("按当前节奏（日均 20%），7 天预计用 140%，预计 12月22日（第 5 天）超出额度，比重置提前约 2 天。");
    expect(detailExceed).toContain('class="qf-legend-readout exceed">已用 20% → 12/22 达 100%</span>');
    expect(detailExceed).toContain('class="qf-xaxis-exceed"');
    expect(detailExceed).toContain("qf-danger-zone");

    // Day 1 at 60% (exhaust day 1.67, targetX < 0.28): omits middle X-axis tick near start edge to prevent crowding
    const rapidExceed = computeQuotaForecast({
      usedPercent: 60,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + DAY_MS),
      now: startMs + DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const detailRapid = render({ forecast: rapidExceed, variant: "detail" });
    expect(detailRapid).toContain('class="qf-legend-readout exceed">已用 60% → 今天 16:00 达 100%</span>');
    expect(detailRapid).not.toContain("qf-xaxis-exceed");

    const sharedDetail = render({ forecast: exceed, variant: "detail", scopeLabel: "整池" });
    expect(sharedDetail).toContain("按整池当前节奏（日均 20%），7 天预计用 140%");

    const sharedCompact = render({ forecast: exceed, variant: "compact", scopeLabel: "整池" });
    expect(sharedCompact).toContain("整池7天预计 140%");

    // Exhaust passed: sampled day 3 at 95%, checked 6h later (after projected exhaust)
    const passed = computeQuotaForecast({
      usedPercent: 95,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 3 * DAY_MS),
      now: startMs + 3 * DAY_MS + 6 * HOUR_MS,
      cycle: WEEKLY_CYCLE,
    });
    const compactPassed = render({ forecast: passed, variant: "compact" });
    expect(compactPassed).toContain("7天预计 222%");
    expect(compactPassed).toContain("按上次快照可能已超额");
    expect(compactPassed).not.toContain("12/20");

    const detailPassed = render({ forecast: passed, variant: "detail" });
    expect(detailPassed).toContain("按上次采样节奏（日均 31.7%），7 天预计用 222%，预计用尽时间已过，建议刷新最新额度。");

    // Non-7-day explicit cycleStartAt (5-day window on WEEKLY_CYCLE) uses "本周期" instead of "7 天"
    const fiveDayStart = startMs + 2 * DAY_MS;
    const fiveDayForecast = computeQuotaForecast({
      usedPercent: 30,
      resetAt: iso(resetMs),
      cycleStartAt: iso(fiveDayStart),
      sampledAt: iso(fiveDayStart + 2 * DAY_MS),
      now: fiveDayStart + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const fiveDayDetail = render({ forecast: fiveDayForecast, variant: "detail", scopeLabel: "整池" });
    expect(fiveDayDetail).toContain("按整池当前节奏（日均 15%），本周期预计用 75%");
    expect(fiveDayDetail).not.toContain("7 天预计用");
  });

  it("handles idle and exhausted states properly in compact vs detail", () => {
    const idle = computeQuotaForecast({
      usedPercent: 0,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    expect(render({ forecast: idle, variant: "compact" })).toBe("");
    const detailIdle = render({ forecast: idle, variant: "detail" });
    expect(detailIdle).toContain("暂未消耗");
    expect(detailIdle).toContain("本周期暂未消耗");
    expect(detailIdle).toContain("qf-chart");
    expect(detailIdle).toContain("当前 0%");

    const exhausted = computeQuotaForecast({
      usedPercent: 100,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const compactExhausted = render({ forecast: exhausted, variant: "compact" });
    expect(compactExhausted).toContain("本周期已用尽");
    expect(compactExhausted).toContain("qf-danger-zone");
    const detailExhausted = render({ forecast: exhausted, variant: "detail", scopeLabel: "整池" });
    expect(detailExhausted).toContain("已用尽");
    expect(detailExhausted).toContain("整池本周期额度已用尽");
    expect(detailExhausted).toContain('class="qf-legend-readout exhausted">已用 100%</span>');

    // Near-reset sample where rounded target dot coincides with sample dot: omit target dot so current dot stays visible
    const nearReset = computeQuotaForecast({
      usedPercent: 70,
      resetAt: iso(resetMs),
      sampledAt: iso(resetMs - 60_000),
      now: resetMs - 60_000,
      cycle: WEEKLY_CYCLE,
    });
    const detailNearReset = render({ forecast: nearReset, variant: "detail" });
    expect(detailNearReset).toContain("qf-dot-current safe");
    expect(detailNearReset).not.toContain("qf-dot-target");

    // Multi-instance render in one tree: each chart gets a unique status-prefixed gradient ID matched by its fill url()
    const multiSafe = computeQuotaForecast({
      usedPercent: 10,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const multiTight = computeQuotaForecast({
      usedPercent: 54,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 4 * DAY_MS),
      now: startMs + 4 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const multiExceed = computeQuotaForecast({
      usedPercent: 40,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    });
    const multiHtml = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(QuotaForecast, { forecast: multiSafe, variant: "detail" }),
        createElement(QuotaForecast, { forecast: multiTight, variant: "detail" }),
        createElement(QuotaForecast, { forecast: multiExceed, variant: "detail" }),
      ),
    );
    const areaIds = [...multiHtml.matchAll(/linearGradient id="(qf-area-[^"]+)"/g)].map((m) => m[1]);
    expect(areaIds).toHaveLength(3);
    expect(new Set(areaIds).size).toBe(3);
    expect(areaIds.some((id) => id.startsWith("qf-area-safe-"))).toBe(true);
    expect(areaIds.some((id) => id.startsWith("qf-area-tight-"))).toBe(true);
    expect(areaIds.some((id) => id.startsWith("qf-area-exceed-"))).toBe(true);
    for (const id of areaIds) {
      expect(multiHtml).toContain(`fill="url(#${id})"`);
    }
  });

  it("extracts multi-day plan forecasts for GLM, OpenCode Go, and Codex while skipping 5h and stale/error accounts", () => {
    const sampleMs = Date.parse("2026-03-07T00:00:00+08:00");
    const baseAccount: Account = {
      id: 1,
      name: "Test",
      kind: "relay",
      adapter: "glmcoding",
      baseUrl: null,
      currency: "CNY",
      quotaPerUnit: null,
      siteTimezone: "Asia/Shanghai",
      archivedAt: null,
      createdAt: iso(sampleMs),
      credentialKind: null,
      credentialHint: null,
      capabilities: {},
      lastOkAt: iso(sampleMs),
      usage: null,
      sub2apiUsage: null,
      glmCodingUsage: null,
      codexUsage: null,
    };

    // GLM: 5h skipped, weekly (20% day 1 -> 140%), MCP (101/100 -> exhausted)
    const glmAccount: Account = {
      ...baseAccount,
      adapter: "glmcoding",
      glmCodingUsage: {
        status: "ok",
        sampledAt: iso(sampleMs),
        snapshot: {
          tier: "Pro",
          fiveHour: { usedPercent: 80, resetAt: iso(sampleMs + 3 * HOUR_MS) },
          weekly: { usedPercent: 20, resetAt: iso(sampleMs + 6 * DAY_MS + 16 * HOUR_MS) },
          mcp: { usedPercent: 100, total: 100, used: 101, remaining: 0, resetAt: "2026-04-01T00:00:00+08:00" },
        },
      },
    };
    const glmForecasts = accountPlanForecasts(glmAccount, sampleMs);
    expect(glmForecasts.map((f) => [f.key, f.forecast.status])).toEqual([
      ["glm-weekly", "exceed"],
      ["glm-mcp", "exhausted"],
    ]);

    // OpenCode Go: weeklyPercent is used%, planRemainingQuota is remaining% (70 -> 30% used over 6 days of 31d -> 155%)
    const opencodeAccount: Account = {
      ...baseAccount,
      adapter: "opencodego",
      usage: {
        accountId: 1,
        usageDate: "2026-03-07",
        consumedQuota: null,
        balanceQuota: null,
        planRemainingQuota: 70,
        planResetAt: "2026-04-01T00:00:00+08:00",
        rollingPercent: 90,
        rollingResetAt: iso(sampleMs + 3 * HOUR_MS),
        weeklyPercent: 10,
        weeklyResetAt: iso(sampleMs + 6 * DAY_MS + 16 * HOUR_MS),
        planTier: "Go",
        source: "api",
        status: "ok",
        updatedAt: iso(sampleMs),
      },
    };
    const ocForecasts = accountPlanForecasts(opencodeAccount, sampleMs);
    expect(ocForecasts.map((f) => [f.key, f.forecast.status])).toEqual([
      ["opencodego-weekly", "safe"],
      ["opencodego-monthly", "exceed"],
    ]);
    expect(ocForecasts[1].forecast.projectedEndPercent).toBeCloseTo(155, 6);

    // High-precision OpenCode Go remaining% preserves exact threshold without rounding truncation
    const day1MarMs = Date.parse("2026-03-02T00:00:00+08:00");
    const highPrecTight = accountPlanForecasts({
      ...opencodeAccount,
      usage: { ...opencodeAccount.usage!, planRemainingQuota: 97.09677, weeklyPercent: null, updatedAt: iso(day1MarMs) },
    }, day1MarMs);
    expect(highPrecTight).toHaveLength(1);
    expect(highPrecTight[0].forecast.status).toBe("tight");

    const tinyRemaining = accountPlanForecasts({
      ...opencodeAccount,
      usage: { ...opencodeAccount.usage!, planRemainingQuota: 0.00004, weeklyPercent: null, updatedAt: iso(day1MarMs) },
    }, day1MarMs);
    expect(tinyRemaining).toHaveLength(1);
    expect(tinyRemaining[0].forecast.status).toBe("exceed");

    // Codex server account: 5h skipped, weekly & custom 14-day window included
    const codexAccount: Account = {
      ...baseAccount,
      adapter: "codex",
      codexUsage: {
        status: "ok",
        sampledAt: iso(sampleMs),
        snapshot: {
          tier: "prolite",
          credits: null,
          limits: [
            {
              id: "codex",
              name: null,
              primary: { usedPercent: 85, durationMinutes: 300, resetAt: iso(sampleMs + 3 * HOUR_MS) },
              secondary: { usedPercent: 20, durationMinutes: 10080, resetAt: iso(sampleMs + 6 * DAY_MS + 16 * HOUR_MS) },
            },
            {
              id: "spark",
              name: "Spark",
              primary: { usedPercent: 40, durationMinutes: 20160, resetAt: iso(sampleMs + 10 * DAY_MS) },
              secondary: null,
            },
          ],
        },
      },
    };
    const codexForecasts = accountPlanForecasts(codexAccount, sampleMs);
    expect(codexForecasts.map((f) => [f.key, f.windowLabel, f.forecast.status])).toEqual([
      ["codex-codex-1", "周额度", "exceed"],
      ["codex-spark-0", "Spark · 14 天额度", "exceed"],
    ]);

    // Error and stale sync statuses suppress forecasts
    const errorGlm: Account = {
      ...glmAccount,
      glmCodingUsage: { ...glmAccount.glmCodingUsage!, status: "error" },
    };
    expect(accountPlanForecasts(errorGlm, sampleMs)).toEqual([]);

    const staleOpencode: Account = {
      ...opencodeAccount,
      usage: { ...opencodeAccount.usage!, status: "stale" },
    };
    expect(accountPlanForecasts(staleOpencode, sampleMs)).toEqual([]);
  });

  it("renders SharedQuotaCard forecast for weekly only, respects solo vs shared prefix, and hides stale/estimated windows", () => {
    const sampledAt = iso(startMs + 8 * HOUR_MS);
    const basePool: HomeSharedQuotaSummary = {
      poolId: 1,
      poolName: "团队 Gemini",
      modelPool: "gemini",
      memberCount: 3,
      cnyRate: 7,
      lastSyncedAt: sampledAt,
      tokenActive: true,
      myWeeklyRequests: 10,
      active5h: {
        remainingPercent: 20,
        usedPercent: 80,
        resetAt: iso(startMs + 11 * HOUR_MS),
        sampledAt,
        source: "agy-cli-usage",
        resetEstimated: false,
        mySharePercent: 37.5,
        myAttributedQuotaPercent: 30,
        myCostUsd: 1,
        isComplete: true,
      },
      activeWeekly: {
        remainingPercent: 80,
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt,
        source: "agy-cli-usage",
        resetEstimated: false,
        mySharePercent: 50,
        myAttributedQuotaPercent: 10,
        myCostUsd: 2,
        isComplete: true,
      },
      sampledAt,
    };

    const sharedHtml = renderToStaticMarkup(
      createElement(SharedQuotaCard, { pool: basePool, weeklyResetNow: startMs + 8 * HOUR_MS }),
    );
    expect(sharedHtml.match(/class="quota-forecast /g)).toHaveLength(1);
    expect(sharedHtml).toContain("整池7天预计 140%");

    const soloHtml = renderToStaticMarkup(
      createElement(SharedQuotaCard, { pool: { ...basePool, memberCount: 1 }, weeklyResetNow: startMs + 8 * HOUR_MS }),
    );
    expect(soloHtml).toContain(">7天预计 140%<");
    expect(soloHtml).not.toContain("整池");

    // 2h stale hides forecast
    const staleHtml = renderToStaticMarkup(
      createElement(SharedQuotaCard, { pool: basePool, weeklyResetNow: startMs + 10 * HOUR_MS }),
    );
    expect(staleHtml).not.toContain("quota-forecast");

    // resetEstimated hides forecast
    const estimatedHtml = renderToStaticMarkup(
      createElement(SharedQuotaCard, {
        pool: { ...basePool, activeWeekly: { ...basePool.activeWeekly!, resetEstimated: true } },
        weeklyResetNow: startMs + 8 * HOUR_MS,
      }),
    );
    expect(estimatedHtml).not.toContain("quota-forecast");

    // Non-standard 5-day shared-quota cycle: homepage SharedQuotaCard and detail forecast match (125% exceed)
    const fiveDayStartIso = iso(startMs + 2 * DAY_MS);
    const fiveDaySampleMs = startMs + 4 * DAY_MS; // 2 days elapsed of 5 days
    const fiveDaySampleIso = iso(fiveDaySampleMs);
    const nonStandardPool: HomeSharedQuotaSummary = {
      ...basePool,
      activeWeekly: {
        ...basePool.activeWeekly!,
        cycleStartAt: fiveDayStartIso,
        usedPercent: 50,
        remainingPercent: 50,
        sampledAt: fiveDaySampleIso,
      },
    };
    const cardFiveDayHtml = renderToStaticMarkup(
      createElement(SharedQuotaCard, { pool: nonStandardPool, weeklyResetNow: fiveDaySampleMs }),
    );
    expect(cardFiveDayHtml).toContain("整池本周期预计 125%");
    expect(cardFiveDayHtml).toContain("预计 12/23（第4天）超额");

    const detailFiveDayForecast = computeQuotaForecast({
      usedPercent: 50,
      resetAt: nonStandardPool.activeWeekly!.resetAt,
      cycleStartAt: nonStandardPool.activeWeekly!.cycleStartAt,
      sampledAt: fiveDaySampleIso,
      now: fiveDaySampleMs,
      cycle: WEEKLY_CYCLE,
      staleMs: 2 * HOUR_MS,
      resetEstimated: false,
    });
    expect(detailFiveDayForecast?.status).toBe("exceed");
    expect(detailFiveDayForecast?.projectedEndPercent).toBeCloseTo(125, 6);
    expect(detailFiveDayForecast?.cycleLabel).toBe("本周期");
  });
});
