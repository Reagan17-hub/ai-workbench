import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readCodexAppServer } from "../src/lib/codex-app-server";
import { connectorMode, quotaReportSchema, reportPath, reportTokenPattern, type ConnectorMode } from "../src/lib/codex-connector";
import type { CodexSnapshot } from "../src/lib/types";
import { localCodexUsage } from "./codex-local-usage";

const settingsSchema = z.strictObject({
  origin: z.string(),
  token: z.string().regex(reportTokenPattern),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  codexBin: z.string().refine(isAbsolute).nullable(),
  usage: z.strictObject({
    deviceId: z.uuidv4(),
    home: z.string().refine(isAbsolute),
  }).optional(),
});
type Settings = z.infer<typeof settingsSchema>;

function targetOrigin(value: string) {
  const url = URL.parse(value);
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
    throw new Error("请输入 Workbench 的 HTTPS 根地址，隔离测试可用 http://127.0.0.1:端口 或 http://localhost:端口");
  }
  return url.origin;
}

function settingsPath(mode: ConnectorMode) {
  const directory = process.env.AIW_CODEX_CONNECTOR_DIR ?? join(homedir(), ".ai-workbench-codex");
  if (!isAbsolute(directory)) throw new Error("本机配对目录须为绝对路径");
  return join(directory, `${mode}.json`);
}

async function promptToken() {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error("请在交互式终端输入 Workbench 上报凭据");
  const mutedOutput = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const prompt = createInterface({ input: process.stdin, output: mutedOutput, terminal: true, historySize: 0 });
  process.stderr.write("粘贴 Workbench 上报凭据（输入隐藏） ");
  try {
    const value = (await prompt.question("")).trim();
    if (!reportTokenPattern.test(value)) throw new Error("上报凭据格式无效");
    return value;
  } finally {
    prompt.close();
    process.stderr.write("\n");
  }
}

async function readSettings(mode: ConnectorMode) {
  try {
    const settings = settingsSchema.parse(JSON.parse(await readFile(settingsPath(mode), "utf8")));
    if (mode === "local" && !settings.fingerprint) throw new Error("missing fingerprint");
    return { ...settings, origin: targetOrigin(settings.origin) };
  } catch {
    throw new Error("本机配对配置缺失或无效，请在终端运行 setup");
  }
}

async function readLocalQuota(directory: string, settings: Settings) {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  // Preserve the member's own Codex home and keychain context. Do not pass Workbench
  // secrets, API keys or any transport selected by a model or MCP argument.
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(path|home|userprofile|appdata|localappdata|systemroot|windir|temp|tmp|tmpdir|lang|lc_all|codex_home|xdg_(config|data|cache|state|runtime)_home|xdg_runtime_dir|dbus_session_bus_address|https?_proxy|all_proxy|no_proxy|ssl_cert_(file|dir)|codex_ca_certificate)$/i.test(key)) env[key] = value;
  }
  if (settings.usage) env.CODEX_HOME = settings.usage.home;
  const sample = await readCodexAppServer({
    executable: settings.codexBin ?? "codex",
    args: ["app-server", "--listen", "stdio://"],
    cwd: directory,
    env,
  }, { key: settings.token, expected: settings.fingerprint ?? undefined, bindWorkspace: !!settings.usage });
  if (!["free", "go", "plus", "pro", "prolite", "promax"].includes(sample.quota.tier?.toLowerCase() ?? "")) {
    throw new Error("当前同步仅支持个人 ChatGPT 套餐");
  }
  return sample;
}

function fixture(sampledAt: number): CodexSnapshot {
  return {
    tier: "plus",
    limits: [{ id: "codex", name: null,
      primary: { usedPercent: 24, durationMinutes: 300, resetAt: new Date(sampledAt + 2 * 3600_000).toISOString() },
      secondary: { usedPercent: 42, durationMinutes: 10_080, resetAt: new Date(sampledAt + 3 * 86_400_000).toISOString() },
    }],
    credits: null,
  };
}

function codexHome() {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  if (!isAbsolute(home)) throw new Error("CODEX_HOME 须为绝对路径");
  return home;
}

async function localSample(directory: string, settings: Settings) {
  const { quota, matchesCreator, fingerprint } = await readLocalQuota(directory, settings);
  const now = Date.now();
  const { usage } = settings;
  if (!usage) return { quota, now, fingerprint };
  if (!matchesCreator) throw new Error("无法确认本机 Codex 用量归属");
  const rows = await localCodexUsage(usage.home, matchesCreator, now)
    .catch(() => { throw new Error("本机用量读取不完整，已取消本次上报，请稍后重试"); });
  return { quota, now, fingerprint, rows };
}

async function preview() {
  const { quota, rows } = await localSample(homedir(), {
    origin: "", token: randomUUID(), fingerprint: null, codexBin: null,
    usage: { deviceId: randomUUID(), home: codexHome() },
  });
  const windows = quota.limits.map(({ id, primary, secondary }) => ({ id, primary, secondary }));
  console.log(JSON.stringify({ plan: quota.tier, windows, credits: quota.credits, usage: rows }, null, 2));
}

