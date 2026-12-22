import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/discover/modeldial/route";
import { closeIdentity, login, setLogin } from "@/db/identity";
import { dialColumns, modelDialBoards, sortedRows, type DialBoard } from "@/lib/modeldial";
import { completeEfficiency, efficiencyAssets, parseDialBoard, parseDialStatus } from "@/lib/modeldial-parser";
import { readModelDial } from "@/lib/modeldial-source";

function sample(view: DialBoard, rank = 1, name = "GPT Example") {
  const axes = modelDialBoards[view].axes;
  const labels = axes.map(axis => `<small>${axis}</small>`).join("");
  const timed = view === "coding" || view === "intelligence";
  const values = view === "efficiency" ? ["1.25×", "$10.00", "$12.50 <span>标 $10.00</span>"]
    : ["85.4", ...axes.map(axis => axis === "稳定完成率" ? "92%" : "70"), ...(timed ? ["1h 05m", "暂无"] : [])];
  const head = view === "efficiency" ? name : `<strong>${name}</strong>${labels}`;
  return `数据快照 · 2026/12/1<tbody><tr data-model="gpt-test"><td>${rank}</td><td>${head}</td>` +
    values.map(v => `<td>${v}</td>`).join("") + '</tr></tbody>';
}

const firstPrice = { id: "gpt-test", listOutPerM: 10, mult: 1.25, effOutPerM: 12.5, multRank: 1, ranked: true, truncated: false };
function efficiencyAsset(ranked: (typeof firstPrice & { provider?: string })[]) {
  const data = {
    meta: { snapshotDate: "2026-12-01", rankedCount: ranked.length, unrankedCount: 1 },
    ranked,
    unranked: [{ ...firstPrice, id: "third", ranked: false, truncated: true }],
  };
  return `JSON.parse('${JSON.stringify(data)}')`;
}

const status = JSON.stringify({
  generatedAtUtc: "2026-12-01T12:00:00Z", collectionPaused: false,
  officialStatus: { codex: { health: "operational", freshness: "fresh" } },
  cliReleases: { codex: { tag: "v1" } },
  fingerprintSignal: {
    stale: false,
    products: { codex: {
      currentWindow: { status: "insufficient", windowHours: 2, rate: null, baselineRate: 0.15 },
      last24h: { rate: 0 },
      hourly24h: [{ hourStart: 1700000000, hasEnoughSamples: false, rate: 0 }],
    } },
  },
});

