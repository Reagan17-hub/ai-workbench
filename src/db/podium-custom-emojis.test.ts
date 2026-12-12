import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeIdentity, createUserByAdmin, setLogin } from "@/db/identity";
import { createPodiumComment, listPodiumComments, PodiumCommentValidationError } from "@/db/podium-comments";
import {
  createServerCustomEmoji,
  CustomEmojiQuotaError,
  deleteServerCustomEmoji,
  getServerCustomEmojiAsset,
  listServerCustomEmojis,
} from "@/db/podium-custom-emojis";
import { MAX_CUSTOM_EMOJIS_PER_USER } from "@/lib/podium-emojis";

let tempDir = "";
const prevEnv: Record<string, string | undefined> = {};

beforeEach(async () => {
  prevEnv.AIW_DATA_DIR = process.env.AIW_DATA_DIR;
  prevEnv.AIW_MASTER_KEY = process.env.AIW_MASTER_KEY;
  tempDir = mkdtempSync(join(tmpdir(), "aiw-custom-emojis-"));
  process.env.AIW_DATA_DIR = tempDir;
  process.env.AIW_MASTER_KEY = randomBytes(32).toString("base64");
  closeIdentity();
  await setLogin("owner", "owner-pass-123");
});

afterEach(() => {
  closeIdentity();
  for (const [key, value] of Object.entries(prevEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

describe("podium custom emojis repository", () => {
  it("enforces max 5 uploaded emojis per user, frees quota on delete, and enforces permissions", async () => {
    const alice = await createUserByAdmin({ username: "alice", password: "alice-password-123", teamAlias: "小爱" });
    const bob = await createUserByAdmin({ username: "bob", password: "bob-password-123", teamAlias: "大博" });

    const uploadedIds: number[] = [];
    for (let i = 0; i < MAX_CUSTOM_EMOJIS_PER_USER; i += 1) {
      const created = createServerCustomEmoji(
        {
          ownerUserId: alice.id,
          ownerLabel: "小爱",
          label: `表情${i + 1}`,
          format: "webp",
          mimeType: "image/webp",
          buffer: Buffer.from(`webp-${i}`),
          contentHash: `hash_${i}_000000000000000000`.slice(0, 24),
        },
        Date.parse("2026-12-12T10:00:00Z") + i * 1000,
      );
      uploadedIds.push(created.item.id);
      expect(created.myCount).toBe(i + 1);
    }

    // 6th upload fails with quota error
    expect(() =>
      createServerCustomEmoji({
        ownerUserId: alice.id,
        ownerLabel: "小爱",
        label: "第6个",
        format: "webp",
        mimeType: "image/webp",
        buffer: Buffer.from("webp-6"),
        contentHash: "hash_6_000000000000000000".slice(0, 24),
      }),
    ).toThrow(CustomEmojiQuotaError);

    // Bob still has his own independent 0/5 quota
    const bobList = listServerCustomEmojis({ userId: bob.id, isAdmin: false });
    expect(bobList.items).toHaveLength(5);
    expect(bobList.myCount).toBe(0);

    // Bob cannot delete Alice's emoji
    expect(deleteServerCustomEmoji(uploadedIds[0], { userId: bob.id, isAdmin: false })).toBe("forbidden");

    // Alice deletes one, freeing a slot for a new upload
    expect(deleteServerCustomEmoji(uploadedIds[0], { userId: alice.id, isAdmin: false })).toBe("deleted");
    const replacement = createServerCustomEmoji({
      ownerUserId: alice.id,
      ownerLabel: "小爱",
      label: "新表情",
      format: "tgs",
      mimeType: "application/x-tgsticker",
      buffer: Buffer.from("tgs-new"),
      contentHash: "hash_new_0000000000000000".slice(0, 24),
    });
    expect(replacement.myCount).toBe(5);
    expect(getServerCustomEmojiAsset(replacement.item.id)?.mimeType).toBe("application/x-tgsticker");

    // Admin can delete any user's emoji
    expect(deleteServerCustomEmoji(uploadedIds[1], { userId: 1, isAdmin: true })).toBe("deleted");
  });

  it("validates custom emoji existence in comments and attaches resolvedEmojis", async () => {
    const alice = await createUserByAdmin({ username: "alice", password: "alice-password-123", teamAlias: "小爱" });
    const bob = await createUserByAdmin({ username: "bob", password: "bob-password-123", teamAlias: "大博" });

    const createdEmoji = createServerCustomEmoji({
      ownerUserId: bob.id,
      ownerLabel: "大博",
      label: "膜拜",
      format: "webp",
      mimeType: "image/webp",
      buffer: Buffer.from("webp-demo"),
      contentHash: "hash_demo_000000000000000".slice(0, 24),
    });

    const scope = {
      period: "day" as const,
      rangeStart: "2026-12-12",
      rangeEnd: "2026-12-12",
      metric: "tokens" as const,
      targetUserId: alice.id,
    };

    expect(() =>
      createPodiumComment({
        ...scope,
        authorUserId: bob.id,
        authorLabel: "大博",
        text: "不存在的表情",
        emojis: ["custom:9999"],
      }),
    ).toThrow(PodiumCommentValidationError);

    const createdComment = createPodiumComment({
      ...scope,
      authorUserId: bob.id,
      authorLabel: "大博",
      text: "自制表情来啦",
      emojis: [createdEmoji.item.token, "1f389"],
    });

    expect(createdComment.item.resolvedEmojis).toHaveLength(2);
    expect(createdComment.item.resolvedEmojis?.[0]).toMatchObject({
      id: createdEmoji.item.token,
      kind: "custom",
      format: "webp",
      label: "膜拜",
      assetUrl: createdEmoji.item.assetUrl,
    });
    expect(createdComment.item.resolvedEmojis?.[1]).toMatchObject({
      id: "1f389",
      kind: "default",
      format: "tgs",
    });

    const listed = listPodiumComments(scope, { userId: alice.id, isAdmin: false });
    expect(listed.items[0].resolvedEmojis).toHaveLength(2);
  });
});
