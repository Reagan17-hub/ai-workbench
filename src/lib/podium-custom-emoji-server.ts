import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import sharp from "sharp";
import {
  MAX_CUSTOM_EMOJI_BYTES,
  MAX_CUSTOM_TGS_BYTES,
  type CustomEmojiFormat,
} from "@/lib/podium-emojis";

export class CustomEmojiValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "CustomEmojiValidationError";
    this.status = status;
  }
}

type SniffedFormat = "png" | "gif" | "webp" | "tgs";

function sniffEmojiFormat(bytes: Buffer): SniffedFormat | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
    return "png";
  }
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6))) {
    return "gif";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return "tgs";
  }
  return null;
}

function isValidLottiePayload(obj: unknown): obj is Record<string, unknown> {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return false;
  const record = obj as Record<string, unknown>;
  return (
    typeof record.w === "number" &&
    Number.isFinite(record.w) &&
    record.w > 0 &&
    typeof record.h === "number" &&
    Number.isFinite(record.h) &&
    record.h > 0 &&
    Array.isArray(record.layers) &&
    record.layers.length > 0
  );
}

export interface ProcessedCustomEmoji {
  format: CustomEmojiFormat;
  mimeType: string;
  buffer: Buffer;
  contentHash: string;
}

export async function processCustomEmojiBuffer(bytes: Buffer): Promise<ProcessedCustomEmoji> {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new CustomEmojiValidationError("表情文件不能为空", 400);
  }
  if (bytes.length > MAX_CUSTOM_EMOJI_BYTES) {
    throw new CustomEmojiValidationError("文件过大，单张表情不能超过 2 MB", 413);
  }

  const sniffed = sniffEmojiFormat(bytes);
  if (!sniffed) {
    throw new CustomEmojiValidationError("格式不支持：仅允许 PNG、WebP、GIF 动图或 Telegram .tgs", 400);
  }

  if (sniffed === "tgs") {
    if (bytes.length > MAX_CUSTOM_TGS_BYTES) {
      throw new CustomEmojiValidationError(".tgs 动效文件不能超过 512 KB", 413);
    }
    let parsed: unknown;
    try {
      const decompressed = gunzipSync(bytes, { maxOutputLength: 2 * 1024 * 1024 });
      parsed = JSON.parse(decompressed.toString("utf8"));
    } catch {
      throw new CustomEmojiValidationError("无法解析 .tgs 动效文件，请确认是有效的 Telegram 动图包", 400);
    }
    if (!isValidLottiePayload(parsed)) {
      throw new CustomEmojiValidationError("无效的 .tgs Lottie 动效结构", 400);
    }
    const cleanGzip = gzipSync(Buffer.from(JSON.stringify(parsed), "utf8"), { level: 9 });
    if (cleanGzip.length > MAX_CUSTOM_TGS_BYTES) {
      throw new CustomEmojiValidationError(".tgs 动效文件不能超过 512 KB", 413);
    }
    return {
      format: "tgs",
      mimeType: "application/x-tgsticker",
      buffer: cleanGzip,
      contentHash: createHash("sha256").update(cleanGzip).digest("hex").slice(0, 24),
    };
  }

  try {
    const meta = await sharp(bytes, { animated: true, limitInputPixels: 25_000_000 }).metadata();
    if (!meta.width || !meta.height || (meta.pages && meta.pages > 300)) {
      throw new CustomEmojiValidationError("图片尺寸或帧数超出限制（最多 300 帧）", 400);
    }

    let webpBuffer = await sharp(bytes, { animated: true, limitInputPixels: 25_000_000 })
      .autoOrient()
      .resize(160, 160, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();

    if (webpBuffer.length > 512 * 1024) {
      webpBuffer = await sharp(bytes, { animated: true, limitInputPixels: 25_000_000 })
        .autoOrient()
        .resize(128, 128, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 68, effort: 4 })
        .toBuffer();
    }

    if (webpBuffer.length > 512 * 1024) {
      throw new CustomEmojiValidationError("压缩后表情体积仍过大，请缩短帧数或降低分辨率", 413);
    }

    return {
      format: "webp",
      mimeType: "image/webp",
      buffer: webpBuffer,
      contentHash: createHash("sha256").update(webpBuffer).digest("hex").slice(0, 24),
    };
  } catch (error) {
    if (error instanceof CustomEmojiValidationError) throw error;
    throw new CustomEmojiValidationError("无法处理该图片，请确认是有效的 PNG、WebP 或 GIF 文件", 400);
  }
}