describe("ModelDial published facts", () => {
  it.each(["intelligence", "coding", "writing", "factuality", "harness", "efficiency"] as const)("reads %s in column order", view => {
    const board = parseDialBoard(view, sample(view));
    expect(board.published).toBe("2026-12-01");
    const [row] = board.rows;
    expect(row.values).toHaveLength(dialColumns(view).length);
    if (view === "efficiency") expect(row.values).toEqual([1.25, 10, 12.5]);
    else expect(row.values[0]).toBe(85.4);
    if (view === "harness") expect(row.values[1]).toBe(92);
    if (view === "intelligence") expect(row.values.slice(-2)).toEqual([65, null]);
  });

  it("rejects missing, shifted, malformed or partial boards", () => {
    expect(() => parseDialBoard("writing", "<tbody></tbody>")).toThrow();
    expect(() => parseDialBoard("coding", sample("coding", 2))).toThrow();
    expect(() => parseDialBoard("coding", sample("coding").replace("后端工程", "其他"))).toThrow();
    expect(() => parseDialBoard("writing", sample("writing").replace("85.4", "101"))).toThrow();
  });

  it("keeps published scores and only adds valid, unranked extra efforts from the same batch", () => {
    const entry = {
      model_id: "gpt-test", candidate_id: "x", reasoning_effort: "high", score_policy: "five-axis",
      five_axis_variant: "mainline", overall_score: 78, backend_score: 75, frontend_score: 77,
      mainline_closure_score: 78, aesthetic_score: 60, maintainability_score: 75,
    };
    const embedded = {
      snapshot: { batch_id: "sample", published_at: "2026-12-01T00:00:00Z", entries: [
        entry, entry, { ...entry, reasoning_effort: "max" }, { ...entry, model_id: "unlisted" },
        { ...entry, reasoning_effort: "low", candidate_id: "hidden" }, { ...entry, reasoning_effort: "medium", overall_score: null },
      ] },
      metrics: { x: { overall: { elapsed_ms: 90000, estimated_api_cost_usd: 2, cost_coverage: "partial" } } },
      hiddenModelIds: ["hidden"],
    };
    const html = sample("coding").replace("<td>1", '<td data-key="gpt-test~max">1');
    const board = parseDialBoard("coding", html + `<script id="modeldial-publication" type="application/json">${JSON.stringify(embedded)}</script>`);
    expect(board.rows).toHaveLength(2);
    expect(board.rows[0].rank).toBe(1);
    expect(board.rows[1]).toMatchObject({ effort: "high", rank: null, values: [78, 75, 77, 78, 60, 75, 1.5, null] });
    expect(sortedRows(board.rows, 6, true)[0].effort).toBe("high");
    for (const ascending of [true, false]) {
      expect(sortedRows([board.rows[1], { ...board.rows[0], values: [0] }], 0, ascending).at(-1)?.rank).toBe(ascending ? null : 1);
      expect(sortedRows([board.rows[1], { ...board.rows[0], values: [null] }], 0, ascending).at(-1)?.rank).toBe(1);
    }
  });

  it("only accepts same-site static asset paths and a matching, complete efficiency publication", () => {
    const paths = ["https://other.invalid/s.js", "/_next/static/chunks/../../no.js", "/_next/static/chunks/valid-a1.js"];
    expect(efficiencyAssets(JSON.stringify([1, paths, "TokenEfficiencyPage"]))).toEqual([paths[2]]);
    const preview = parseDialBoard("efficiency", sample("efficiency"));
    const asset = efficiencyAsset([firstPrice, { ...firstPrice, id: "second", multRank: 2 }]);
    const full = completeEfficiency(preview, asset);
    expect(full?.rows.map(r => r.name)).toEqual(["GPT Example", "second"]);
    expect(full?.references).toEqual([{ id: "third", truncated: true, mult: 1.25, effOutPerM: 12.5 }]);
    expect(() => completeEfficiency(preview, asset.replace("12-01", "12-02"))).toThrow();
    expect(() => completeEfficiency(preview, asset.replace('"rankedCount":2', '"rankedCount":3'))).toThrow();
    expect(completeEfficiency(preview, "unrelated chunk")).toBeNull();
  });

  it("checks both prices on later preview rows at display precision without recomputing effective cost", () => {
    const preview = parseDialBoard("efficiency", sample("efficiency"));
    preview.rows.push({ ...preview.rows[0], model: "second", key: "second", rank: 2, values: [1.03, 40, 41.11] });
    const second = { ...firstPrice, id: "second", multRank: 2, mult: 1.03, listOutPerM: 40.004, effOutPerM: 41.108 };
    const full = completeEfficiency(preview, efficiencyAsset([firstPrice, second]));
    expect(full?.rows[1].values).toEqual([1.03, 40.004, 41.108]);
    for (const field of ["listOutPerM", "effOutPerM"] as const) {
      expect(() => completeEfficiency(preview, efficiencyAsset([firstPrice, { ...second, [field]: second[field] + 0.01 }]))).toThrow();
    }
  });

  it("identifies model makers independently of the inference provider in both tables", () => {
    const models = [
      "muse-wonder", "muse-ember", "muse-ember-1.1", "muse-spark-1.2", "muse-spark-1.3",
      "mimo-v2.6-pro", "mimo-v2.6-flash", "ergo-1.0", "unknown-model",
    ];
    const preview = parseDialBoard("efficiency", sample("efficiency", 1, "Muse Wonder").replace("gpt-test", "muse-wonder"));
    expect(preview.rows[0].vendor).toBe("Meta");
    const full = completeEfficiency(preview, efficiencyAsset(models.map((id, i) => ({
      ...firstPrice, id, provider: "Google", multRank: i + 1,
    }))));
    expect(full?.rows.map(r => r.vendor)).toEqual(["Meta", "Meta", "Meta", "Meta", "Meta", "Xiaomi", "Xiaomi", "Amazon", ""]);
  });

  it("keeps official health separate from insufficient samples and preserves true zeroes", () => {
    const result = parseDialStatus(status);
    expect(result.services.find(s => s.product === "codex")).toMatchObject({
      health: "operational", signal: "insufficient", dayRate: 0, rate: null, history: [{ rate: null }],
    });
    expect(result.services.find(s => s.product === "gemini")?.health).toBe("unknown");
    expect(() => parseDialStatus(status.replace("0.15", "12"))).toThrow();
  });
});

