import { z } from "zod";
import { readUserCodexAnalyticsDays } from "@/db/codex-usage";
import { todayInTimezone } from "@/lib/time";
import { ANALYTICS_TIMEZONE, shiftUsageDate } from "@/lib/usage-analytics";
import { issueCodexConnector, readCodexConnectors, revokeCodexConnector, sessionUser } from "@/db/identity";
import { checkAuthOrigin, requestToken, withWorkspace } from "@/lib/auth";
import { readAuthBody } from "@/lib/auth-body";
import { codexConnectorEnabled, codexMockEnabled, connectorMode } from "@/lib/codex-connector";
import { workspaceId } from "@/lib/workspace";

const command = z.strictObject({ action: z.enum(["issue", "revoke"]), mode: connectorMode });

export const GET = withWorkspace(() => {
  const userId = workspaceId();
  const today = todayInTimezone(ANALYTICS_TIMEZONE);
  return Response.json({
    enabled: codexConnectorEnabled(),
    connectors: readCodexConnectors(userId),
    today,
    days: readUserCodexAnalyticsDays(userId, shiftUsageDate(today, -7), today),
  });
});

export const POST = withWorkspace(async (request) => {
  try { checkAuthOrigin(request); } catch { return Response.json({ error: "请在 HTTPS 或本机测试地址操作" }, { status: 403 }); }
  const parsed = command.safeParse(await readAuthBody(request).catch(() => null));
  if (!parsed.success) return Response.json({ error: "上报授权操作无效" }, { status: 400 });
  const { action, mode } = parsed.data;
  if (mode === "mock" && !codexMockEnabled()) return Response.json({ error: "此实例未启用模拟额度" }, { status: 400 });
  // Recheck after the async body read so an invalidated session cannot issue a credential.
  const user = sessionUser(requestToken(request));
  if (user?.id !== workspaceId()) return Response.json({ error: "请先登录" }, { status: 401 });
  if (action === "revoke") {
    revokeCodexConnector(user.id, mode);
    return Response.json({ ok: true });
  }
  if (!codexConnectorEnabled()) return Response.json({ error: "Codex 本机同步试点尚未启用" }, { status: 403 });
  return Response.json(issueCodexConnector(user.id, mode), { status: 201 });
});
