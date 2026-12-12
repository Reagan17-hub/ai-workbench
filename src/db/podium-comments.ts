import { boardAvatarUrl, getIdentityDb } from "@/db/identity";
import { getServerCustomEmojisByIds } from "@/db/podium-custom-emojis";
import {
  MAX_COMMENTS_PER_BUCKET_PER_USER,
  MAX_COMMENTS_PER_MINUTE,
  MAX_VISIBLE_COMMENTS,
  PODIUM_METRICS,
  validatePodiumCommentPayload,
  type PodiumCommentRecord,
  type PodiumCommentScope,
  type PodiumCommentsResponse,
  type PodiumMetric,
} from "@/lib/podium-comments";
import {
  isCustomEmojiToken,
  parseCustomEmojiId,
  PODIUM_EMOJI_MAP,
  type ResolvedCommentEmoji,
} from "@/lib/podium-emojis";
import { usagePeriods, type UsagePeriod } from "@/lib/usage-analytics";
import { isCalendarDate } from "@/lib/validation";

export class PodiumCommentRateLimitError extends Error {
  constructor(message = "发弹幕太快啦，请稍后再试") {
    super(message);
    this.name = "PodiumCommentRateLimitError";
  }
}

export class PodiumCommentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PodiumCommentValidationError";
  }
}

export function assertValidPodiumScope(scope: PodiumCommentScope): void {
  if (!Object.hasOwn(usagePeriods, scope.period)) {
    throw new PodiumCommentValidationError("统计周期无效");
  }
  if (!PODIUM_METRICS.includes(scope.metric)) {
    throw new PodiumCommentValidationError("排行指标无效");
  }
  if (!isCalendarDate(scope.rangeStart) || !isCalendarDate(scope.rangeEnd) || scope.rangeStart > scope.rangeEnd) {
    throw new PodiumCommentValidationError("统计日期范围无效");
  }
  if (!Number.isInteger(scope.targetUserId) || scope.targetUserId <= 0) {
    throw new PodiumCommentValidationError("榜首成员标识无效");
  }
}

function parseStoredEmojis(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is string => typeof id === "string" && (PODIUM_EMOJI_MAP.has(id) || isCustomEmojiToken(id)),
    );
  } catch {
    return [];
  }
}

function resolveEmojiTokens(
  tokens: readonly string[],
  customMap: ReadonlyMap<number, { id: number; label: string; format: "webp" | "tgs"; assetUrl: string }>,
): ResolvedCommentEmoji[] {
  const resolved: ResolvedCommentEmoji[] = [];
  for (const token of tokens) {
    const builtin = PODIUM_EMOJI_MAP.get(token);
    if (builtin) {
      resolved.push({
        id: builtin.id,
        kind: "default",
        format: "tgs",
        label: builtin.label,
        assetUrl: builtin.assetPath,
        fallbackChar: builtin.char,
      });
      continue;
    }
    const customId = parseCustomEmojiId(token);
    if (customId !== null) {
      const custom = customMap.get(customId);
      if (custom) {
        resolved.push({
          id: token,
          kind: "custom",
          format: custom.format,
          label: custom.label,
          assetUrl: custom.assetUrl,
        });
      }
    }
  }
  return resolved;
}

