import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CustomEmojiValidationError, processCustomEmojiBuffer } from "@/lib/podium-custom-emoji-server";
import { MAX_CUSTOM_EMOJI_BYTES, MAX_CUSTOM_TGS_BYTES } from "@/lib/podium-emojis";

describe("podium custom emoji format validation", () => {
  it("accepts and normalizes valid PNG, GIF, WebP, and TGS buffers", async () => {
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 22, g: 104, b: 93, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const processedPng = await processCustomEmojiBuffer(pngBuf);
    expect(processedPng.format).toBe("webp");
    expect(processedPng.mimeType).toBe("image/webp");
    expect(processedPng.contentHash).toHaveLength(24);

    const gifBuf = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 255, g: 160, b: 0, alpha: 1 } },
    })
      .gif()
      .toBuffer();
    const processedGif = await processCustomEmojiBuffer(gifBuf);
    expect(processedGif.format).toBe("webp");

    const webpBuf = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 60, g: 120, b: 240, alpha: 1 } },
    })
      .webp()
      .toBuffer();
    const processedWebp = await processCustomEmojiBuffer(webpBuf);
    expect(processedWebp.format).toBe("webp");

    const tgsBuf = gzipSync(
      Buffer.from(JSON.stringify({ v: "5.5.2", fr: 60, ip: 0, op: 60, w: 512, h: 512, layers: [{}] })),
    );
    const processedTgs = await processCustomEmojiBuffer(tgsBuf);
    expect(processedTgs.format).toBe("tgs");
    expect(processedTgs.mimeType).toBe("application/x-tgsticker");
  });

  it("rejects disguised SVG/text, oversized files, invalid gzip, and non-Lottie JSON", async () => {
    await expect(processCustomEmojiBuffer(Buffer.alloc(0))).rejects.toThrow(CustomEmojiValidationError);
    await expect(processCustomEmojiBuffer(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).rejects.toThrow(
      CustomEmojiValidationError,
    );
    await expect(processCustomEmojiBuffer(Buffer.from("not-an-image"))).rejects.toThrow(CustomEmojiValidationError);

    const oversized = Buffer.alloc(MAX_CUSTOM_EMOJI_BYTES + 1, 0);
    await expect(processCustomEmojiBuffer(oversized)).rejects.toThrow(CustomEmojiValidationError);

    const badGzip = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff]);
    await expect(processCustomEmojiBuffer(badGzip)).rejects.toThrow(CustomEmojiValidationError);

    const oversizedTgs = Buffer.alloc(MAX_CUSTOM_TGS_BYTES + 10, 0);
    oversizedTgs[0] = 0x1f;
    oversizedTgs[1] = 0x8b;
    await expect(processCustomEmojiBuffer(oversizedTgs)).rejects.toThrow(CustomEmojiValidationError);

    const nonLottieTgs = gzipSync(Buffer.from(JSON.stringify({ hello: "world" })));
    await expect(processCustomEmojiBuffer(nonLottieTgs)).rejects.toThrow(CustomEmojiValidationError);
  });
});
