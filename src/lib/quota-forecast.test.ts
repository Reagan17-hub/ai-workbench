import { describe, expect, it } from "vitest";
import {
  buildQuotaForecastChart,
  computeQuotaForecast,
  cycleFromDurationMinutes,
  DAY_MS,
  formatCycleAxisDate,
  formatEarlyByDays,
  formatExhaustDate,
  formatProjectedPercent,
  MONTHLY_CYCLE,
  SHARED_QUOTA_STALE_MS,
  subtractOneCalendarMonth,
  WEEKLY_CYCLE,
} from "./quota-forecast";

const HOUR_MS = 60 * 60 * 1000;

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

describe("quota-forecast", () => {
  it("projects day-1 weekly usage at 10% (safe 70%) and 20% (exceed 140% on day 5)", () => {
    // Cycle: 2026-12-17 00:00+08:00 -> 2026-12-24 00:00+08:00 (7 days)
    const startMs = Date.parse("2026-12-17T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 8 * HOUR_MS; // 8 hours into day 1

    const safe = computeQuotaForecast({
      usedPercent: 10,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: sampledMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(safe).not.toBeNull();
    expect(safe?.status).toBe("safe");
    expect(safe?.isEarly).toBe(true);
    expect(safe?.dailyBurnPercent).toBeCloseTo(10, 6);
    expect(safe?.projectedEndPercent).toBeCloseTo(70, 6);
    expect(safe?.willExceed).toBe(false);
    expect(safe?.exhaustAtMs).toBeNull();
    expect(safe?.exhaustPassed).toBe(false);

    const exceed = computeQuotaForecast({
      usedPercent: 20,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: sampledMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(exceed).not.toBeNull();
    expect(exceed?.status).toBe("exceed");
    expect(exceed?.isEarly).toBe(true);
    expect(exceed?.dailyBurnPercent).toBeCloseTo(20, 6);
    expect(exceed?.projectedEndPercent).toBeCloseTo(140, 6);
    expect(exceed?.willExceed).toBe(true);
    expect(exceed?.exhaustCycleDay).toBe(5);
    expect(exceed?.earlyByDays).toBeCloseTo(2, 6);
    expect(exceed?.exhaustAtMs).toBe(startMs + 5 * DAY_MS);
    expect(exceed?.exhaustPassed).toBe(false);
  });

  it("anchors burn rate and projection to sampledAt so aging snapshots do not artificially slow down", () => {
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 3.5 * DAY_MS; // 60% used at midpoint -> 120% projected
    const laterNowMs = sampledMs + 20 * HOUR_MS; // 20h later, still within 24h freshness

    const forecast = computeQuotaForecast({
      usedPercent: 60,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: laterNowMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(forecast).not.toBeNull();
    expect(forecast?.status).toBe("exceed");
    expect(forecast?.projectedEndPercent).toBeCloseTo(120, 6);
    expect(forecast?.timeProgressPercent).toBeCloseTo(50, 6);
    expect(forecast?.safeRemainingDailyPercent).toBeCloseTo(40 / 3.5, 6);
    expect(forecast?.exhaustPassed).toBe(false);
    expect(forecast?.exhaustAtMs).not.toBeNull();
  });

  it("flags exhaustPassed and hides past exhaust date when rawExhaustAtMs <= now", () => {
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 3 * DAY_MS;
    // At 95% after 3 days, rawExhaustAtMs = start + (300/95) days = start + 3.1579 days
    const nowMs = sampledMs + 6 * HOUR_MS; // start + 3.25 days (> rawExhaustAtMs, still fresh)

    const forecast = computeQuotaForecast({
      usedPercent: 95,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: nowMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(forecast).not.toBeNull();
    expect(forecast?.status).toBe("exceed");
    expect(forecast?.willExceed).toBe(true);
    expect(forecast?.projectedEndPercent).toBeCloseTo((95 * 7) / 3, 4);
    expect(forecast?.exhaustPassed).toBe(true);
    expect(forecast?.exhaustAtMs).toBeNull();
    expect(forecast?.exhaustCycleDay).toBeNull();
    expect(forecast?.earlyByDays).toBeNull();
  });

  it("returns null once now >= resetAt even when the snapshot is still fresh (including exhausted)", () => {
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = resetMs - 10 * 60_000; // 10 minutes before reset

    expect(
      computeQuotaForecast({
        usedPercent: 100,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: resetMs,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();

    expect(
      computeQuotaForecast({
        usedPercent: 45,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: resetMs + 60_000,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();
  });

  it("avoids IEEE-754 false exceed on exact 100% (Codex 22-day window, day 11, 50%)", () => {
    const cycle22d = cycleFromDurationMinutes(22 * 1440);
    expect(cycle22d).toEqual({ kind: "fixed", durationMs: 22 * DAY_MS, label: "22天" });

    const startMs = Date.parse("2026-12-01T00:00:00+08:00");
    const resetMs = startMs + 22 * DAY_MS;
    const sampledMs = startMs + 11 * DAY_MS;

    const forecast = computeQuotaForecast({
      usedPercent: 50,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: sampledMs,
      cycle: cycle22d,
    });
    expect(forecast).not.toBeNull();
    expect(forecast?.status).toBe("tight");
    expect(forecast?.willExceed).toBe(false);
    expect(forecast?.exhaustAtMs).toBeNull();
    expect(forecast?.projectedEndPercent).toBe(100);
    expect(formatProjectedPercent(forecast!.projectedEndPercent)).toBe("100%");
  });

  it("formats boundary projected percentages without contradicting exceed status", () => {
    expect(formatProjectedPercent(0)).toBe("0%");
    expect(formatProjectedPercent(0.05)).toBe("<0.1%");
    expect(formatProjectedPercent(70)).toBe("70%");
    expect(formatProjectedPercent(68.5)).toBe("68.5%");
    expect(formatProjectedPercent(99.94)).toBe("99.9%");
    expect(formatProjectedPercent(99.99)).toBe("<100%");
    expect(formatProjectedPercent(100)).toBe("100%");
    expect(formatProjectedPercent(100.01)).toBe(">100%");
    expect(formatProjectedPercent(100.06)).toBe("100.1%");
    expect(formatProjectedPercent(100.96)).toBe("101%");
    expect(formatProjectedPercent(999.4)).toBe("999%");
    expect(formatProjectedPercent(999.6)).toBe(">999%");

    // Minute-level early exhaustion formats as "不足 1 小时" instead of rounding up to 1 hour
    expect(formatEarlyByDays(1 / 1440)).toBe("不足 1 小时");
    expect(formatEarlyByDays(59 / 1440)).toBe("不足 1 小时");
    expect(formatEarlyByDays(1 / 24)).toBe("约 1 小时");
    expect(formatEarlyByDays(23.6 / 24)).toBe("约 1 天");

    // IEEE-754 90% boundary from remaining-to-used subtraction (30d month, 96.4% remaining, 1.2d elapsed)
    const aprStart = Date.parse("2026-04-01T00:00:00+08:00");
    const mayReset = Date.parse("2026-05-01T00:00:00+08:00");
    const boundarySample = aprStart + 1.2 * DAY_MS;
    const tight90 = computeQuotaForecast({
      usedPercent: 100 - 96.4,
      resetAt: iso(mayReset),
      sampledAt: iso(boundarySample),
      now: boundarySample,
      cycle: MONTHLY_CYCLE,
    });
    expect(tight90?.status).toBe("tight");
    expect(tight90?.projectedEndPercent).toBe(90);
    expect(formatProjectedPercent(tight90!.projectedEndPercent)).toBe("90%");

    // Exact mathematical 100% with IEEE-754 drift (e.g. GLM MCP 29/100 at day 8.7 of 30d) normalizes to 100%
    const exact100Sample = aprStart + 8.7 * DAY_MS;
    const exact100 = computeQuotaForecast({
      usedPercent: (29 / 100) * 100,
      resetAt: iso(mayReset),
      sampledAt: iso(exact100Sample),
      now: exact100Sample,
      cycle: MONTHLY_CYCLE,
    });
    expect(exact100?.status).toBe("tight");
    expect(exact100?.projectedEndPercent).toBe(100);
    expect(formatProjectedPercent(exact100!.projectedEndPercent)).toBe("100%");

    // Verify subtle exceed (100.01%) classifies as exceed and displays >100%
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 6.999 * DAY_MS;
    const usedPercent = (100.01 * 6.999) / 7;
    const subtle = computeQuotaForecast({
      usedPercent,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: sampledMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(subtle?.status).toBe("exceed");
    expect(subtle?.willExceed).toBe(true);
    expect(formatProjectedPercent(subtle!.projectedEndPercent)).toBe(">100%");
  });

  it("handles input boundaries: idle (0%), exhausted (100% & 101%), negative (-1%), short 5h, and custom 14d windows", () => {
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 2 * DAY_MS;

    const idle = computeQuotaForecast({
      usedPercent: 0,
      resetAt: iso(resetMs),
      sampledAt: iso(sampledMs),
      now: sampledMs,
      cycle: WEEKLY_CYCLE,
    });
    expect(idle?.status).toBe("idle");
    expect(idle?.projectedEndPercent).toBe(0);
    expect(idle?.dailyBurnPercent).toBe(0);

    for (const used of [100, 101]) {
      const exhausted = computeQuotaForecast({
        usedPercent: used,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs,
        cycle: WEEKLY_CYCLE,
      });
      expect(exhausted?.status).toBe("exhausted");
      expect(exhausted?.usedPercent).toBe(100);
      expect(exhausted?.remainingPercent).toBe(0);
      expect(exhausted?.willExceed).toBe(false);
      expect(exhausted?.exhaustAtMs).toBeNull();
      expect(exhausted?.exhaustPassed).toBe(false);
    }

    expect(
      computeQuotaForecast({
        usedPercent: -1,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();

    // 5h & <24h cycles excluded
    expect(cycleFromDurationMinutes(300)).toBeNull();
    expect(cycleFromDurationMinutes(1439)).toBeNull();
    expect(
      computeQuotaForecast({
        usedPercent: 40,
        resetAt: iso(sampledMs + 3 * HOUR_MS),
        sampledAt: iso(sampledMs),
        now: sampledMs,
        cycle: { kind: "fixed", durationMs: 5 * HOUR_MS, label: "5小时" },
      }),
    ).toBeNull();

    // Custom 14-day Codex window
    const cycle14d = cycleFromDurationMinutes(14 * 1440);
    expect(cycle14d?.label).toBe("14天");
    const reset14Ms = startMs + 14 * DAY_MS;
    const forecast14 = computeQuotaForecast({
      usedPercent: 40,
      resetAt: iso(reset14Ms),
      sampledAt: iso(startMs + 4 * DAY_MS),
      now: startMs + 4 * DAY_MS,
      cycle: cycle14d,
    });
    expect(forecast14?.status).toBe("exceed");
    expect(forecast14?.projectedEndPercent).toBeCloseTo(140, 6);
    expect(forecast14?.exhaustCycleDay).toBe(10);
    expect(forecast14?.earlyByDays).toBeCloseTo(4, 6);
  });

  it("computes calendar-month rollbacks in Beijing time and honors explicit cycleStartAt", () => {
    // 3/31 -> 2/28 (non-leap)
    expect(subtractOneCalendarMonth(Date.parse("2026-03-31T12:00:00+08:00"))).toBe(
      Date.parse("2026-02-28T12:00:00+08:00"),
    );
    // 3/31 -> 2/29 (leap year 2028)
    expect(subtractOneCalendarMonth(Date.parse("2028-03-31T12:00:00+08:00"))).toBe(
      Date.parse("2028-02-29T12:00:00+08:00"),
    );
    // 2/28 -> 1/28
    expect(subtractOneCalendarMonth(Date.parse("2026-02-28T00:00:00+08:00"))).toBe(
      Date.parse("2026-01-28T00:00:00+08:00"),
    );
    // 30-day April: 5/1 -> 4/1
    const may1 = Date.parse("2026-05-01T00:00:00+08:00");
    const apr1 = Date.parse("2026-04-01T00:00:00+08:00");
    expect(subtractOneCalendarMonth(may1)).toBe(apr1);

    // 31-day March: 4/1 -> 3/1, 6 days elapsed, 30% used -> 155%, day 20, early by 11 days
    const apr1Reset = Date.parse("2026-04-01T00:00:00+08:00");
    const mar1Start = Date.parse("2026-03-01T00:00:00+08:00");
    const sampled = mar1Start + 6 * DAY_MS;
    const monthly = computeQuotaForecast({
      usedPercent: 30,
      resetAt: iso(apr1Reset),
      sampledAt: iso(sampled),
      now: sampled,
      cycle: MONTHLY_CYCLE,
    });
    expect(monthly?.totalDays).toBe(31);
    expect(monthly?.projectedEndPercent).toBeCloseTo(155, 6);
    expect(monthly?.exhaustCycleDay).toBe(20);
    expect(monthly?.earlyByDays).toBeCloseTo(11, 6);

    // Explicit cycleStartAt overrides calendar rollback
    const explicitStart = Date.parse("2026-03-11T00:00:00+08:00"); // 21-day prorated month
    const sampledExplicit = explicitStart + 7 * DAY_MS;
    const customMonthly = computeQuotaForecast({
      usedPercent: 25,
      resetAt: iso(apr1Reset),
      cycleStartAt: iso(explicitStart),
      sampledAt: iso(sampledExplicit),
      now: sampledExplicit,
      cycle: MONTHLY_CYCLE,
    });
    expect(customMonthly?.totalDays).toBe(21);
    expect(customMonthly?.cycleLabel).toBe("本周期");
    expect(customMonthly?.projectedEndPercent).toBeCloseTo(75, 6);
    expect(customMonthly?.status).toBe("safe");

    // Explicit invalid, inverted, or <24h cycleStartAt must return null (never fall back to 7d/monthly)
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(apr1Reset),
        cycleStartAt: iso(apr1Reset - 5 * HOUR_MS),
        sampledAt: iso(apr1Reset - 2 * HOUR_MS),
        now: apr1Reset - 2 * HOUR_MS,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(apr1Reset),
        cycleStartAt: iso(apr1Reset + HOUR_MS),
        sampledAt: iso(apr1Reset - 2 * HOUR_MS),
        now: apr1Reset - 2 * HOUR_MS,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(apr1Reset),
        cycleStartAt: "not-a-date",
        sampledAt: iso(apr1Reset - 2 * HOUR_MS),
        now: apr1Reset - 2 * HOUR_MS,
        cycle: MONTHLY_CYCLE,
      }),
    ).toBeNull();
  });

  it("enforces staleness (24h / 2h), resetEstimated, reset jitter tolerance (+1h ok, +5h rejected), and invalid now", () => {
    const startMs = Date.parse("2026-12-10T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;
    const sampledMs = startMs + 2 * DAY_MS;

    // 24h default staleness
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs + DAY_MS,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();

    // 2h shared-quota staleness
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs + SHARED_QUOTA_STALE_MS,
        cycle: WEEKLY_CYCLE,
        staleMs: SHARED_QUOTA_STALE_MS,
      }),
    ).toBeNull();

    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs + SHARED_QUOTA_STALE_MS - 60_000,
        cycle: WEEKLY_CYCLE,
        staleMs: SHARED_QUOTA_STALE_MS,
      }),
    ).not.toBeNull();

    // resetEstimated
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: sampledMs,
        cycle: WEEKLY_CYCLE,
        resetEstimated: true,
      }),
    ).toBeNull();

    // Reset jitter tolerance: resetAt - sampledAt = 7d + 1h (allowed) vs 7d + 5h (rejected)
    const jitterOk = computeQuotaForecast({
      usedPercent: 10,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs - 1 * HOUR_MS),
      now: startMs - 1 * HOUR_MS,
      cycle: WEEKLY_CYCLE,
    });
    expect(jitterOk).not.toBeNull();
    expect(jitterOk?.isEarly).toBe(true);
    expect(jitterOk?.projectedEndPercent).toBeCloseTo(70, 6);

    expect(
      computeQuotaForecast({
        usedPercent: 10,
        resetAt: iso(resetMs),
        sampledAt: iso(startMs - 5 * HOUR_MS),
        now: startMs - 5 * HOUR_MS,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();

    // Invalid / zero now (e.g. before initial API payload load)
    expect(
      computeQuotaForecast({
        usedPercent: 20,
        resetAt: iso(resetMs),
        sampledAt: iso(sampledMs),
        now: 0,
        cycle: WEEKLY_CYCLE,
      }),
    ).toBeNull();
  });

  it("formats Beijing calendar dates for today, tomorrow across midnight, and future days", () => {
    const nowMs = Date.parse("2026-12-17T23:30:00+08:00");
    const sameDayMs = Date.parse("2026-12-17T23:55:00+08:00");
    const tomorrowMs = Date.parse("2026-12-18T00:30:00+08:00");
    const futureMs = Date.parse("2026-12-22T14:00:00+08:00");

    expect(formatExhaustDate(sameDayMs, nowMs, "compact")).toBe("今天 23:55");
    expect(formatExhaustDate(sameDayMs, nowMs, "detail")).toBe("今天 23:55");
    expect(formatExhaustDate(tomorrowMs, nowMs, "compact")).toBe("明天");
    expect(formatExhaustDate(tomorrowMs, nowMs, "detail")).toBe("明天（12/18）");
    expect(formatExhaustDate(futureMs, nowMs, "compact")).toBe("12/22");
    expect(formatExhaustDate(futureMs, nowMs, "detail")).toBe("12月22日");
    expect(formatCycleAxisDate(futureMs)).toBe("12/22");
  });

  it("computes burn-up chart geometry accurately across safe, exceed, exhaustPassed, exhausted, idle, and jitter states", () => {
    const startMs = Date.parse("2026-12-17T00:00:00+08:00");
    const resetMs = startMs + 7 * DAY_MS;

    // Safe: day 2 at 15% -> projected 52.5% at right edge, no danger zone
    const safe = computeQuotaForecast({
      usedPercent: 15,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const safeChart = buildQuotaForecastChart(safe);
    expect(safeChart.sampleX).toBeCloseTo(2 / 7, 5);
    expect(safeChart.sampleY).toBe(15);
    expect(safeChart.hasProjection).toBe(true);
    expect(safeChart.targetX).toBe(1);
    expect(safeChart.targetY).toBeCloseTo(52.5, 4);
    expect(safeChart.dangerStartX).toBeNull();
    expect(safeChart.startDateLabel).toBe("12/17");
    expect(safeChart.sampleDateLabel).toBe("12/19");
    expect(safeChart.resetDateLabel).toBe("12/24");

    // Exceed: day 2 at 40% -> projected 140%, hits 100% at day 5 (5/7)
    const exceed = computeQuotaForecast({
      usedPercent: 40,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const exceedChart = buildQuotaForecastChart(exceed);
    expect(exceedChart.sampleX).toBeCloseTo(2 / 7, 5);
    expect(exceedChart.sampleY).toBe(40);
    expect(exceedChart.hasProjection).toBe(true);
    expect(exceedChart.targetX).toBeCloseTo(5 / 7, 5);
    expect(exceedChart.targetY).toBe(100);
    expect(exceedChart.dangerStartX).toBeCloseTo(5 / 7, 5);

    // Exhaust passed: sampled day 3 at 95%, checked 6h later -> hits 100% at 3 / 0.95 = 3.1579d
    const passed = computeQuotaForecast({
      usedPercent: 95,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 3 * DAY_MS),
      now: startMs + 3 * DAY_MS + 6 * HOUR_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const passedChart = buildQuotaForecastChart(passed);
    expect(passed.exhaustPassed).toBe(true);
    expect(passedChart.hasProjection).toBe(true);
    expect(passedChart.targetX).toBeCloseTo((3 / 0.95) / 7, 5);
    expect(passedChart.targetX).toBeGreaterThan(passedChart.sampleX);
    expect(passedChart.targetY).toBe(100);
    expect(passedChart.dangerStartX).toBeCloseTo(passedChart.targetX, 5);

    // Exhausted: day 3 at 100% -> no projection, danger zone from 3/7..1
    const exhausted = computeQuotaForecast({
      usedPercent: 100,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 3 * DAY_MS),
      now: startMs + 3 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const exhaustedChart = buildQuotaForecastChart(exhausted);
    expect(exhaustedChart.hasProjection).toBe(false);
    expect(exhaustedChart.sampleY).toBe(100);
    expect(exhaustedChart.dangerStartX).toBeCloseTo(3 / 7, 5);

    // Idle: day 2 at 0% -> flat projection at 0%, no danger zone
    const idle = computeQuotaForecast({
      usedPercent: 0,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs + 2 * DAY_MS),
      now: startMs + 2 * DAY_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const idleChart = buildQuotaForecastChart(idle);
    expect(idleChart.sampleY).toBe(0);
    expect(idleChart.targetX).toBe(1);
    expect(idleChart.targetY).toBe(0);
    expect(idleChart.dangerStartX).toBeNull();

    // Reset jitter before inferred start (sampledAt 1h before startMs): sampleX clamps to 0 cleanly
    const jittered = computeQuotaForecast({
      usedPercent: 10,
      resetAt: iso(resetMs),
      sampledAt: iso(startMs - HOUR_MS),
      now: startMs - HOUR_MS,
      cycle: WEEKLY_CYCLE,
    })!;
    const jitterChart = buildQuotaForecastChart(jittered);
    expect(jitterChart.sampleX).toBe(0);
    expect(jitterChart.sampleY).toBe(10);
    expect(jitterChart.targetX).toBe(1);
    expect(jitterChart.targetY).toBeCloseTo(70, 4);
  });
});
