import {
  hasActiveSharedQuotaToken,
  recordSharedQuotaReport,
  takeSharedQuotaInvalidAttempt,
} from "@/db/shared-quota";
import { readAuthBody } from "@/lib/auth-body";
import {
  FUTURE_SKEW_MS,
  MAX_REPORT_BODY_BYTES,
  REPORT_FRESHNESS_MS,
  SHARED_QUOTA_TOKEN_PATTERN,
  sharedQuotaReportSchema,
} from "@/lib/shared-quota";

function reply(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const now = Date.now();

  if (!SHARED_QUOTA_TOKEN_PATTERN.test(token) || !hasActiveSharedQuotaToken(token, now)) {
    if (!takeSharedQuotaInvalidAttempt()) {
      return reply({ error: "尝试次数过多，请稍后再试" }, 429);
    }
    return reply({ error: "共享额度上报密钥无效或已过期" }, 401);
  }

  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return reply({ error: "仅接受 JSON 上报载荷" }, 415);
  }

  const rawBody = await readAuthBody(request, MAX_REPORT_BODY_BYTES).catch(() => null);
  const parsed = sharedQuotaReportSchema.safeParse(rawBody);
  if (!parsed.success) {
    return reply({ error: "共享额度上报格式无效" }, 400);
  }

  const sampledAt = Date.parse(parsed.data.sampledAt);
  if (sampledAt > now + FUTURE_SKEW_MS || sampledAt <= now - REPORT_FRESHNESS_MS) {
    return reply({ error: "采样时间超出允许范围" }, 400);
  }

  for (const snap of parsed.data.quota) {
    const resetMs = Date.parse(snap.resetAt);
    if (resetMs < now - 24 * 60 * 60 * 1000 || resetMs > now + 14 * 24 * 60 * 60 * 1000) {
      return reply({ error: "套餐重置时间超出合理范围" }, 400);
    }
  }

  const result = recordSharedQuotaReport(token, parsed.data, Date.now());
  if (result.status === "unauthorized") {
    return reply({ error: "共享额度上报密钥无效或已过期" }, 401);
  }

  return reply(
    {
      status: "stored",
      bucketsStored: result.bucketsStored,
      quotaUpdated: result.quotaUpdated,
      quotaResults: result.quotaResults,
      sampledAt: parsed.data.sampledAt,
    },
    201,
  );
}
