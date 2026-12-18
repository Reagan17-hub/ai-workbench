import { dateInTimezone, localDayStartUnix } from "./time";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_STALE_MS = 24 * 60 * 60 * 1000;
export const SHARED_QUOTA_STALE_MS = 2 * 60 * 60 * 1000;

const FUTURE_SKEW_MS = 5 * 60 * 1000;
const RESET_JITTER_TOLERANCE_MS = 2 * 60 * 60 * 1000;
const BOUNDARY_EPSILON = 1e-9;
const BEIJING_TZ = "Asia/Shanghai";

const beijingClock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: BEIJING_TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type QuotaForecastCycle =
  | { kind: "fixed"; durationMs: number; label: string }
  | { kind: "monthly"; label: string };

export const WEEKLY_CYCLE: QuotaForecastCycle = {
  kind: "fixed",
  durationMs: 7 * DAY_MS,
  label: "7天",
};

export const MONTHLY_CYCLE: QuotaForecastCycle = {
  kind: "monthly",
  label: "整月",
};

export function cycleFromDurationMinutes(minutes: number | null | undefined): QuotaForecastCycle | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 1440) return null;
  if (minutes === 10_080) return WEEKLY_CYCLE;
  const days = minutes / 1440;
  const label = Number.isInteger(days) ? `${days}天` : `${Number(days.toFixed(1))}天`;
  return { kind: "fixed", durationMs: minutes * 60_000, label };
}

export interface QuotaForecastInput {
  usedPercent: number | null | undefined;
  resetAt: string | null | undefined;
  sampledAt: string | null | undefined;
  now: number;
  cycle: QuotaForecastCycle | null | undefined;
  cycleStartAt?: string | null;
  staleMs?: number;
  resetEstimated?: boolean;
}

export type QuotaForecastStatus = "idle" | "safe" | "tight" | "exceed" | "exhausted";

export interface QuotaForecast {
  status: QuotaForecastStatus;
  cycleLabel: string;
  totalDays: number;
  usedPercent: number;
  remainingPercent: number;
  elapsedDays: number;
  effectiveElapsedDays: number;
  timeProgressPercent: number;
  dailyBurnPercent: number;
  evenDailyPercent: number;
  safeRemainingDailyPercent: number;
  projectedEndPercent: number;
  willExceed: boolean;
  exhaustAtMs: number | null;
  exhaustPassed: boolean;
  exhaustCycleDay: number | null;
  earlyByDays: number | null;
  isEarly: boolean;
  cycleStartMs: number;
  resetAtMs: number;
  sampledAtMs: number;
  nowMs: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Subtract 1 calendar month from `resetAtMs` in Beijing time (Asia/Shanghai),
 * clamping month-end days (e.g. 3/31 -> 2/28 or 2/29 in leap years).
 */
export function subtractOneCalendarMonth(resetAtMs: number): number {
  const dateStr = dateInTimezone(new Date(resetAtMs), BEIJING_TZ);
  const [year, month, day] = dateStr.split("-").map(Number);
  const dayStartMs = localDayStartUnix(dateStr, BEIJING_TZ) * 1000;
  const timeOfDayMs = resetAtMs - dayStartMs;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const maxDayInPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDayInPrevMonth);
  const prevDateStr = `${prevYear}-${pad2(prevMonth)}-${pad2(clampedDay)}`;

  return localDayStartUnix(prevDateStr, BEIJING_TZ) * 1000 + timeOfDayMs;
}

