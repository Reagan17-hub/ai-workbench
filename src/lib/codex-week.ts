import { quotaIsStale, type QuotaReport } from "./codex-connector";

export const linuxArchive = "codex-cost-0.1.1-linux-x86_64.tar.gz";
export const linuxSha256 = "cf3c3dd3e872a707e88a16b85c75d739af89ef5361a0b5b8991c656d75e04dfb";
const plans = { free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", promax: "Pro Max" };

export function planLabel(plan: QuotaReport["quota"]["plan"]) {
  return plan ? plans[plan] : "Codex";
}

export function quotaWindows(report: QuotaReport) {
  return report.quota.limits.flatMap(({ id, primary, secondary }) =>
    [primary, secondary].flatMap((window, index) => window ? [{ ...window, id, index }] : []));
}

export function codexWeek(report: QuotaReport, now: number) {
  const windows = quotaWindows(report);
  const week = windows.find(w => w.id === "codex" && w.durationMinutes === 10_080);
  const others = windows.filter(w => w !== week);
  const reset = week?.resetAt ? Date.parse(week.resetAt) : null;
  const expired = reset !== null && now >= reset;
  const stale = quotaIsStale(report.sampledAt, now);
  const used = stale || expired ? null : week?.usedPercent ?? null;
  const remaining = used === null ? null : Number((100 - used).toFixed(2));
  const day = 86_400_000;
  const start = reset !== null && reset - 7 * day <= Date.parse(report.sampledAt) ? reset - 7 * day : null;
  const daily = remaining !== null && reset !== null && start !== null
    ? remaining / Math.max(1, (reset - now) / day) : null;
  const sample = report.quota.weeklyUsage;
  const usage = !stale && !expired && start !== null && sample && sample.resetAt === week?.resetAt ? sample : null;
  // Only extrapolate from the matching device sample. Calendar-day totals straddle resets.
  const estimate = usage && usage.requests >= 10 && usage.totalTokens > 0 && used !== null && used >= 2 && used < 100
    ? { tokens: usage.totalTokens * 100 / used, requests: usage.requests * 100 / used, early: used < 10 }
    : null;
  return { week, others, stale, expired, used, remaining, start, daily, usage, estimate };
}
