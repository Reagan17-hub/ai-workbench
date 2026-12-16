import { createHmac, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localCodexUsage } from "../../scripts/codex-local-usage";

let root: string;
const now = Date.now();
const at = (day: number, hour: number) => {
  const date = new Date(now);
  date.setUTCHours(hour, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - day);
  return date.toISOString();
};
function meta(user = "me", workspace = "mine", provider = "openai") {
  return { type: "session_meta", payload: { id: "thread", creator_user_id: user, creator_account_id: workspace,
    account_scoped: true, model_provider: provider, cwd: "secret_path" } };
}
function usage(id: string, timestamp = at(2, 15), model = "gpt-test") {
  return { type: "token_usage_record", timestamp, payload: { thread_id: "thread", response_id: id, model,
    usage: { input_tokens: 21, cached_input_tokens: 15, output_tokens: 5, reasoning_output_tokens: 3, total_tokens: 26 } } };
}
function save(folder: string, data: object[]) {
  mkdirSync(join(root, folder), { recursive: true });
  writeFileSync(join(root, folder, "rollout-test.jsonl"), data.map(row => JSON.stringify(row)).join("\n") + "\n");
}
const matches = (user: unknown, workspace: unknown) => user === "me" && workspace === "mine";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "aiw-codex-local-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("counts per-response charges once across active and archived logs, at Shanghai midnight", async () => {
  save("sessions/old", [
    meta(), usage("a"), { type: "event_msg", payload: { type: "token_count", info: { last_token_usage: usage("a").payload.usage } } },
    usage("b", at(2, 16)), usage("c", at(2, 16), "gpt-new"), usage("old", at(10, 16)), usage("future", at(-1, 15)),
  ]);
  save("archived_sessions", [meta(), usage("a"), usage("d")]);
  const rows = await localCodexUsage(root, matches, now);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toEqual({ date: at(2, 15).slice(0, 10), model: "gpt-test", requests: 2,
    inputTokens: 42, cachedInputTokens: 30, outputTokens: 10, reasoningOutputTokens: 6, totalTokens: 52 });
  expect(rows[1]).toMatchObject({ date: at(1, 16).slice(0, 10), model: "gpt-new", requests: 1 });
  expect(rows[2]).toMatchObject({ date: at(1, 16).slice(0, 10), model: "gpt-test", requests: 1 });
});

it("excludes other accounts, providers, unscoped sessions, inherited fork records and unknown owners", async () => {
  const inherited = usage("fork");
  inherited.payload.thread_id = "parent";
  save("sessions", [usage("unknown"), meta("other"), usage("other"), meta("me", "other"), usage("work"),
    meta("me", "mine", "thirdparty"), usage("other-provider"),
    { type: "session_meta", payload: { ...meta().payload, account_scoped: false } }, usage("unscoped"), meta(), inherited]);
  expect(await localCodexUsage(root, matches, now)).toEqual([]);
});

it("does not send incomplete or invalid counters", async () => {
  const invalid = usage("broken");
  invalid.payload.usage.output_tokens = -1;
  save("sessions", [meta(), usage("a"), invalid]);
  await expect(localCodexUsage(root, matches, now)).rejects.toThrow();
});

it("retries failed uploads, suppresses identical reports, and blocks workspace switches", async () => {
  save("sessions", [meta(), usage("a")]);
  const bin = join(root, "codex");
  const stub = join(root, "fetch.mjs");
  const token = "aiw_quota_" + "x".repeat(43);
  const deviceId = randomUUID();
  const fingerprint = createHmac("sha256", token).update(JSON.stringify(["me", "mine"])).digest("hex");
  writeFileSync(join(root, "local.json"), JSON.stringify({
    origin: "https://example.invalid", token, fingerprint, codexBin: bin, usage: { deviceId, home: root },
  }));
  const cli = (accountId: string) => writeFileSync(bin, `#!${process.execPath}
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const {id} = JSON.parse(line);
  if (!id) return;
  const result = id === 1 ? {} : id === 2 ? {userId:"me",account:{type:"chatgpt",planType:"prolite"}} :
    {accountId:${JSON.stringify(accountId)},rateLimits:{primary:{usedPercent:30,windowDurationMins:10080}}};
  console.log(JSON.stringify({id,result}));
});`, { mode: 0o700 });
  cli("mine");
  writeFileSync(stub, `globalThis.fetch = async (url, options) => {
    console.log(options.body);
    if(process.env.OFFLINE) throw new Error("offline");
    return new Response(null,{status:201});
  };`);
  const run = (offline = "") => promisify(execFile)(process.execPath,
    ["--import=tsx", "--import", stub, "scripts/codex-connector.ts", "background", "local"],
    { env: { ...process.env, AIW_CODEX_CONNECTOR_DIR: root, OFFLINE: offline } });
  await expect(run("1")).rejects.toThrow("无法连接");
  const { stdout } = await run();
  const body = JSON.parse(stdout.split("\n")[0]);
  expect(body.quota).toEqual({ plan: null, limits: [{ id: "codex",
    primary: { usedPercent: 30, durationMinutes: 10080, resetAt: null }, secondary: null }], credits: null });
  expect(body.deviceId).toBe(deviceId);
  expect(body.usage).toEqual(await localCodexUsage(root, matches, now));
  for (const secret of ["secret_path", "thread", "mine", "creator_user_id", token, root]) expect(stdout).not.toContain(secret);
  expect(JSON.parse((await run()).stdout).status).toBe("unchanged");
  save("sessions", [meta(), usage("a"), usage("b")]);
  const changed = JSON.parse((await run()).stdout.split("\n")[0]);
  expect(changed.deviceId).toBe(deviceId);
  expect(changed.usage[0]).toMatchObject({ requests: 2, totalTokens: 52 });
  cli("different");
  await expect(run()).rejects.toThrow("工作区已切换");
});