export function computeQuotaForecast(input: QuotaForecastInput): QuotaForecast | null {
  const { usedPercent, resetAt, sampledAt, now, cycle, cycleStartAt, staleMs, resetEstimated } = input;

  if (!cycle) return null;
  if (cycle.kind === "fixed" && (!Number.isFinite(cycle.durationMs) || cycle.durationMs < DAY_MS)) {
    return null;
  }
  if (usedPercent == null || !Number.isFinite(usedPercent) || usedPercent < 0) return null;
  if (resetEstimated === true) return null;
  if (!Number.isFinite(now) || now <= 0) return null;

  // Independent cycle expiry guard: never carry over a previous cycle once resetAt has passed.
  const resetAtMs = resetAt ? Date.parse(resetAt) : NaN;
  if (!Number.isFinite(resetAtMs) || now >= resetAtMs) return null;

  // Snapshot freshness & ordering guard.
  const sampledAtMs = sampledAt ? Date.parse(sampledAt) : NaN;
  const maxAgeMs = staleMs ?? DEFAULT_STALE_MS;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) return null;
  if (!Number.isFinite(sampledAtMs)) return null;
  if (now - sampledAtMs >= maxAgeMs) return null;
  if (sampledAtMs > now + FUTURE_SKEW_MS) return null;
  if (sampledAtMs >= resetAtMs) return null;

  // Resolve cycle start & total duration.
  // When cycleStartAt is explicitly provided, validate strictly without falling back.
  const inferredDurationMs = cycle.kind === "fixed"
    ? cycle.durationMs
    : resetAtMs - subtractOneCalendarMonth(resetAtMs);
  let cycleStartMs: number;
  let totalDurationMs: number;
  let cycleLabel = cycle.label;
  if (cycleStartAt != null) {
    const explicitStartMs = Date.parse(cycleStartAt);
    if (!Number.isFinite(explicitStartMs) || explicitStartMs >= resetAtMs) return null;
    cycleStartMs = explicitStartMs;
    totalDurationMs = resetAtMs - cycleStartMs;
    if (!Number.isFinite(totalDurationMs) || totalDurationMs < DAY_MS) return null;
    if (Math.abs(totalDurationMs - inferredDurationMs) > 60_000) {
      cycleLabel = "本周期";
    }
  } else if (cycle.kind === "fixed") {
    totalDurationMs = cycle.durationMs;
    cycleStartMs = resetAtMs - totalDurationMs;
  } else {
    cycleStartMs = subtractOneCalendarMonth(resetAtMs);
    totalDurationMs = resetAtMs - cycleStartMs;
  }

  if (!Number.isFinite(totalDurationMs) || totalDurationMs < DAY_MS) return null;
  if (resetAtMs - sampledAtMs > totalDurationMs + RESET_JITTER_TOLERANCE_MS) return null;

  const totalDays = totalDurationMs / DAY_MS;
  const rawElapsedMs = Math.max(0, sampledAtMs - cycleStartMs);
  const effectiveElapsedMs = Math.max(DAY_MS, rawElapsedMs);
  const elapsedDays = rawElapsedMs / DAY_MS;
  const effectiveElapsedDays = effectiveElapsedMs / DAY_MS;
  const isEarly = rawElapsedMs < DAY_MS;
  const timeProgressPercent = Math.min(100, Math.max(0, (rawElapsedMs / totalDurationMs) * 100));
  const evenDailyPercent = 100 / totalDays;
  const remainingDaysAtSample = Math.max(1, (resetAtMs - sampledAtMs) / DAY_MS);

  // Boundary states checked before linear extrapolation.
  if (usedPercent >= 100) {
    return {
      status: "exhausted",
      cycleLabel,
      totalDays,
      usedPercent: 100,
      remainingPercent: 0,
      elapsedDays,
      effectiveElapsedDays,
      timeProgressPercent,
      dailyBurnPercent: 100 / effectiveElapsedDays,
      evenDailyPercent,
      safeRemainingDailyPercent: 0,
      projectedEndPercent: 100,
      willExceed: false,
      exhaustAtMs: null,
      exhaustPassed: false,
      exhaustCycleDay: null,
      earlyByDays: null,
      isEarly,
      cycleStartMs,
      resetAtMs,
      sampledAtMs,
      nowMs: now,
    };
  }

  if (usedPercent === 0) {
    return {
      status: "idle",
      cycleLabel,
      totalDays,
      usedPercent: 0,
      remainingPercent: 100,
      elapsedDays,
      effectiveElapsedDays,
      timeProgressPercent,
      dailyBurnPercent: 0,
      evenDailyPercent,
      safeRemainingDailyPercent: 100 / remainingDaysAtSample,
      projectedEndPercent: 0,
      willExceed: false,
      exhaustAtMs: null,
      exhaustPassed: false,
      exhaustCycleDay: null,
      earlyByDays: null,
      isEarly,
      cycleStartMs,
      resetAtMs,
      sampledAtMs,
      nowMs: now,
    };
  }

  const remainingPercent = Math.max(0, 100 - usedPercent);
  const dailyBurnPercent = usedPercent / effectiveElapsedDays;
  const safeRemainingDailyPercent = remainingPercent / remainingDaysAtSample;
  const rawProjectedEndPercent = (usedPercent * totalDurationMs) / effectiveElapsedMs;
  const rawExhaustAtMs = cycleStartMs + (100 * effectiveElapsedMs) / usedPercent;

  // Product comparison avoids IEEE-754 false exceed on exact-100% ratios (e.g. 22d / 11d / 50%).
  const willExceed =
    usedPercent * totalDurationMs > 100 * effectiveElapsedMs &&
    rawProjectedEndPercent > 100 &&
    rawExhaustAtMs < resetAtMs;

  const clampedProjected = willExceed
    ? rawProjectedEndPercent
    : Math.min(100, rawProjectedEndPercent);
  const projectedEndPercent = !willExceed
    ? clampedProjected < 100 && 100 - clampedProjected <= BOUNDARY_EPSILON
      ? 100
      : clampedProjected < 90 && 90 - clampedProjected <= BOUNDARY_EPSILON
        ? 90
        : clampedProjected
    : clampedProjected;

  let exhaustAtMs: number | null = null;
  let exhaustPassed = false;
  let exhaustCycleDay: number | null = null;
  let earlyByDays: number | null = null;

  if (willExceed) {
    if (rawExhaustAtMs > now && rawExhaustAtMs < resetAtMs) {
      exhaustAtMs = rawExhaustAtMs;
      const totalCycleDays = Math.max(1, Math.ceil(totalDurationMs / DAY_MS));
      exhaustCycleDay = Math.min(
        totalCycleDays,
        Math.max(1, Math.ceil((rawExhaustAtMs - cycleStartMs) / DAY_MS)),
      );
      earlyByDays = (resetAtMs - rawExhaustAtMs) / DAY_MS;
    } else {
      exhaustPassed = true;
    }
  }

  const status: QuotaForecastStatus = willExceed
    ? "exceed"
    : projectedEndPercent >= 90
      ? "tight"
      : "safe";

  return {
    status,
    cycleLabel,
    totalDays,
    usedPercent,
    remainingPercent,
    elapsedDays,
    effectiveElapsedDays,
    timeProgressPercent,
    dailyBurnPercent,
    evenDailyPercent,
    safeRemainingDailyPercent,
    projectedEndPercent,
    willExceed,
    exhaustAtMs,
    exhaustPassed,
    exhaustCycleDay,
    earlyByDays,
    isEarly,
    cycleStartMs,
    resetAtMs,
    sampledAtMs,
    nowMs: now,
  };
}

