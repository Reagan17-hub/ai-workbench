import { SUB2API_MONEY_SCALE } from "@/lib/sub2api";

const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const average = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatUsageCount(value: number): string {
  return Math.abs(value) >= 10_000 ? compact.format(value) : integer.format(value);
}

export function formatUsageAverage(value: number): string {
  if (value === 0) return "0";
  if (value > 0 && value < 0.01) return "< 0.01";
  if (value < 0 && value > -0.01) return "> -0.01";
  return Math.abs(value) >= 10_000 ? compact.format(value) : average.format(value);
}

export function formatUsageCost(amount: number): string {
  const value = amount / SUB2API_MONEY_SCALE;
  if (value > 0 && value < 0.01) return "< 0.01";
  if (value < 0 && value > -0.01) return "> -0.01";
  return Math.abs(value) >= 10_000 ? compact.format(value) : money.format(value);
}
