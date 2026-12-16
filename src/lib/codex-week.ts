import { quotaIsStale, type QuotaReport } from "./codex-connector";

export const linuxArchive = "codex-cost-0.1.2-linux-x86_64.tar.gz";
export const linuxSha256 = "2f0af47b3c6a70c592ef043f9329942fab29dc076b611ec885184e28fe883e7c";
const plans = { free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro100", promax: "Pro Max" };

export function planLabel(plan: string | null | undefined) {
  if (!plan) return "Codex";
  const key = plan.toLowerCase();
  return Object.hasOwn(plans, key) ? plans[key as keyof typeof plans] : plan;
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
