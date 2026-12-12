import { getIdentityDb } from "@/db/identity";
import {
  formatCustomEmojiToken,
  MAX_CUSTOM_EMOJIS_PER_USER,
  sanitizeCustomEmojiLabel,
  type CustomEmojiFormat,
  type ServerCustomEmojiRecord,
  type ServerCustomEmojisResponse,
} from "@/lib/podium-emojis";

export class CustomEmojiQuotaError extends Error {
  constructor(message = `每人最多上传 ${MAX_CUSTOM_EMOJIS_PER_USER} 个表情到服务器，可先删除旧表情释放名额`) {
    super(message);
    this.name = "CustomEmojiQuotaError";
  }
}

export function customEmojiAssetUrl(id: number, contentHash: string): string {
  return `/api/team-podium-emojis/${id}/asset?v=${contentHash}`;
}

function mapCustomEmojiRow(
  row: Record<string, unknown>,
  viewer: { userId: number; isAdmin: boolean },
): ServerCustomEmojiRecord {
  const id = Number(row.id);
  const ownerUserId = Number(row.owner_user_id);
  const liveUserId = row.live_user_id == null ? null : Number(row.live_user_id);
  const liveAlias = typeof row.live_team_alias === "string" ? row.live_team_alias : "";
  const ownerLabel = liveUserId !== null
    ? (liveAlias || `成员 ${String(liveUserId).padStart(2, "0")}`)
    : String(row.owner_label_snapshot ?? "团队成员");
  const format = row.format === "tgs" ? "tgs" : "webp";

  return {
    id,
    token: formatCustomEmojiToken(id),
    label: String(row.label ?? "自制表情"),
    format,
    assetUrl: customEmojiAssetUrl(id, String(row.content_hash ?? "")),
    ownerUserId,
    ownerLabel,
    createdAt: String(row.created_at ?? ""),
    canDelete: ownerUserId === viewer.userId || viewer.isAdmin,
  };
}

export function listServerCustomEmojis(viewer: {
  userId: number;
  isAdmin: boolean;
}): ServerCustomEmojisResponse {
  const db = getIdentityDb();
  const rows = db.prepare(`
    SELECT e.id, e.owner_user_id, e.owner_label_snapshot, e.label, e.format,
           e.content_hash, e.created_at,
           u.id AS live_user_id, u.team_alias AS live_team_alias
    FROM podium_custom_emojis e
    LEFT JOIN users u ON u.id = e.owner_user_id AND u.disabled_at IS NULL
    ORDER BY e.created_at DESC, e.id DESC
  `).all() as Array<Record<string, unknown>>;

  const items = rows.map((row) => mapCustomEmojiRow(row, viewer));
  const myCount = items.filter((item) => item.ownerUserId === viewer.userId).length;

  return {
    items,
    myCount,
    maxPerUser: MAX_CUSTOM_EMOJIS_PER_USER,
  };
}

export function createServerCustomEmoji(
  input: {
    ownerUserId: number;
    ownerLabel: string;
    ownerIsAdmin?: boolean;
    label: string;
    format: CustomEmojiFormat;
    mimeType: string;
    buffer: Buffer;
    contentHash: string;
  },
  nowMs = Date.now(),
): { item: ServerCustomEmojiRecord; myCount: number; maxPerUser: number } {
  const db = getIdentityDb();
  const cleanLabel = sanitizeCustomEmojiLabel(input.label);
  const labelSnapshot = (input.ownerLabel || `成员 ${String(input.ownerUserId).padStart(2, "0")}`).slice(0, 64);
  const nowIso = new Date(nowMs).toISOString();
  const dataBase64 = input.buffer.toString("base64");

  db.exec("BEGIN IMMEDIATE");
  try {
    const countRow = db.prepare(
      "SELECT COUNT(*) AS count FROM podium_custom_emojis WHERE owner_user_id = ?",
    ).get(input.ownerUserId) as { count?: number } | undefined;

    const existingCount = Number(countRow?.count ?? 0);
    if (existingCount >= MAX_CUSTOM_EMOJIS_PER_USER) {
      throw new CustomEmojiQuotaError();
    }

    const result = db.prepare(`
      INSERT INTO podium_custom_emojis (
        owner_user_id, owner_label_snapshot, label, format, mime_type,
        data_base64, content_hash, size_bytes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.ownerUserId,
      labelSnapshot,
      cleanLabel,
      input.format,
      input.mimeType,
      dataBase64,
      input.contentHash,
      input.buffer.byteLength,
      nowIso,
    );

    const insertedId = Number(result.lastInsertRowid);
    const row = db.prepare(`
      SELECT e.id, e.owner_user_id, e.owner_label_snapshot, e.label, e.format,
             e.content_hash, e.created_at,
             u.id AS live_user_id, u.team_alias AS live_team_alias
      FROM podium_custom_emojis e
      LEFT JOIN users u ON u.id = e.owner_user_id AND u.disabled_at IS NULL
      WHERE e.id = ?
    `).get(insertedId) as Record<string, unknown> | undefined;

    db.exec("COMMIT");
    if (!row) {
      throw new Error("表情保存后读取失败");
    }

    return {
      item: mapCustomEmojiRow(row, { userId: input.ownerUserId, isAdmin: Boolean(input.ownerIsAdmin) }),
      myCount: existingCount + 1,
      maxPerUser: MAX_CUSTOM_EMOJIS_PER_USER,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getServerCustomEmojiAsset(
  id: number,
): { buffer: Buffer; mimeType: string; contentHash: string } | null {
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = getIdentityDb()
    .prepare("SELECT mime_type, data_base64, content_hash FROM podium_custom_emojis WHERE id = ?")
    .get(id) as { mime_type: string; data_base64: string; content_hash: string } | undefined;
  if (!row) return null;
  return {
    buffer: Buffer.from(row.data_base64, "base64"),
    mimeType: row.mime_type,
    contentHash: row.content_hash,
  };
}

export function getServerCustomEmojisByIds(
  ids: readonly number[],
): Map<number, { id: number; label: string; format: CustomEmojiFormat; assetUrl: string }> {
  const uniqueIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const map = new Map<number, { id: number; label: string; format: CustomEmojiFormat; assetUrl: string }>();
  if (uniqueIds.length === 0) return map;

  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = getIdentityDb()
    .prepare(`SELECT id, label, format, content_hash FROM podium_custom_emojis WHERE id IN (${placeholders})`)
    .all(...uniqueIds) as Array<{ id: number; label: string; format: string; content_hash: string }>;

  for (const row of rows) {
    const id = Number(row.id);
    map.set(id, {
      id,
      label: row.label,
      format: row.format === "tgs" ? "tgs" : "webp",
      assetUrl: customEmojiAssetUrl(id, row.content_hash),
    });
  }
  return map;
}

export function deleteServerCustomEmoji(
  id: number,
  actor: { userId: number; isAdmin: boolean },
): "deleted" | "not_found" | "forbidden" {
  if (!Number.isInteger(id) || id <= 0) return "not_found";
  const db = getIdentityDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare("SELECT id, owner_user_id FROM podium_custom_emojis WHERE id = ?")
      .get(id) as { id: number; owner_user_id: number } | undefined;

    if (!row) {
      db.exec("ROLLBACK");
      return "not_found";
    }
    if (Number(row.owner_user_id) !== actor.userId && !actor.isAdmin) {
      db.exec("ROLLBACK");
      return "forbidden";
    }
    db.prepare("DELETE FROM podium_custom_emojis WHERE id = ?").run(id);
    db.exec("COMMIT");
    return "deleted";
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
