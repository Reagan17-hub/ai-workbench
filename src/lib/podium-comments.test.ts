import { describe, expect, it } from "vitest";
import {
  countVisualUnits,
  MAX_COMMENT_EMOJIS,
  MAX_COMMENT_VISUAL_UNITS,
  sanitizeCommentText,
  truncateToVisualUnits,
  validatePodiumCommentPayload,
} from "@/lib/podium-comments";

describe("podium comment visual-width validation", () => {
  it("counts 2 units for CJK/fullwidth characters and 1 unit for ASCII", () => {
    expect(countVisualUnits("你们怎么不蹭AI呢")).toBe(16); // 7*2 + 2*1
    expect(countVisualUnits("Tokens burning!")).toBe(15);
    expect(countVisualUnits("一二三四五六七八九十甲乙丙丁戊")).toBe(30);
    expect(countVisualUnits("Claude日烧1.7亿")).toBe(15); // 6*1 + 2*2 + 3*1 + 1*2
  });

  it("sanitizes control characters and collapses whitespace", () => {
    expect(sanitizeCommentText("  你好\n\t世界\u0007  ")).toBe("你好 世界");
  });

  it("truncates mixed text without exceeding the visual unit budget", () => {
    const truncated = truncateToVisualUnits("一二三四五六七八九十甲乙丙丁戊己", MAX_COMMENT_VISUAL_UNITS);
    expect(truncated).toBe("一二三四五六七八九十甲乙丙丁戊");
    expect(countVisualUnits(truncated)).toBe(30);
  });

  it("validates mixed text, emoji-only payloads, duplicates, and upper limits", () => {
    expect(validatePodiumCommentPayload({ text: "一二三四五六七八九十甲乙丙丁戊", emojis: [] })).toMatchObject({
      ok: true,
      visualUnits: 30,
    });

    expect(validatePodiumCommentPayload({ text: "一二三四五六七八九十甲乙丙丁戊己", emojis: [] })).toMatchObject({
      ok: false,
      visualUnits: 32,
    });

    expect(validatePodiumCommentPayload({ text: "123456789012345678901234567890", emojis: ["1f389"] })).toMatchObject({
      ok: true,
      emojis: ["1f389"],
      visualUnits: 30,
    });

    expect(validatePodiumCommentPayload({ text: "1234567890123456789012345678901", emojis: [] }).ok).toBe(false);

    // Emoji-only and repeated emoji bursts are allowed up to MAX_COMMENT_EMOJIS
    expect(validatePodiumCommentPayload({ text: "", emojis: ["1f525", "1f525", "1f525"] })).toMatchObject({
      ok: true,
      text: "",
      emojis: ["1f525", "1f525", "1f525"],
    });

    expect(validatePodiumCommentPayload({ text: "", emojis: ["1f389", "1f525", "1f451", "1f3c6"] })).toMatchObject({
      ok: false,
    });
    expect(MAX_COMMENT_EMOJIS).toBe(3);

    expect(validatePodiumCommentPayload({ text: "hi", emojis: ["unknown_emoji"] }).ok).toBe(false);
    expect(validatePodiumCommentPayload({ text: "", emojis: ["custom:1", "1f389"] })).toMatchObject({
      ok: true,
      emojis: ["custom:1", "1f389"],
    });
    expect(validatePodiumCommentPayload({ text: "", emojis: ["custom:0"] }).ok).toBe(false);
    expect(validatePodiumCommentPayload({ text: "", emojis: ["custom:abc"] }).ok).toBe(false);
    expect(validatePodiumCommentPayload({ text: "   \n ", emojis: [] }).ok).toBe(false);
  });
});
