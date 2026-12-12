export type PodiumEmojiCategory = "celebrate" | "respect" | "fun" | "vibe";
export type CustomEmojiFormat = "webp" | "tgs";

export interface PodiumEmojiDef {
  id: string;
  char: string;
  label: string;
  category: PodiumEmojiCategory;
  assetPath: string;
}

export const PODIUM_EMOJI_TABS = [
  { id: "default", label: "默认" },
  { id: "custom", label: "自制分享" },
] as const;

export type PodiumEmojiTab = (typeof PODIUM_EMOJI_TABS)[number]["id"];

export const MAX_CUSTOM_EMOJIS_PER_USER = 5;
export const MAX_CUSTOM_EMOJI_BYTES = 2 * 1024 * 1024;
export const MAX_CUSTOM_TGS_BYTES = 512 * 1024;
export const MAX_CUSTOM_EMOJI_LABEL_LENGTH = 12;
export const MAX_LOCAL_CUSTOM_EMOJIS = 24;
export const CUSTOM_EMOJI_ACCEPT = ".png,.webp,.gif,.tgs,image/png,image/webp,image/gif";
export const CUSTOM_EMOJI_FORMAT_HINT = "支持 PNG、WebP、GIF 动图或 Telegram .tgs（≤ 2 MB，.tgs ≤ 512 KB）";

export const CUSTOM_EMOJI_TOKEN_RE = /^custom:([1-9]\d*)$/;

export function isCustomEmojiToken(id: string): boolean {
  return CUSTOM_EMOJI_TOKEN_RE.test(id);
}

export function parseCustomEmojiId(id: string): number | null {
  const match = CUSTOM_EMOJI_TOKEN_RE.exec(id);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function formatCustomEmojiToken(id: number): string {
  return `custom:${id}`;
}

export function sanitizeCustomEmojiLabel(raw: string): string {
  const cleaned = raw
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "自制表情";
  return Array.from(cleaned).slice(0, MAX_CUSTOM_EMOJI_LABEL_LENGTH).join("").trim() || "自制表情";
}

export interface ServerCustomEmojiRecord {
  id: number;
  token: string;
  label: string;
  format: CustomEmojiFormat;
  assetUrl: string;
  ownerUserId: number;
  ownerLabel: string;
  createdAt: string;
  canDelete: boolean;
}

export interface ServerCustomEmojisResponse {
  items: ServerCustomEmojiRecord[];
  myCount: number;
  maxPerUser: number;
}

export interface ResolvedCommentEmoji {
  id: string;
  kind: "default" | "custom";
  format: CustomEmojiFormat;
  label: string;
  assetUrl: string;
  fallbackChar?: string;
}

const RAW_EMOJIS: readonly Omit<PodiumEmojiDef, "assetPath">[] = [
  { id: "1f389", char: "🎉", label: "拉花庆祝", category: "celebrate" },
  { id: "1f525", char: "🔥", label: "火热开烧", category: "celebrate" },
  { id: "1f451", char: "👑", label: "王者加冕", category: "celebrate" },
  { id: "1f3c6", char: "🏆", label: "冠军奖杯", category: "celebrate" },
  { id: "1f680", char: "🚀", label: "起飞冲刺", category: "celebrate" },
  { id: "2728", char: "✨", label: "闪耀全场", category: "celebrate" },
  { id: "1f4af", char: "💯", label: "满分表现", category: "celebrate" },
  { id: "1f44f", char: "👏", label: "疯狂鼓掌", category: "celebrate" },
  { id: "1f973", char: "🥳", label: "派对狂欢", category: "celebrate" },

  { id: "1fae1", char: "🫡", label: "致敬大佬", category: "respect" },
  { id: "1f92f", char: "🤯", label: "炸裂震撼", category: "respect" },
  { id: "1f929", char: "🤩", label: "星星眼", category: "respect" },
  { id: "1f60e", char: "😎", label: "酷炫拿捏", category: "respect" },
  { id: "1f4aa", char: "💪", label: "硬核实力", category: "respect" },
  { id: "1f44d", char: "👍", label: "给力点赞", category: "respect" },
  { id: "1f64f", char: "🙏", label: "膜拜大佬", category: "respect" },
  { id: "2764_fe0f", char: "❤️", label: "比心支持", category: "respect" },

  { id: "1f602", char: "😂", label: "笑死我了", category: "fun" },
  { id: "1f923", char: "🤣", label: "满地打滚", category: "fun" },
  { id: "1f62d", char: "😭", label: "卷哭我了", category: "fun" },
  { id: "1f921", char: "🤡", label: "小丑竟是我", category: "fun" },
  { id: "1f47b", char: "👻", label: "摸鱼幽灵", category: "fun" },
  { id: "1f4a3", char: "💣", label: "核爆输出", category: "fun" },
  { id: "1f631", char: "😱", label: "震惊全场", category: "fun" },

  { id: "26a1", char: "⚡", label: "极速狂飙", category: "vibe" },
  { id: "1f4b8", char: "💸", label: "经费燃烧", category: "vibe" },
  { id: "1f916", char: "🤖", label: "AI战神", category: "vibe" },
  { id: "1f9e0", char: "🧠", label: "最强大脑", category: "vibe" },
  { id: "2615", char: "☕", label: "续命咖啡", category: "vibe" },
  { id: "1f31f", char: "🌟", label: "高光时刻", category: "vibe" },
];

export const PODIUM_EMOJIS: readonly PodiumEmojiDef[] = RAW_EMOJIS.map((item) => ({
  ...item,
  assetPath: `/emojis/noto/${item.id}.tgs`,
}));

export const PODIUM_EMOJI_MAP: ReadonlyMap<string, PodiumEmojiDef> = new Map(
  PODIUM_EMOJIS.map((item) => [item.id, item]),
);

export function getPodiumEmoji(id: string): PodiumEmojiDef | undefined {
  return PODIUM_EMOJI_MAP.get(id);
}