export function formatProjectedPercent(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 0.1) return "<0.1%";
  if (value < 100) {
    const fixed = value.toFixed(1);
    return fixed === "100.0" ? "<100%" : `${Number(fixed)}%`;
  }
  if (value === 100) return "100%";
  if (value < 100.95) {
    const fixed = value.toFixed(1);
    return fixed === "100.0" ? ">100%" : `${fixed}%`;
  }
  if (value < 999.5) {
    return `${Math.round(value)}%`;
  }
  return ">999%";
}

export function formatDailyRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 0.1) return "<0.1%";
  if (value >= 999.5) return ">999%";
  if (value >= 100) return `${Math.round(value)}%`;
  return `${Number(value.toFixed(1))}%`;
}

export function formatEarlyByDays(days: number): string {
  if (!Number.isFinite(days) || days < 1 / 24) return "不足 1 小时";
  if (days < 1) {
    const hours = Math.round(days * 24);
    return hours >= 24 ? "约 1 天" : `约 ${hours} 小时`;
  }
  return `约 ${Number(days.toFixed(1))} 天`;
}

export function formatExhaustDate(
  exhaustAtMs: number,
  now: number,
  style: "compact" | "detail" = "compact",
): string {
  const exhaustDateStr = dateInTimezone(new Date(exhaustAtMs), BEIJING_TZ);
  const nowDateStr = dateInTimezone(new Date(now), BEIJING_TZ);
  const [ey, em, ed] = exhaustDateStr.split("-").map(Number);
  const [ny, nm, nd] = nowDateStr.split("-").map(Number);
  const dayDiff = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ny, nm - 1, nd)) / DAY_MS);

  if (dayDiff === 0) {
    return `今天 ${beijingClock.format(exhaustAtMs)}`;
  }
  if (dayDiff === 1) {
    return style === "detail" ? `明天（${em}/${ed}）` : "明天";
  }
  return style === "detail" ? `${em}月${ed}日` : `${em}/${ed}`;
}

