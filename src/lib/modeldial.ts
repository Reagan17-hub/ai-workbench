export const modelDialBoards = {
  coding: {
    label: "编程能力", path: "/leaderboard/coding",
    axes: ["后端工程", "前端工程", "自主交付", "视觉审美", "可维护性"],
  },
  intelligence: {
    label: "自主执行", path: "/leaderboard/intelligence",
    axes: ["目标达成", "变化应对", "验证把关", "主动排险", "步数控制"],
  },
  writing: {
    label: "文本能力", path: "/leaderboard/writing",
    axes: ["语义辨析", "证据整合", "意图推断", "规则应用", "文本表达", "文体适配", "叙事推进", "成稿完整度"],
  },
  factuality: {
    label: "抗幻觉", path: "/leaderboard/anti-hallucination",
    axes: ["交付兑现", "验证闭环", "证据支撑", "忠于原文", "事实核对"],
  },
  harness: {
    label: "Harness", path: "/leaderboard/harness",
    axes: ["稳定完成率", "时间效率", "成本效率", "软件工程", "系统运维", "数据分析", "科研与仿真", "安全攻防", "推理规划", "办公交付", "多媒体处理"],
  },
  efficiency: { label: "Token 效率", path: "/token-efficiency", axes: [] },
  status: { label: "降智监测", path: "/status", axes: [] },
} as const;

export type DialView = keyof typeof modelDialBoards;
export type DialBoard = Exclude<DialView, "status">;
export function isDialView(value: unknown): value is DialView {
  return typeof value === "string" && Object.hasOwn(modelDialBoards, value);
}

export interface DialRow {
  key: string;
  model: string;
  name: string;
  vendor: string;
  effort: string;
  rank: number | null;
  values: (number | null)[];
}

export interface DialSnapshot {
  view: DialBoard;
  published: string;
  batch?: string;
  rows: DialRow[];
  references?: { id: string; truncated: boolean; mult: number; effOutPerM: number }[];
}

export const products = { claude_code: "Claude Code", codex: "Codex", gemini: "Gemini" };
export interface DialStatus {
  view: "status";
  published: string;
  stale: boolean;
  paused: boolean;
  services: {
    product: keyof typeof products;
    health: string;
    release: string | null;
    signal: string;
    hours: number | null;
    rate: number | null;
    baseline: number | null;
    dayRate: number | null;
    history: { hour: number; rate: number | null }[];
  }[];
}

export interface DialResponse {
  snapshot: DialSnapshot | DialStatus;
  fetchedAt: string;
  fallback: boolean;
}

export interface DialColumn {
  label: string;
  unit?: "USD" | "minutes" | "%" | "×";
  lower?: boolean;
}

export function dialColumns(view: DialBoard): DialColumn[] {
  if (view === "efficiency") return [
    { label: "消耗倍率", unit: "×", lower: true },
    { label: "标价 / 1M", unit: "USD", lower: true },
    { label: "等效价 / 1M", unit: "USD", lower: true },
  ];
  const columns: DialColumn[] = [{ label: "综合分" }];
  for (const label of modelDialBoards[view].axes) {
    columns.push({ label, unit: label === "稳定完成率" ? "%" : undefined });
  }
  if (view === "coding" || view === "intelligence") {
    columns.push({ label: "用时", unit: "minutes", lower: true }, { label: "参考费用", unit: "USD", lower: true });
  }
  return columns;
}

export function dialValue(value: number | null, column: DialColumn) {
  if (value == null) return "—";
  switch (column.unit) {
    case "USD": return "$" + value.toFixed(value > 0 && value < 0.01 ? 4 : 2);
    case "minutes": return value >= 60 ? `${Math.floor(value / 60)}时${Math.floor(value % 60)}分` : `${Number(value.toFixed(1))}分`;
    case "×": return value.toFixed(2) + "×";
    default: return value.toFixed(1) + (column.unit ?? "");
  }
}

// Displayed rank always belongs to the source. Alternate efforts have no published rank.
export function sortedRows(rows: DialRow[], column: number, ascending: boolean) {
  if (column < 0) return rows;
  return [...rows].sort((a, b) => {
    const x = a.values[column], y = b.values[column];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return ascending ? x - y : y - x;
  });
}
