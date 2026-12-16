import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { z } from "zod";
import type { CodexQuotaWindow, CodexSnapshot } from "./types";

const windowSchema = z.object({
  usedPercent: z.unknown().optional(),
  windowDurationMins: z.unknown().optional(),
  resetsAt: z.unknown().optional(),
});
const bucketSchema = z.object({
  limitId: z.string().trim().min(1).max(100).nullish(),
  limitName: z.string().trim().min(1).max(120).nullish(),
  planType: z.string().trim().min(1).max(60).nullish(),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
  credits: z.unknown().optional(),
});
const responseSchema = z.object({
  rateLimits: z.unknown().optional(),
  rateLimitsByLimitId: z.record(z.string().min(1).max(100), z.unknown()).nullish(),
});
const creditSchema = z.object({ balance: z.unknown().optional(), unlimited: z.unknown().optional() });

function parseWindow(value: unknown): CodexQuotaWindow | null {
  const window = windowSchema.safeParse(value).data;
  if (!window) return null;
  const percent = z.number().min(0).max(100).safeParse(window.usedPercent).data ?? null;
  const duration = z.number().int().positive().safeParse(window.windowDurationMins).data ?? null;
  const seconds = z.number().int().positive().safeParse(window.resetsAt).data;
  const reset = seconds === undefined ? null : new Date(seconds * 1000);
  const resetAt = reset && Number.isFinite(reset.getTime()) ? reset.toISOString() : null;
  return percent === null && resetAt === null ? null : { usedPercent: percent, durationMinutes: duration, resetAt };
}

export function parseCodexUsage(value: unknown, accountTier: unknown): CodexSnapshot {
  const result = responseSchema.safeParse(value).data;
  if (!result) throw new Error("Codex 返回了无法识别的用量数据");

  const legacy = bucketSchema.safeParse(result.rateLimits).data;
  const buckets = new Map<string, z.infer<typeof bucketSchema>>();
  if (legacy) buckets.set(legacy.limitId ?? "codex", legacy);
  for (const [key, raw] of Object.entries(result.rateLimitsByLimitId ?? {})) {
    const bucket = bucketSchema.safeParse(raw).data;
    if (bucket) buckets.set(bucket.limitId ?? key, bucket);
  }
  if (buckets.size === 0) throw new Error("Codex 返回了无法识别的用量数据");

  const limits: CodexSnapshot["limits"] = [];
  for (const [id, bucket] of buckets) {
    const primary = parseWindow(bucket.primary);
    const secondary = parseWindow(bucket.secondary);
    if (primary || secondary) limits.push({ id, name: bucket.limitName ?? null, primary, secondary });
  }
  const main = buckets.get("codex");
  const credits = creditSchema.safeParse(main?.credits ?? legacy?.credits).data;
  const balance = z.string().trim().max(40).regex(/^-?\d+(?:\.\d+)?$/).safeParse(credits?.balance).data ?? null;
  const unlimited = z.boolean().safeParse(credits?.unlimited).data ?? null;
  const tier = main?.planType ?? legacy?.planType ?? z.string().trim().min(1).max(60).safeParse(accountTier).data ?? null;
  return { tier, limits, credits: balance !== null || unlimited === true ? { balance, unlimited } : null };
}

export interface CodexCommand { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }
export type MatchesCodexCreator = (userId: unknown, accountId: unknown) => boolean;

export async function readCodexAppServer(
  { executable, args, cwd, env }: CodexCommand,
  binding?: { key: string; expected?: string; bindWorkspace?: boolean },
): Promise<{ quota: CodexSnapshot; fingerprint: string | null; matchesCreator: MatchesCodexCreator | null }> {
  const detached = process.platform !== "win32";
  const child = spawn(executable, args, { cwd, env, detached, stdio: ["pipe", "pipe", "ignore"] });

  return new Promise((resolve, reject) => {
    let pending = "";
    let bytes = 0;
    let nextId = 1;
    let tier: unknown;
    let fingerprint: string | null = null;
    let userId: string | undefined;
    let matchesCreator: MatchesCodexCreator | null = null;
    let settled = false;
    function finish(result: CodexSnapshot | Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdin.destroy();
      child.stdout.destroy();
      if (detached && child.pid) {
        // The npm CLI can wrap the native executable in a child process.
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      } else child.kill("SIGKILL");
      if (result instanceof Error) reject(result);
      else resolve({ quota: result, fingerprint, matchesCreator });
    }
    const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const timer = setTimeout(() => finish(new Error("Codex 用量查询超时")), 18_000);

    child.on("error", () => finish(new Error("无法启动官方 Codex CLI，请检查本机安装和可执行文件路径")));
    child.on("close", () => finish(new Error("Codex CLI 提前退出，请检查安装版本和授权状态")));
    child.stdin.on("error", () => finish(new Error("Codex CLI 连接中断")));
    child.stdout.on("error", () => finish(new Error("Codex CLI 连接中断")));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 1_000_000) return finish(new Error("Codex 用量响应超出大小限制"));
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";
      try {
        for (const line of lines) {
          if (!line.trim()) continue;
          const message = JSON.parse(line);
          if (message?.id !== nextId || message.method) continue;
          if (message.error || !message.result) throw new Error({
            1: "Codex CLI 初始化失败，请检查安装版本",
            2: "Codex CLI 无法读取登录状态，请检查官方客户端登录",
            3: "Codex 用量读取失败，请检查网络和 ChatGPT 授权",
          }[nextId]);
          if (nextId === 1) {
            nextId = 2;
            send({ method: "initialized", params: {} });
            send({ method: "account/read", id: 2, params: { refreshToken: false } });
          } else if (nextId === 2) {
            const account = message.result.account;
            if (account?.type !== "chatgpt") throw new Error("官方 Codex CLI 未识别到 ChatGPT 登录");
            tier = account.planType;
            if (binding) {
              if (typeof message.result.userId === "string") userId = message.result.userId;
              if (!binding.bindWorkspace) {
                if (typeof account.email !== "string" || !account.email.trim()) throw new Error("官方 Codex CLI 未返回可用于本机绑定的账户标识");
                fingerprint = createHmac("sha256", binding.key).update(account.email.trim().toLowerCase()).digest("hex");
                if (binding.expected && binding.expected !== fingerprint) throw new Error("Codex 登录账户已切换，请恢复原账户或重新配对");
              }
            }
            nextId = 3;
            send({ method: "account/rateLimits/read", id: 3 });
          } else {
            // Keep provider identities inside this process, out of reports and settings.
            const accountId = message.result.accountId;
            if (userId && typeof accountId === "string" && accountId) {
              matchesCreator = (user, workspace) => user === userId && workspace === accountId;
            }
            if (binding?.bindWorkspace) {
              if (!matchesCreator) throw new Error("无法确认 Codex 用户和工作区，请检查官方 CLI 版本");
              fingerprint = createHmac("sha256", binding.key).update(JSON.stringify([userId, accountId])).digest("hex");
              if (binding.expected && binding.expected !== fingerprint) throw new Error("Codex 登录账户或工作区已切换，已停止上报");
            }
            return finish(parseCodexUsage(message.result, tier));
          }
        }
      } catch (error) {
        finish(error instanceof Error && !(error instanceof SyntaxError) ? error : new Error("Codex CLI 返回了无效的协议消息"));
      }
    });
    send({ method: "initialize", id: 1, params: { clientInfo: { name: binding ? "ai_workbench_local_quota" : "ai_workbench", title: "AI Workbench", version: "0.1.0" } } });
  });
}
