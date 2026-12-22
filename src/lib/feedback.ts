export const FEEDBACK_CATEGORIES = ["ux", "bug", "feature", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_STATUSES = ["open", "in_progress", "resolved", "dismissed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export interface FeedbackRecord {
  id: number;
  userId: number | null;
  username: string;
  teamAlias: string;
  category: FeedbackCategory;
  pagePath: string;
  content: string;
  status: FeedbackStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface FeedbackCounts {
  all: number;
  open: number;
  in_progress: number;
  resolved: number;
  dismissed: number;
}

export const FEEDBACK_CATEGORY_META: Record<FeedbackCategory, { label: string; hint: string }> = {
  ux: { label: "体验建议", hint: "排版、交互流程或文案不顺手" },
  bug: { label: "问题反馈", hint: "报错、数据异常或页面显示问题" },
  feature: { label: "功能想法", hint: "希望新增或改进的能力" },
  other: { label: "其他", hint: "其他意见或想说的话" },
};

export const FEEDBACK_STATUS_META: Record<FeedbackStatus, { label: string; tone: "warn" | "cyan" | "" }> = {
  open: { label: "待处理", tone: "warn" },
  in_progress: { label: "处理中", tone: "cyan" },
  resolved: { label: "已解决", tone: "cyan" },
  dismissed: { label: "暂不处理", tone: "" },
};

export function describeFeedbackPage(path: string): string {
  if (!path) return "";
  if (path === "/") return "总览";
  if (path.startsWith("/ai/quota")) return "共享额度";
  if (path.startsWith("/ai/usage")) return "用量分析";
  if (path.startsWith("/ai/codex-connector")) return "Codex 额度";
  if (path.startsWith("/ai")) return "账户额度";
  if (path.startsWith("/finance") || path.startsWith("/subscriptions")) return "订阅与账单";
  if (path.startsWith("/discover/rankings")) return "AI 榜单与比价";
  if (path.startsWith("/discover/modeldial")) return "模型实测";
  if (path.startsWith("/discover/news")) return "AI 早报与渠道";
  if (path.startsWith("/discover/skills")) return "Skill 仓库";
  if (path.startsWith("/discover")) return "AI 选型";
  if (path.startsWith("/resources") || path.startsWith("/information") || path.startsWith("/share")) return "资料与动态";
  if (path.startsWith("/team")) return "团队排行";
  if (path.startsWith("/settings/admin")) return "管理后台";
  if (path.startsWith("/settings/system")) return "同步与备份";
  if (path.startsWith("/settings")) return "资料与安全";
  return path;
}
