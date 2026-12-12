export type PodiumEmojiCategory = "celebrate" | "respect" | "fun" | "vibe";

export interface PodiumEmojiDef {
  id: string;
  char: string;
  label: string;
  category: PodiumEmojiCategory;
  assetPath: string;
}

export const PODIUM_EMOJI_CATEGORIES: readonly { id: PodiumEmojiCategory; label: string }[] = [
  { id: "celebrate", label: "庆祝" },
  { id: "respect", label: "膜拜" },
  { id: "fun", label: "整活" },
  { id: "vibe", label: "氛围" },
] as const;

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
