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
import { MAX_COMMENT_EMOJIS, PODIUM_METRICS, type PodiumMetric } from "@/lib/podium-comments";
import { usagePeriods, type UsagePeriod } from "@/lib/usage-analytics";
import { assertSameOrigin, formatClientError, isCalendarDate, SameOriginError } from "@/lib/validation";

const createCommentSchema = z.strictObject({
  period: z.enum(["day", "week", "month"]),
  rangeStart: z.string().trim().refine(isCalendarDate, "开始日期无效"),
  rangeEnd: z.string().trim().refine(isCalendarDate, "结束日期无效"),
  metric: z.enum(PODIUM_METRICS),
  targetUserId: z.coerce.number().int().positive("榜首成员标识无效"),
  text: z.string().max(400).optional().default(""),
  emojis: z.array(z.string().trim().max(32)).max(MAX_COMMENT_EMOJIS, `最多附带 ${MAX_COMMENT_EMOJIS} 个动态表情`).optional().default([]),
});

export const GET = withWorkspace((request) => {
  const user = sessionUser(requestToken(request));
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const period = params.get("period") ?? "";
  const rangeStart = params.get("start") ?? "";
  const rangeEnd = params.get("end") ?? "";
  const metric = params.get("metric") ?? "";
  const rawTargetId = params.get("targetUserId") ?? "";
  const targetUserId = Number(rawTargetId);

  if (!Object.hasOwn(usagePeriods, period)) {
    return NextResponse.json({ error: "统计周期无效" }, { status: 400 });
  }
  if (!PODIUM_METRICS.includes(metric as PodiumMetric)) {
    return NextResponse.json({ error: "排行指标无效" }, { status: 400 });
  }
  if (!isCalendarDate(rangeStart) || !isCalendarDate(rangeEnd) || rangeStart > rangeEnd) {
    return NextResponse.json({ error: "统计日期范围无效" }, { status: 400 });
  }
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return NextResponse.json({ error: "榜首成员标识无效" }, { status: 400 });
  }

  const data = listPodiumComments(
    {
      period: period as UsagePeriod,
      rangeStart,
      rangeEnd,
      metric: metric as PodiumMetric,
      targetUserId,
    },
    {
      userId: user.id,
      isAdmin: isSiteAdmin(user.id),
    },
  );
  return NextResponse.json(data);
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
