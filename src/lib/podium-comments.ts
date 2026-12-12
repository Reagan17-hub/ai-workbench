import {
  isCustomEmojiToken,
  PODIUM_EMOJI_MAP,
  type ResolvedCommentEmoji,
} from "@/lib/podium-emojis";
import type { UsagePeriod } from "@/lib/usage-analytics";

export const PODIUM_METRICS = ["tokens", "requests"] as const;
export type PodiumMetric = (typeof PODIUM_METRICS)[number];

export const MAX_COMMENT_VISUAL_UNITS = 30;
export const MAX_COMMENT_EMOJIS = 3;
export const MAX_COMMENTS_PER_MINUTE = 3;
export const MAX_COMMENTS_PER_BUCKET_PER_USER = 10;
export const MAX_VISIBLE_COMMENTS = 80;

export interface PodiumCommentScope {
  period: UsagePeriod;
  rangeStart: string;
  rangeEnd: string;
  metric: PodiumMetric;
  targetUserId: number;
}

// The end of the current week/month grows each day. Only the start identifies the period.
export function podiumScopeKey(scope: PodiumCommentScope) {
  return `${scope.period}:${scope.rangeStart}:${scope.metric}:${scope.targetUserId}`;
}

export interface PodiumCommentRecord {
  id: number;
  period: UsagePeriod;
  rangeStart: string;
  rangeEnd: string;
  metric: PodiumMetric;
  targetUserId: number;
  authorUserId: number | null;
  authorLabel: string;
  authorAvatarUrl?: string;
  text: string;
  emojis: string[];
  resolvedEmojis?: ResolvedCommentEmoji[];
  createdAt: string;
  canDelete: boolean;
}

export interface PodiumCommentsResponse {
  items: PodiumCommentRecord[];
  totalCount: number;
}

const WIDE_GRAPHEME_RE =
  /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\p{Extended_Pictographic}|[\u3000-\u303F\uFF00-\uFFEF]/u;

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

const graphemeSegmenter: SegmenterLike | null =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh-CN", { granularity: "grapheme" })
    : null;

export function splitGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

/**
 * Strip control/bidi characters, collapse runs of whitespace/newlines to a single space, and trim.
 */
export function sanitizeCommentText(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Visual width units for one grapheme cluster:
 * CJK / Kana / Hangul / Fullwidth / Emoji = 2 units; ASCII & half-width = 1 unit.
 */
export function graphemeVisualUnits(grapheme: string): number {
  return WIDE_GRAPHEME_RE.test(grapheme) ? 2 : 1;
}

export function countVisualUnits(text: string): number {
  let total = 0;
  for (const grapheme of splitGraphemes(text)) {
    total += graphemeVisualUnits(grapheme);
  }
  return total;
}

export function truncateToVisualUnits(text: string, maxUnits = MAX_COMMENT_VISUAL_UNITS): string {
  if (maxUnits <= 0 || !text) return "";
  let total = 0;
  let result = "";
  for (const grapheme of splitGraphemes(text)) {
    const units = graphemeVisualUnits(grapheme);
    if (total + units > maxUnits) break;
    result += grapheme;
    total += units;
  }
  return result;
}

export type CommentPayloadValidation =
  | { ok: true; text: string; emojis: string[]; visualUnits: number }
  | { ok: false; error: string; visualUnits: number };

export function validatePodiumCommentPayload(input: {
  text?: string;
  emojis?: string[];
}): CommentPayloadValidation {
  const text = sanitizeCommentText(input.text ?? "");
  const visualUnits = countVisualUnits(text);
  const rawEmojis = Array.isArray(input.emojis) ? input.emojis : [];

  if (rawEmojis.length > MAX_COMMENT_EMOJIS) {
    return {
      ok: false,
      error: `每条评论最多附带 ${MAX_COMMENT_EMOJIS} 个动态表情`,
      visualUnits,
    };
  }

  const emojis: string[] = [];
  for (const rawId of rawEmojis) {
    if (typeof rawId !== "string" || (!PODIUM_EMOJI_MAP.has(rawId) && !isCustomEmojiToken(rawId))) {
      return {
        ok: false,
        error: "包含未收录的表情包",
        visualUnits,
      };
    }
    emojis.push(rawId);
  }

  if (text.length === 0 && emojis.length === 0) {
    return {
      ok: false,
      error: "请输入评论文字或选择动态表情",
      visualUnits,
    };
  }

  if (visualUnits > MAX_COMMENT_VISUAL_UNITS) {
    return {
      ok: false,
      error: `文字长度超过上限（${visualUnits}/${MAX_COMMENT_VISUAL_UNITS} 视觉单位，约 15 汉字或 30 英文字符）`,
      visualUnits,
    };
  }

  return { ok: true, text, emojis, visualUnits };
}