async function sync(mode: ConnectorMode, background = false, pairing?: Settings) {
  const settings = pairing ?? await readSettings(mode);
  const file = settingsPath(mode);
  const sample = mode === "mock" ? { quota: fixture(Date.now()), now: Date.now(), rows: undefined, fingerprint: null }
    : await localSample(dirname(file), settings);
  const { quota, now, rows } = sample;
  if (pairing) pairing.fingerprint = sample.fingerprint;
  const sampledAt = new Date(now).toISOString();
  const report = quotaReportSchema.safeParse({
    version: 1,
    mode,
    eventId: randomUUID(),
    sampledAt,
    quota: {
      // The deployed v1 schema accepts only "plus" or null.
      plan: quota.tier?.toLowerCase() === "plus" ? "plus" : null,
      limits: quota.limits.filter(({ id }) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)).slice(0, 16)
        .map(({ id, primary, secondary }) => ({ id, primary, secondary })),
      credits: quota.credits,
    },
    ...(rows?.length ? { deviceId: settings.usage?.deviceId, usage: rows } : {}),
  });
  if (!report.success) throw new Error("官方额度或用量与快照协议不兼容");
  const receipt = file + ".receipt";
  const digest = createHash("sha256").update(JSON.stringify([settings.fingerprint, report.data.quota, rows])).digest("hex");
  if (background && !pairing) {
    const last = await readFile(receipt, "utf8").catch(() => "");
    const [hash, timestamp] = last.split(" ");
    const age = now - Number(timestamp);
    if (hash === digest && age >= 0 && age < 3600_000) return { status: "unchanged", sampledAt };
  }
  const response = await fetch(new URL(reportPath, settings.origin), {
    method: "POST",
    headers: { authorization: `Bearer ${settings.token}`, "content-type": "application/json" },
    body: JSON.stringify(report.data),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw new Error("无法连接配对的 Workbench 接收端"); });
  // The report endpoint's HTTP status is the receipt. Neither response data nor
  // raw provider responses should reach the model or local task history.
  await response.body?.cancel().catch(() => {});
  if (response.status === 401) throw new Error("Workbench 上报授权已失效、被撤销或模式不匹配，请重新配对");
  if (response.status === 404) throw new Error("Workbench 接收端未启用或地址有误");
  if (response.status !== 200 && response.status !== 201) throw new Error(`Workbench 拒收额度快照（HTTP ${response.status}）`);
  if (background && response.status === 201) {
    await writeFile(receipt, digest + " " + now, { mode: 0o600 });
  }
  return { status: response.status === 201 ? "stored" : "ignored", sampledAt };
}

async function setup(mode: ConnectorMode, origin: string, codexBin?: string, upload?: "quota" | "usage") {
  if (codexBin && (mode === "mock" || !isAbsolute(codexBin))) throw new Error("本机 Codex CLI 路径须为绝对路径");
  const settings: Settings = { origin: targetOrigin(origin), token: await promptToken(), fingerprint: null, codexBin: codexBin ?? null };
  const file = settingsPath(mode);
  const directory = dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (mode === "local") {
    if (upload === "usage") {
      const deviceFile = join(directory, "device-id");
      await writeFile(deviceFile, randomUUID(), { mode: 0o600, flag: "wx" }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
      const deviceId = z.uuidv4().parse(await readFile(deviceFile, "utf8"));
      settings.usage = { deviceId, home: codexHome() };
    }
    if (upload) {
      // Validate the entire pairing before replacing a working configuration.
      console.log(JSON.stringify(await sync(mode, true, settings)));
    } else {
      settings.fingerprint = (await readLocalQuota(directory, settings)).fingerprint;
    }
    if (!settings.fingerprint) throw new Error("无法绑定本机 Codex 账户");
  }
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(settings), { mode: 0o600, flag: "wx" });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(upload ? "配对配置已保存。" : "配对配置已保存。运行 sync 可验证上报。");
}

async function serve(mode: ConnectorMode) {
  const server = new McpServer({ name: "ai-workbench-codex-quota", version: "0.1.0" });
  let running = false;
  server.registerTool("sync_codex_quota", {
    description: "上报配对的 Codex 额度。已启用用量同步时一并上报每日模型汇总。仅返回上报状态和采样时间。",
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async () => {
    if (running) return { isError: true, content: [{ type: "text", text: "已有同步正在运行" }] };
    running = true;
    try {
      return { content: [{ type: "text", text: JSON.stringify(await sync(mode)) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "同步失败" }] };
    } finally {
      running = false;
    }
  });
  await server.connect(new StdioServerTransport());
}

try {
  const [command, modeArg, origin, codexBin, ...extra] = process.argv.slice(2);
  const mode = connectorMode.safeParse(modeArg);
  if (command === "preview" && process.argv.length === 3) await preview();
  else if ((command === "setup-usage" || command === "setup-quota") && modeArg === "local" && origin && !extra.length) {
    await setup("local", origin, codexBin, command === "setup-usage" ? "usage" : "quota");
  } else if (!mode.success || extra.length || (command === "setup" ? !origin : origin !== undefined)) {
    throw new Error("用法：preview、setup[-usage|-quota] <模式> <Workbench 根地址> [Codex CLI 绝对路径]、sync <模式> 或 mcp <模式>");
  } else if (command === "setup") await setup(mode.data, origin, codexBin);
  else if (command === "sync") console.log(JSON.stringify(await sync(mode.data)));
  else if (command === "background" && mode.data === "local") console.log(JSON.stringify(await sync(mode.data, true)));
  else if (command === "mcp") await serve(mode.data);
  else throw new Error("未知命令，请使用 preview、setup、setup-usage、setup-quota、sync 或 mcp");
} catch (error) {
  console.error(error instanceof Error ? error.message : "操作失败");
  process.exitCode = 1;
}
