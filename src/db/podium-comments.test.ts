import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeIdentity, createUserByAdmin, deleteUserByAdmin, setLogin } from "@/db/identity";
import {
  createPodiumComment,
  deletePodiumComment,
  listPodiumComments,
  PodiumCommentRateLimitError,
  PodiumCommentValidationError,
} from "@/db/podium-comments";
import { MAX_COMMENTS_PER_BUCKET_PER_USER, MAX_COMMENTS_PER_MINUTE } from "@/lib/podium-comments";
import { usageRange } from "@/lib/usage-analytics";

let tempDir = "";
const prevEnv: Record<string, string | undefined> = {};

beforeEach(async () => {
  prevEnv.AIW_DATA_DIR = process.env.AIW_DATA_DIR;
  prevEnv.AIW_MASTER_KEY = process.env.AIW_MASTER_KEY;
  tempDir = mkdtempSync(join(tmpdir(), "aiw-podium-comments-"));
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

describe("podium comments repository", () => {
  it("supports creating, listing, target isolation, permissions, and deleted-author fallback", async () => {
    const alice = await createUserByAdmin({ username: "alice", password: "alice-password-123", teamAlias: "小爱" });
    const bob = await createUserByAdmin({ username: "bob", password: "bob-password-123", teamAlias: "大博" });
    const carol = await createUserByAdmin({ username: "carol", password: "carol-password-123", teamAlias: "卡罗尔" });

    const scopeAlice = {
      period: "day" as const,
      rangeStart: "2026-12-12",
      rangeEnd: "2026-12-12",
      metric: "tokens" as const,
      targetUserId: alice.id,
    };
    const scopeBob = { ...scopeAlice, targetUserId: bob.id };

    const t0 = Date.parse("2026-12-12T10:00:00Z");
    const c1 = createPodiumComment(
      { ...scopeAlice, authorUserId: bob.id, authorLabel: "大博", text: "太强了大佬", emojis: ["1f389", "1f525"] },
      t0,
    );
    const c2 = createPodiumComment(
      { ...scopeAlice, authorUserId: carol.id, authorLabel: "卡罗尔", text: "", emojis: ["1f451"] },
      t0 + 1000,
    );

    expect(c2.totalCount).toBe(2);

    // Target isolation: if TOP-1 switches from Alice to Bob, Alice's comments do not leak onto Bob
    expect(listPodiumComments(scopeBob, { userId: bob.id, isAdmin: false }).totalCount).toBe(0);

    // Permissions from Carol's perspective
    const forCarol = listPodiumComments(scopeAlice, { userId: carol.id, isAdmin: false });
    expect(forCarol.items.map((item) => item.id)).toEqual([c2.item.id, c1.item.id]);
    expect(forCarol.items[0].canDelete).toBe(true);
    expect(forCarol.items[1].canDelete).toBe(false);

    // Carol cannot delete Bob's comment
    expect(deletePodiumComment(c1.item.id, { userId: carol.id, isAdmin: false })).toBe("forbidden");
    // Admin can delete Bob's comment
    expect(deletePodiumComment(c1.item.id, { userId: 1, isAdmin: true })).toBe("deleted");
    expect(deletePodiumComment(c1.item.id, { userId: 1, isAdmin: true })).toBe("not_found");

    // Deleting Carol's user account keeps her comment with author_label_snapshot intact
    deleteUserByAdmin(carol.id, "carol");
    const afterDeleteUser = listPodiumComments(scopeAlice, { userId: alice.id, isAdmin: false });
    expect(afterDeleteUser.totalCount).toBe(1);
    expect(afterDeleteUser.items[0].authorUserId).toBeNull();
    expect(afterDeleteUser.items[0].authorLabel).toBe("卡罗尔");
  });

  it.each(["week", "month"] as const)("keeps comments when the %s cutoff advances, including after the period closes", period => {
    const viewer = { userId: 1, isAdmin: false };
    const scope = (date: string, today: string) => {
      const { start, end } = usageRange(period, date, today);
      return { period, rangeStart: start, rangeEnd: end, metric: "tokens" as const, targetUserId: 1 };
    };
    const first = scope("2026-12-12", "2026-12-12");
    const second = scope("2026-12-13", "2026-12-13");
    const author = { authorUserId: 1, authorLabel: "成员 01" };
    const sent = createPodiumComment({ ...first, ...author, text: "第一天" });
    expect(listPodiumComments(second, viewer).items[0]).toMatchObject({ id: sent.item.id, rangeEnd: "2026-12-12" });
    expect(createPodiumComment({ ...second, ...author, text: "第二天" }).totalCount).toBe(2);
    expect(listPodiumComments(scope("2026-12-12", "2027-01-01"), viewer).totalCount).toBe(2);
    expect(listPodiumComments(scope("2027-01-01", "2027-01-01"), viewer).totalCount).toBe(0);
    expect(listPodiumComments({ ...second, metric: "requests" }, viewer).totalCount).toBe(0);
    expect(() => listPodiumComments({ ...first, rangeEnd: "2027-01-02" }, viewer)).toThrow(PodiumCommentValidationError);
  });

  it("enforces per-minute and per-bucket rate limits and rejects invalid targets", async () => {
    const alice = await createUserByAdmin({ username: "alice", password: "alice-password-123", teamAlias: "小爱" });
    const bob = await createUserByAdmin({ username: "bob", password: "bob-password-123", teamAlias: "大博" });

    const scope = {
      period: "week" as const,
      rangeStart: "2026-12-07",
      rangeEnd: "2026-12-12",
      metric: "requests" as const,
      targetUserId: alice.id,
    };

    expect(() =>
      createPodiumComment({
        ...scope,
        targetUserId: 99999,
        authorUserId: bob.id,
        authorLabel: "大博",
        text: "hello",
      }),
    ).toThrow(PodiumCommentValidationError);

    const baseMs = Date.parse("2026-12-12T12:00:00Z");
    for (let i = 0; i < MAX_COMMENTS_PER_MINUTE; i += 1) {
      createPodiumComment(
        { ...scope, authorUserId: bob.id, authorLabel: "大博", text: `第 ${i + 1} 条` },
        baseMs + i * 1000,
      );
    }

    // 4th comment within 60s fails minute limit
    expect(() =>
      createPodiumComment(
        { ...scope, authorUserId: bob.id, authorLabel: "大博", text: "超速了" },
        baseMs + 5000,
      ),
    ).toThrow(PodiumCommentRateLimitError);

    // Space out later comments over minutes until bucket cap is reached
    for (let i = MAX_COMMENTS_PER_MINUTE; i < MAX_COMMENTS_PER_BUCKET_PER_USER; i += 1) {
      createPodiumComment(
        { ...scope, authorUserId: bob.id, authorLabel: "大博", text: `第 ${i + 1} 条` },
        baseMs + i * 120_000,
      );
    }

    // 11th comment on same bucket fails bucket cap even in a fresh minute
    expect(() =>
      createPodiumComment(
        { ...scope, rangeEnd: "2026-12-13", authorUserId: bob.id, authorLabel: "大博", text: "第 11 条" },
        baseMs + 86_400_000,
      ),
    ).toThrow(PodiumCommentRateLimitError);
  });
});
