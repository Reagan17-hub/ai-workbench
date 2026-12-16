import { readdir, stat, open } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { MatchesCodexCreator } from "../src/lib/codex-app-server";
import type { CodexUsageRow } from "../src/lib/codex-connector";
import { dateInTimezone, localDayStartUnix } from "../src/lib/time";
import { ANALYTICS_TIMEZONE, shiftUsageDate } from "../src/lib/usage-analytics";

const counter = z.number().int().nonnegative();
const record = z.object({
  response_id: z.string().min(1),
  model: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/),
  usage: z.object({
    input_tokens: counter,
    cached_input_tokens: counter.default(0),
    output_tokens: counter,
    reasoning_output_tokens: counter.default(0),
    total_tokens: counter,
  }),
});

async function* rollouts(directory: string, start: number): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* rollouts(path, start);
    else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name) && (await stat(path)).mtimeMs >= start) {
      yield path;
    }
  }
}

export async function localCodexUsage(home: string, matches: MatchesCodexCreator, now: number) {
  const earliest = shiftUsageDate(dateInTimezone(new Date(now), ANALYTICS_TIMEZONE), -7);
  const start = localDayStartUnix(earliest, ANALYTICS_TIMEZONE) * 1000;
  const rows = new Map<string, CodexUsageRow>();
  const seen = new Set<string>();
  for (const folder of ["sessions", "archived_sessions"]) {
    const directory = join(home, folder);
    const root = await stat(directory).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!root) continue;
    for await (const path of rollouts(directory, start)) {
      const file = await open(path, "r");
      try {
        let thread: string | undefined;
        for await (const line of file.readLines()) {
          // A token_count event repeats the same charge. Only count per-response usage.
          if (!line.includes('"token_usage_record"') && !line.includes('"session_meta"')) continue;
          const entry = JSON.parse(line);
          const p = entry?.payload;
          if (entry?.type === "session_meta") {
            thread = p?.account_scoped === true && p.model_provider === "openai" &&
              matches(p.creator_user_id, p.creator_account_id) && typeof p.id === "string" ? p.id : undefined;
            continue;
          }
          if (!thread || entry?.type !== "token_usage_record" || p?.thread_id !== thread) continue;
          const at = Date.parse(entry.timestamp);
          if (!Number.isFinite(at)) throw new Error("用量时间无效");
          if (at < start || at > now) continue;
          const { model, usage, response_id: id } = record.parse(p);
          if (seen.has(id) || !usage.total_tokens) continue;
          seen.add(id);
          const date = dateInTimezone(new Date(at), ANALYTICS_TIMEZONE);
          const key = date + "/" + model;
          const row = rows.get(key) ?? {
            date, model, requests: 0, inputTokens: 0, cachedInputTokens: 0,
            outputTokens: 0, reasoningOutputTokens: 0, totalTokens: 0,
          };
          row.requests++;
          row.inputTokens += usage.input_tokens;
          row.cachedInputTokens += usage.cached_input_tokens;
          row.outputTokens += usage.output_tokens;
          row.reasoningOutputTokens += usage.reasoning_output_tokens;
          row.totalTokens += usage.total_tokens;
          rows.set(key, row);
        }
      } finally {
        await file.close();
      }
    }
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
}