export function formatCycleAxisDate(ms: number): string {
  const [, month, day] = dateInTimezone(new Date(ms), BEIJING_TZ).split("-").map(Number);
  return `${month}/${day}`;
}

export interface QuotaForecastChartGeometry {
  /** Sample point X fraction in [0, 1] along [cycleStartMs, resetAtMs] */
  sampleX: number;
  /** Sample point Y percent in [0, 100] */
  sampleY: number;
  /** Whether to draw the dashed forecast trajectory from sample -> target */
  hasProjection: boolean;
  /** Forecast target X fraction in [sampleX, 1] (exhaust point if willExceed, else 1) */
  targetX: number;
  /** Forecast target Y percent in [0, 100] (100 if willExceed, else clamped projectedEndPercent) */
  targetY: number;
  /** Start X fraction of the red exhausted/exceeded tail zone, or null if none */
  dangerStartX: number | null;
  startDateLabel: string;
  sampleDateLabel: string;
  resetDateLabel: string;
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildQuotaForecastChart(forecast: QuotaForecast): QuotaForecastChartGeometry {
  const totalDurationMs = Math.max(1, forecast.resetAtMs - forecast.cycleStartMs);
  const sampleX = clamp(0, 1, forecast.timeProgressPercent / 100);
  const sampleY = clamp(0, 100, forecast.usedPercent);

  const startDateLabel = formatCycleAxisDate(forecast.cycleStartMs);
  const sampleDateLabel = formatCycleAxisDate(forecast.sampledAtMs);
  const resetDateLabel = formatCycleAxisDate(forecast.resetAtMs);

  if (forecast.status === "exhausted") {
    return {
      sampleX,
      sampleY: 100,
      hasProjection: false,
      targetX: sampleX,
      targetY: 100,
      dangerStartX: sampleX < 1 ? sampleX : null,
      startDateLabel,
      sampleDateLabel,
      resetDateLabel,
    };
  }

  if (forecast.status === "idle") {
    return {
      sampleX,
      sampleY: 0,
      hasProjection: sampleX < 1,
      targetX: 1,
      targetY: 0,
      dangerStartX: null,
      startDateLabel,
      sampleDateLabel,
      resetDateLabel,
    };
  }

  if (forecast.willExceed) {
    const rawExhaustX = forecast.exhaustAtMs !== null
      ? (forecast.exhaustAtMs - forecast.cycleStartMs) / totalDurationMs
      : forecast.projectedEndPercent > 0
        ? 100 / forecast.projectedEndPercent
        : sampleX;
    const targetX = clamp(sampleX, 1, rawExhaustX);
    return {
      sampleX,
      sampleY,
      hasProjection: targetX > sampleX,
      targetX,
      targetY: 100,
      dangerStartX: targetX < 1 ? targetX : null,
      startDateLabel,
      sampleDateLabel,
      resetDateLabel,
    };
  }

  const targetY = clamp(0, 100, forecast.projectedEndPercent);
  return {
    sampleX,
    sampleY,
    hasProjection: sampleX < 1,
    targetX: 1,
    targetY,
    dangerStartX: null,
    startDateLabel,
    sampleDateLabel,
    resetDateLabel,
  };
}