describe("ModelDial site cache and route", () => {
  let directory: string;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "aiw-modeldial-"));
    vi.stubEnv("AIW_DATA_DIR", directory);
    closeIdentity();
  });
  afterEach(() => {
    closeIdentity();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it.each(["listOutPerM", "effOutPerM"] as const)("preserves the complete snapshot on a %s conflict, even at half size", async field => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const html = sample("efficiency") + '[1,["/_next/static/chunks/prices.js"],"TokenEfficiencyPage"]';
    const second = { ...firstPrice, id: "second", multRank: 2 };
    let asset = efficiencyAsset([firstPrice, second]);
    const fetcher = vi.fn(async (url: string) => ({
      url, status: 200, contentType: "text/html", body: url.endsWith(".js") ? asset : html,
    }));
    const first = await readModelDial("efficiency", fetcher);
    expect(first.snapshot).toMatchObject({ rows: [{ values: [1.25, 10, 12.5] }, { model: "second" }] });
    vi.advanceTimersByTime(3_600_001);
    asset = efficiencyAsset([{ ...firstPrice, [field]: 80 }, second]);
    expect(await readModelDial("efficiency", fetcher)).toEqual({ ...first, fallback: true });
    expect(await readModelDial("efficiency", fetcher)).toEqual({ ...first, fallback: true });
    expect(fetcher).toHaveBeenCalledTimes(4);

    // Without a retained complete snapshot, use only the labelled source preview.
    vi.advanceTimersByTime(31 * 86_400_000);
    const cold = await readModelDial("efficiency", fetcher);
    expect(cold.snapshot).toEqual(parseDialBoard("efficiency", html));
  });

  it("uses one fetch for concurrent readers and keeps good data on parse failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetcher = vi.fn(async (url: string) => ({ url, status: 200, contentType: "text/html", body: sample("coding") }));
    const [first, second] = await Promise.all([readModelDial("coding", fetcher), readModelDial("coding", fetcher)]);
    expect(first).toEqual(second);
    await readModelDial("coding", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://modeldial.com/leaderboard/coding");
    vi.advanceTimersByTime(3_600_001);
    fetcher.mockResolvedValue({ url: "", status: 200, contentType: "text/html", body: "no results" });
    expect(await readModelDial("coding", fetcher)).toEqual({ ...first, fallback: true });
    expect((await readModelDial("coding", fetcher)).fallback).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("backs off on cold failures, refreshes status at five minutes and expires stale monitoring", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetcher = vi.fn(async (url: string) => ({ url, status: 200, contentType: "application/json", body: status }));
    fetcher.mockRejectedValueOnce(new Error("offline"));
    await expect(readModelDial("status", fetcher)).rejects.toThrow();
    await expect(readModelDial("status", fetcher)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(61_000);
    await readModelDial("status", fetcher);
    vi.advanceTimersByTime(299_000);
    await readModelDial("status", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2000);
    fetcher.mockRejectedValue(new Error("offline"));
    expect((await readModelDial("status", fetcher)).fallback).toBe(true);
    vi.advanceTimersByTime(1_800_000);
    await expect(readModelDial("status", fetcher)).rejects.toThrow();
  });

  it("requires login, rejects arbitrary sources and enforces the site monitoring switch", async () => {
    const url = "https://example.org/api/discover/modeldial?view=";
    expect((await GET(new Request(url + "coding"))).status).toBe(401);
    await setLogin("tester", "test-password");
    const session = await login("tester", "test-password");
    if (session.status !== "ok") throw new Error("login failed");
    const headers = { cookie: "aiw_session=" + session.token };
    for (const view of ["__proto__", "https://example.net/", "constructor"]) {
      expect((await GET(new Request(url + view, { headers }))).status).toBe(400);
    }
    vi.stubEnv("AIW_MODELDIAL_STATUS", "false");
    expect((await GET(new Request(url + "status", { headers }))).status).toBe(403);
  });
});