function mapCommentRow(
  row: Record<string, unknown>,
  viewer: { userId: number; isAdmin: boolean },
  customMap: ReadonlyMap<number, { id: number; label: string; format: "webp" | "tgs"; assetUrl: string }>,
): PodiumCommentRecord {
  const authorUserId = row.author_user_id == null ? null : Number(row.author_user_id);
  const liveUserId = row.live_user_id == null ? null : Number(row.live_user_id);
  const liveAlias = typeof row.live_team_alias === "string" ? row.live_team_alias : "";
  const liveAvatarData = typeof row.live_avatar_data === "string" ? row.live_avatar_data : "";

  const authorLabel = liveUserId !== null
    ? (liveAlias || `成员 ${String(liveUserId).padStart(2, "0")}`)
    : String(row.author_label_snapshot ?? "已离开成员");

  const authorAvatarUrl = liveUserId !== null && liveAvatarData
    ? boardAvatarUrl(liveUserId, liveAvatarData)
    : undefined;

  const emojis = parseStoredEmojis(row.emojis_json);

  return {
    id: Number(row.id),
    period: String(row.period) as UsagePeriod,
    rangeStart: String(row.range_start),
    rangeEnd: String(row.range_end),
    metric: String(row.metric) as PodiumMetric,
    targetUserId: Number(row.target_user_id),
    authorUserId,
    authorLabel,
    ...(authorAvatarUrl ? { authorAvatarUrl } : {}),
    text: String(row.text ?? ""),
    emojis,
    resolvedEmojis: resolveEmojiTokens(emojis, customMap),
    createdAt: String(row.created_at ?? ""),
    canDelete: (authorUserId !== null && authorUserId === viewer.userId) || viewer.isAdmin,
  };
}

export function listPodiumComments(
  scope: PodiumCommentScope,
  viewer: { userId: number; isAdmin: boolean },
  limit = MAX_VISIBLE_COMMENTS,
): PodiumCommentsResponse {
  assertValidPodiumScope(scope);
  const db = getIdentityDb();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));

  const rows = db.prepare(`
    SELECT c.id, c.period, c.range_start, c.range_end, c.metric, c.target_user_id,
           c.author_user_id, c.author_label_snapshot, c.text, c.emojis_json, c.created_at,
           u.id AS live_user_id, u.team_alias AS live_team_alias, u.avatar_data AS live_avatar_data
    FROM podium_comments c
    LEFT JOIN users u ON u.id = c.author_user_id AND u.disabled_at IS NULL
    WHERE c.period = ? AND c.range_start = ? AND c.range_end = ? AND c.metric = ? AND c.target_user_id = ?
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT ?
  `).all(
    scope.period,
    scope.rangeStart,
    scope.rangeEnd,
    scope.metric,
    scope.targetUserId,
    safeLimit,
  ) as Array<Record<string, unknown>>;

  const countRow = db.prepare(`
    SELECT COUNT(*) AS count
    FROM podium_comments
    WHERE period = ? AND range_start = ? AND range_end = ? AND metric = ? AND target_user_id = ?
  `).get(
    scope.period,
    scope.rangeStart,
    scope.rangeEnd,
    scope.metric,
    scope.targetUserId,
  ) as { count?: number } | undefined;

  const customIds: number[] = [];
  for (const row of rows) {
    for (const token of parseStoredEmojis(row.emojis_json)) {
      const customId = parseCustomEmojiId(token);
      if (customId !== null) customIds.push(customId);
    }
  }
  const customMap = getServerCustomEmojisByIds(customIds);

  return {
    items: rows.map((row) => mapCommentRow(row, viewer, customMap)),
    totalCount: Number(countRow?.count ?? 0),
  };
}

