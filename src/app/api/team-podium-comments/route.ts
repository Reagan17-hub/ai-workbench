import { NextResponse } from "next/server";
import { z } from "zod";
import { sessionUser } from "@/db/identity";
import {
  createPodiumComment,
  listPodiumComments,
  PodiumCommentRateLimitError,
  PodiumCommentValidationError,
} from "@/db/podium-comments";
import { isSiteAdmin } from "@/db/site-ai";
import { requestToken, withWorkspace } from "@/lib/auth";
import { readAuthBody } from "@/lib/auth-body";
import { MAX_COMMENT_EMOJIS, PODIUM_METRICS } from "@/lib/podium-comments";
import { assertSameOrigin, formatClientError, isCalendarDate, SameOriginError } from "@/lib/validation";

const scopeSchema = z.strictObject({
  period: z.enum(["day", "week", "month"]),
  rangeStart: z.string().trim().refine(isCalendarDate, "开始日期无效"),
  rangeEnd: z.string().trim().refine(isCalendarDate, "结束日期无效"),
  metric: z.enum(PODIUM_METRICS),
  targetUserId: z.coerce.number().int().positive("榜首成员标识无效"),
});

const createCommentSchema = scopeSchema.extend({
  text: z.string().max(400).optional().default(""),
  emojis: z.array(z.string().trim().max(32)).max(MAX_COMMENT_EMOJIS, `最多附带 ${MAX_COMMENT_EMOJIS} 个动态表情`).optional().default([]),
});

export const GET = withWorkspace((request) => {
  const user = sessionUser(requestToken(request));
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const scope = scopeSchema.safeParse({
    period: params.get("period"), rangeStart: params.get("start"), rangeEnd: params.get("end"),
    metric: params.get("metric"), targetUserId: params.get("targetUserId"),
  });
  if (!scope.success) return NextResponse.json({ error: "留言的排行条件无效" }, { status: 400 });
  try {
    return NextResponse.json(listPodiumComments(scope.data, { userId: user.id, isAdmin: isSiteAdmin(user.id) }));
  } catch (error) {
    if (error instanceof PodiumCommentValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
});

export const POST = withWorkspace(async (request) => {
  try {
    assertSameOrigin(request);
    const user = sessionUser(requestToken(request));
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const parsed = createCommentSchema.parse(await readAuthBody(request, 8 * 1024));
    if (parsed.rangeStart > parsed.rangeEnd) {
      return NextResponse.json({ error: "统计日期范围无效" }, { status: 400 });
    }

    const authorLabel = user.teamAlias || `成员 ${String(user.id).padStart(2, "0")}`;
    const result = createPodiumComment({
      period: parsed.period,
      rangeStart: parsed.rangeStart,
      rangeEnd: parsed.rangeEnd,
      metric: parsed.metric,
      targetUserId: parsed.targetUserId,
      authorUserId: user.id,
      authorLabel,
      authorIsAdmin: isSiteAdmin(user.id),
      text: parsed.text,
      emojis: parsed.emojis,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SameOriginError) {
      return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
    }
    if (error instanceof PodiumCommentRateLimitError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    if (error instanceof PodiumCommentValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message || "评论格式无效" }, { status: 400 });
    }
    return NextResponse.json({ error: formatClientError(error, "评论发送失败，请稍后重试") }, { status: 400 });
  }
});
