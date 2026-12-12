"use client";

import {
  MAX_CUSTOM_EMOJI_BYTES,
  MAX_CUSTOM_TGS_BYTES,
  MAX_LOCAL_CUSTOM_EMOJIS,
  sanitizeCustomEmojiLabel,
  type CustomEmojiFormat,
} from "@/lib/podium-emojis";

export interface LocalCustomEmojiRecord {
  id: string;
  label: string;
  format: CustomEmojiFormat;
  mimeType: string;
  bytes: ArrayBuffer;
  createdAt: string;
}

export type ClientEmojiInspectResult =
  | {
      ok: true;
      format: CustomEmojiFormat;
      mimeType: string;
      bytes: ArrayBuffer;
      defaultLabel: string;
      file: File;
    }
  | {
      ok: false;
      error: string;
    };

function sniffClientEmojiBytes(bytes: Uint8Array): { format: CustomEmojiFormat; mimeType: string } | null {
  // PNG
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { format: "webp", mimeType: "image/png" };
  }
  // GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { format: "webp", mimeType: "image/gif" };
  }
  // RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { format: "webp", mimeType: "image/webp" };
  }
  // Gzip (.tgs)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return { format: "tgs", mimeType: "application/x-tgsticker" };
  }
  return null;
}

export async function inspectClientEmojiFile(file: File): Promise<ClientEmojiInspectResult> {
  if (!file || file.size <= 0) {
    return { ok: false, error: "表情文件不能为空" };
  }
  if (file.size > MAX_CUSTOM_EMOJI_BYTES) {
    return { ok: false, error: "文件过大，单张表情不能超过 2 MB" };
  }

  const bytes = await file.arrayBuffer();
  const sniffed = sniffClientEmojiBytes(new Uint8Array(bytes));
  if (!sniffed) {
    return { ok: false, error: "格式不支持：仅允许 PNG、WebP、GIF 动图或 Telegram .tgs" };
  }
  if (sniffed.format === "tgs" && file.size > MAX_CUSTOM_TGS_BYTES) {
    return { ok: false, error: ".tgs 动效文件不能超过 512 KB" };
  }

  const rawName = file.name.replace(/\.[^.]+$/, "");
  return {
    ok: true,
    format: sniffed.format,
    mimeType: sniffed.mimeType,
    bytes,
    defaultLabel: sanitizeCustomEmojiLabel(rawName),
    file,
  };
}

const DB_NAME = "aiw-podium-local-emojis";
const STORE_NAME = "emojis";
const DB_VERSION = 1;

function openLocalEmojiDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("当前浏览器不支持本地存储"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("无法打开本地表情库"));
  });
}

export async function listLocalCustomEmojis(): Promise<LocalCustomEmojiRecord[]> {
  try {
    const db = await openLocalEmojiDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as LocalCustomEmojiRecord[]).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLocalCustomEmoji(input: {
  label: string;
  format: CustomEmojiFormat;
  mimeType: string;
  bytes: ArrayBuffer;
}): Promise<LocalCustomEmojiRecord> {
  const db = await openLocalEmojiDb();
  const existing = await listLocalCustomEmojis();
  if (existing.length >= MAX_LOCAL_CUSTOM_EMOJIS) {
    throw new Error(`本机自留表情最多保存 ${MAX_LOCAL_CUSTOM_EMOJIS} 个，请先删除不需要的表情`);
  }

  const record: LocalCustomEmojiRecord = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: sanitizeCustomEmojiLabel(input.label),
    format: input.format,
    mimeType: input.mimeType,
    bytes: input.bytes,
    createdAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("保存本机自留表情失败"));
  });
  return record;
}

export async function deleteLocalCustomEmoji(id: string): Promise<void> {
  const db = await openLocalEmojiDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("删除本机自留表情失败"));
  });
}