export function createPodiumComment(
  input: PodiumCommentScope & {
    authorUserId: number;
    authorLabel: string;
    authorIsAdmin?: boolean;
    text?: string;
    emojis?: string[];
  },
  nowMs = Date.now(),
): { item: PodiumCommentRecord; totalCount: number } {
  assertValidPodiumScope(input);
  const validated = validatePodiumCommentPayload({ text: input.text, emojis: input.emojis });
  if (!validated.ok) {
    throw new PodiumCommentValidationError(validated.error);
  }

  const db = getIdentityDb();
  const nowIso = new Date(nowMs).toISOString();
  const minuteAgoIso = new Date(nowMs - 60_000).toISOString();
  const labelSnapshot = (input.authorLabel || `成员 ${String(input.authorUserId).padStart(2, "0")}`).slice(0, 64);

  db.exec("BEGIN IMMEDIATE");
  try {
    const targetExists = db.prepare("SELECT 1 FROM users WHERE id = ? AND disabled_at IS NULL").get(input.targetUserId);
    if (!targetExists) {
      throw new PodiumCommentValidationError("找不到该排行成员");
    }

    const customIds = validated.emojis
      .map((token) => parseCustomEmojiId(token))
      .filter((id): id is number => id !== null);
    const customMap = getServerCustomEmojisByIds(customIds);
    for (const customId of customIds) {
      if (!customMap.has(customId)) {
        throw new PodiumCommentValidationError("包含不存在或已删除的自制表情");
      }
    }

    const minuteRow = db.prepare(
      "SELECT COUNT(*) AS count FROM podium_comments WHERE author_user_id = ? AND created_at >= ?",
    ).get(input.authorUserId, minuteAgoIso) as { count?: number } | undefined;

    if (Number(minuteRow?.count ?? 0) >= MAX_COMMENTS_PER_MINUTE) {
      throw new PodiumCommentRateLimitError("发弹幕太快啦，每分钟最多 3 条，请稍后再试");
    }

    const bucketRow = db.prepare(`
      SELECT COUNT(*) AS count
      FROM podium_comments
      WHERE author_user_id = ? AND period = ? AND range_start = ? AND range_end = ? AND metric = ? AND target_user_id = ?
    `).get(
      input.authorUserId,
      input.period,
      input.rangeStart,
      input.rangeEnd,
      input.metric,
      input.targetUserId,
    ) as { count?: number } | undefined;

    if (Number(bucketRow?.count ?? 0) >= MAX_COMMENTS_PER_BUCKET_PER_USER) {
      throw new PodiumCommentRateLimitError(`本期对该榜首的留言已达上限（${MAX_COMMENTS_PER_BUCKET_PER_USER} 条）`);
    }

    const result = db.prepare(`
      INSERT INTO podium_comments (
        period, range_start, range_end, metric, target_user_id,
        author_user_id, author_label_snapshot, text, emojis_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.period,
      input.rangeStart,
      input.rangeEnd,
      input.metric,
      input.targetUserId,
      input.authorUserId,
      labelSnapshot,
      validated.text,
      JSON.stringify(validated.emojis),
      nowIso,
    );

    const insertedId = Number(result.lastInsertRowid);
    const row = db.prepare(`
      SELECT c.id, c.period, c.range_start, c.range_end, c.metric, c.target_user_id,
             c.author_user_id, c.author_label_snapshot, c.text, c.emojis_json, c.created_at,
             u.id AS live_user_id, u.team_alias AS live_team_alias, u.avatar_data AS live_avatar_data
      FROM podium_comments c
      LEFT JOIN users u ON u.id = c.author_user_id AND u.disabled_at IS NULL
      WHERE c.id = ?
    `).get(insertedId) as Record<string, unknown> | undefined;

    const countRow = db.prepare(`
      SELECT COUNT(*) AS count
      FROM podium_comments
      WHERE period = ? AND range_start = ? AND range_end = ? AND metric = ? AND target_user_id = ?
    `).get(
      input.period,
      input.rangeStart,
      input.rangeEnd,
      input.metric,
      input.targetUserId,
    ) as { count?: number } | undefined;

    db.exec("COMMIT");
    if (!row) {
      throw new Error("评论写入后读取失败");
    }

    return {
      item: mapCommentRow(row, { userId: input.authorUserId, isAdmin: Boolean(input.authorIsAdmin) }, customMap),
      totalCount: Number(countRow?.count ?? 1),
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function deletePodiumComment(
  commentId: number,
  actor: { userId: number; isAdmin: boolean },
): "deleted" | "not_found" | "forbidden" {
  if (!Number.isInteger(commentId) || commentId <= 0) {
    return "not_found";
  }
  const db = getIdentityDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT id, author_user_id FROM podium_comments WHERE id = ?").get(commentId) as
      | { id: number; author_user_id: number | null }
      | undefined;

    if (!row) {
      db.exec("ROLLBACK");
      return "not_found";
    }

    const authorId = row.author_user_id == null ? null : Number(row.author_user_id);
    if (authorId !== actor.userId && !actor.isAdmin) {
      db.exec("ROLLBACK");
      return "forbidden";
    }

    db.prepare("DELETE FROM podium_comments WHERE id = ?").run(commentId);
    db.exec("COMMIT");
    return "deleted";
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
