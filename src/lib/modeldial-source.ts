import { readSiteAiCache, writeSiteAiCache } from "@/db/site-ai";
import { fetchPublicUrl } from "@/lib/ai-radar-fetch";
import { modelDialBoards, type DialResponse, type DialView } from "@/lib/modeldial";
import { completeEfficiency, efficiencyAssets, parseDialBoard, parseDialStatus } from "@/lib/modeldial-parser";

const minute = 60_000;
const pending = new Map<DialView, Promise<DialResponse>>();
const origin = "https://modeldial.com";
const requestOptions = {
  userAgent: "AI-Workbench/1.0 (+https://github.com/glong888/ai-workbench)",
  maxRedirects: 0, timeoutMs: 12_000,
};

async function fetchSnapshot(view: DialView, fetcher: typeof fetchPublicUrl) {
  const live = view === "status";
  const path = live ? "/api/status/summary" : modelDialBoards[view].path;
  const { body } = await fetcher(origin + path, { ...requestOptions, accept: live ? "application/json" : "text/html" });
  if (view === "status") return parseDialStatus(body);
  const board = parseDialBoard(view, body);
  if (view === "efficiency") {
    for (const asset of efficiencyAssets(body)) {
      try {
        const response = await fetcher(origin + asset, {
          ...requestOptions, timeoutMs: 4_000, maxBytes: 512 * 1024, accept: "application/javascript, */*;q=0.1",
        });
        const full = completeEfficiency(board, response.body);
        if (full) return full;
      } catch {
        // Page assets rotate independently. Keep a labelled preview if no full batch matches.
      }
    }
  }
  return board;
}

// Cache only public facts in the shared DB. Polling, refreshes and simultaneous
// sessions should never result in one upstream request per signed-in member.
async function load(view: DialView, fetcher: typeof fetchPublicUrl): Promise<DialResponse> {
  const live = view === "status";
  // Earlier efficiency snapshots were cached without validating the prices.
  const cacheKey = (view === "efficiency" ? "v3:" : "v2:") + view;
  const previous = readSiteAiCache<DialResponse["snapshot"]>("modeldial", cacheKey);
  const age = previous ? Date.now() - Date.parse(previous.createdAt) : Infinity;
  const ttl = (live ? 5 : 60) * minute;
  if (previous && age < ttl) {
    return { snapshot: previous.data, fetchedAt: previous.createdAt, fallback: false };
  }

  const backoffKey = cacheKey + ":failed";
  if (!readSiteAiCache("modeldial", backoffKey)) {
    try {
      const snapshot = await fetchSnapshot(view, fetcher);
      if (snapshot.view === "efficiency" && !snapshot.references &&
          previous?.data.view === "efficiency" && previous.data.references) {
        throw new Error("仅有首屏数据，保留完整的 Token 效率快照");
      }
      if (previous && (Date.parse(snapshot.published) < Date.parse(previous.data.published) ||
        (snapshot.view !== "status" && previous.data.view !== "status" && snapshot.rows.length < previous.data.rows.length / 2))) {
        throw new Error("来源快照回退或不完整");
      }
      const now = Date.now();
      writeSiteAiCache("modeldial", cacheKey, snapshot, "", (live ? 30 : 30 * 24 * 60) * minute, now);
      return { snapshot, fetchedAt: new Date(now).toISOString(), fallback: false };
    } catch {
      writeSiteAiCache("modeldial", backoffKey, true, "", minute);
    }
  }
  if (previous) return { snapshot: previous.data, fetchedAt: previous.createdAt, fallback: true };
  throw new Error("ModelDial 暂时无法读取，请稍后重试");
}

export function readModelDial(view: DialView, fetcher = fetchPublicUrl) {
  const existing = pending.get(view);
  if (existing) return existing;
  const request = load(view, fetcher).finally(() => pending.delete(view));
  pending.set(view, request);
  return request;
}
