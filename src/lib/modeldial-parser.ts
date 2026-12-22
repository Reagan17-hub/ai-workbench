import { z } from "zod";
import { inferVendorName } from "@/lib/ai-radar-parsers";
import {
  modelDialBoards, products, type DialBoard, type DialRow, type DialSnapshot, type DialStatus,
} from "@/lib/modeldial";

const score = z.number().min(0).max(100);
const identifier = z.string().trim().min(1).max(256);
const timestamp = z.iso.datetime({ offset: true });

function plain(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    .replaceAll("&amp;", "&").replaceAll("&#39;", "'").replaceAll("&quot;", '"');
}

function numeric(cell: string) {
  if (!/^\d+(\.\d+)?$/.test(cell)) throw new Error("无效的实测数值");
  return z.number().nonnegative().parse(Number(cell));
}

function duration(cell: string) {
  const value = cell.split("·")[0].trim();
  const match = value.match(/^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/);
  if (!match || !value) return null;
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) + Number(match[3] ?? 0) / 60;
}

// ModelDial's provider can be a third-party inference host. Use model families
// for IDs that omit the maker prefix, and leave unrecognized makers unset.
function dialVendor(model: string, name: string) {
  if (/^muse-(?:wonder|ember|spark)\b/i.test(model)) return "Meta";
  if (/^mimo-v\d/i.test(model)) return "Xiaomi";
  if (/^ergo-\d/i.test(model)) return "Amazon";
  if (/^devin\//i.test(model)) return "Devin";
  if (/^sensenova\//i.test(model)) return "SenseNova";
  if (/^longcat-\d/i.test(model)) return "LongCat";
  if (/^ling-\d/i.test(model)) return "Ant Ling";
  return inferVendorName(null, model) || inferVendorName(null, name);
}

// Read the published table, including ties. The standalone JSON downloads can
// describe a different scoring policy (especially Harness) or an earlier batch.
function parseRow(view: DialBoard, attrs: string, html: string): DialRow {
  const model = identifier.parse(attrs.match(/\bdata-(?:model-id|model|harness)="([^"]+)"/)?.[1]);
  const cells = [...html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
  const rank = z.number().int().positive().parse(numeric(plain(cells[0])));
  const efficiency = view === "efficiency";
  const name = identifier.parse(efficiency ? plain(cells[1]) :
    cells[1].match(/<strong>(?:<(?:a|button)\b[^>]*>)?([^<]+)/)?.[1]);
  const vendor = view === "harness" ? "" : dialVendor(model, name);
  const timed = view === "coding" || view === "intelligence";
  const effort = timed ? cells[1].match(/class="effort-label">([^<]+)/)?.[1] ?? "" : "";
  const key = html.match(/\bdata-key="([^"]+)"/)?.[1] ?? model;
  const values: DialRow["values"] = [];
  if (efficiency) {
    const multiplier = plain(cells[2]).match(/^([\d.]+)×$/);
    const list = plain(cells[3]).match(/^\$([\d.]+)$/);
    const effective = plain(cells[4]).match(/^\$([\d.]+)(?:\s|$)/);
    if (!multiplier || !list || !effective) throw new Error("Token 费用字段不完整");
    values.push(numeric(multiplier[1]), numeric(list[1]), numeric(effective[1]));
  } else {
    const axes = modelDialBoards[view].axes;
    const labels = [...cells[1].matchAll(/<small>([^<]+)<\/small>/g)].map(m => m[1]);
    if (labels.length !== axes.length || labels.some((label, i) => axes[i] !== label)) {
      throw new Error("榜单评分维度发生变化");
    }
    for (let i = 0; i <= axes.length; i++) {
      values.push(score.parse(numeric(plain(cells[i + 2]).replace(/%$/, ""))));
    }
    if (timed) {
      const cost = plain(cells[axes.length + 4]).match(/^\$([\d.]+)$/);
      values.push(duration(plain(cells[axes.length + 3])), cost ? numeric(cost[1]) : null);
    }
  }
  return { key, model, name: plain(name), vendor, effort, rank, values };
}

const identityFields = z.object({ model_id: identifier, candidate_id: identifier, reasoning_effort: identifier });
const codingEntry = identityFields.extend({
  score_policy: z.literal("five-axis"), five_axis_variant: z.literal("mainline"),
  overall_score: score, backend_score: score, frontend_score: score,
  mainline_closure_score: score, aesthetic_score: score, maintainability_score: score,
});
const publication = z.object({
  snapshot: z.object({ batch_id: identifier, published_at: timestamp, entries: z.array(z.unknown()) }),
  hiddenModelIds: z.array(z.string()),
  metrics: z.record(z.string(), z.object({
    overall: z.object({
      elapsed_ms: z.number().nonnegative().nullish(),
      estimated_api_cost_usd: z.number().nonnegative().nullish(),
      cost_coverage: z.string().optional(),
    }).optional(),
  })),
  effortDisplayNames: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});

// Only enrich with the embedded publication from the very same response.
// A model/effort can occur on several routes. The first published route wins,
// including when that route has no complete five-axis score.
function addEfforts(board: DialSnapshot, html: string) {
  const raw = html.match(/<script id="modeldial-publication" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!raw) return;
  const { snapshot, metrics, hiddenModelIds, effortDisplayNames } = publication.parse(JSON.parse(raw));
  board.batch = snapshot.batch_id;
  board.published = snapshot.published_at;
  const hidden = new Set(hiddenModelIds);
  const ranked = new Map(board.rows.map(row => [row.model, row]));
  const seen = new Set(board.rows.map(row => row.key));
  for (const rawEntry of snapshot.entries) {
    const identity = identityFields.parse(rawEntry);
    const { model_id: model, candidate_id: id, reasoning_effort: effort } = identity;
    const key = `${model}~${effort}`;
    const row = ranked.get(model);
    if (!row || hidden.has(model) || hidden.has(id) || seen.has(key)) continue;
    seen.add(key);
    const parsed = codingEntry.safeParse(rawEntry);
    if (!parsed.success) continue;
    const entry = parsed.data;
    const totals = metrics[id]?.overall;
    const complete = totals?.cost_coverage === "complete" || totals?.cost_coverage === "estimated";
    board.rows.push({
      ...row, key, rank: null, effort: effortDisplayNames?.[model]?.[effort] ?? effort,
      values: [
        entry.overall_score, entry.backend_score, entry.frontend_score, entry.mainline_closure_score,
        entry.aesthetic_score, entry.maintainability_score,
        totals?.elapsed_ms == null ? null : totals.elapsed_ms / 60_000,
        complete ? totals?.estimated_api_cost_usd ?? null : null,
      ],
    });
  }
}

export function parseDialBoard(view: DialBoard, html: string): DialSnapshot {
  const table = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1];
  const date = html.match(/数据快照\s*·\s*(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!table || !date) throw new Error("榜单快照不完整");
  const published = z.iso.date().parse([date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join("-"));
  const rows = [...table.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)].map(m => parseRow(view, m[1], m[2]));
  if (!rows.length || rows.length !== new Set(rows.map(r => r.key)).size ||
      rows.some((row, i) => row.rank !== i + 1 && row.rank !== rows[i - 1]?.rank)) {
    throw new Error("名次不连续或配置重复");
  }
  const board: DialSnapshot = { view, published, rows };
  if (view === "coding") addEfforts(board, html);
  return board;
}

// Only read JSON literals from the public page bundle. Never evaluate scripts.
export function efficiencyAssets(html: string) {
  const declaration = html.replaceAll('\\"', '"').match(/\[([^\[\]]{1,1600})\],"TokenEfficiencyPage"\]/)?.[1] ?? "";
  return [...declaration.matchAll(/"(\/_next\/static\/chunks\/[a-zA-Z0-9_-]{1,80}\.js)"/g)]
    .map(m => m[1]).slice(-3).reverse();
}

const efficiencyResult = z.object({
  id: identifier, mult: z.number().positive(), effOutPerM: z.number().nonnegative(), truncated: z.boolean(),
});
const efficiencyData = z.object({
  meta: z.object({ snapshotDate: z.iso.date(), rankedCount: z.number().int(), unrankedCount: z.number().int() }),
  ranked: z.array(efficiencyResult.extend({
    multRank: z.number().int().positive(), listOutPerM: z.number().nonnegative(), ranked: z.literal(true),
  })),
  unranked: z.array(efficiencyResult),
});

export function completeEfficiency(preview: DialSnapshot, asset: string): DialSnapshot | null {
  const raw = asset.match(/JSON\.parse\('(\{"meta":\{"snapshotDate":[^']+)'\)/)?.[1];
  if (!raw) return null;
  const { meta, ranked, unranked } = efficiencyData.parse(JSON.parse(raw));
  // The page displays both prices to two decimals. The rounded multiplier
  // cannot reproduce the effective price, so check each published value.
  const matchesPreview = preview.rows.every((row, i) => {
    const item = ranked[i];
    return item?.id === row.model && item.multRank === row.rank && item.mult === row.values[0] &&
      Number(item.listOutPerM.toFixed(2)) === row.values[1] &&
      Number(item.effOutPerM.toFixed(2)) === row.values[2];
  });
  if (meta.snapshotDate !== preview.published || meta.rankedCount !== ranked.length ||
      meta.unrankedCount !== unranked.length || new Set(ranked.map(r => r.id)).size !== ranked.length ||
      ranked.some((r, i) => r.multRank !== i + 1 || r.truncated) || !matchesPreview) {
    throw new Error("Token 效率数据与页面批次不符");
  }
  const rows = ranked.map((row, i) => ({
    key: row.id, model: row.id, name: preview.rows[i]?.name ?? row.id,
    vendor: dialVendor(row.id, preview.rows[i]?.name ?? row.id), rank: row.multRank, effort: "",
    values: [row.mult, row.listOutPerM, row.effOutPerM],
  }));
  return { ...preview, rows, references: unranked };
}

const rate = z.number().min(0).max(1).nullable();
const signal = z.object({
  last24h: z.object({ rate }),
  currentWindow: z.object({
    status: identifier, windowHours: z.number().positive().nullable(), rate, baselineRate: rate,
  }),
  hourly24h: z.array(z.object({
    hourStart: z.number().int().positive().max(1e11), hasEnoughSamples: z.boolean(), isLivePoint: z.boolean().optional(), rate,
  })).max(48),
});
const summary = z.object({
  generatedAtUtc: timestamp, collectionPaused: z.boolean(),
  officialStatus: z.record(z.string(), z.object({ health: identifier, freshness: z.string().optional() })),
  cliReleases: z.record(z.string(), z.object({ tag: identifier.nullable() })),
  fingerprintSignal: z.object({ stale: z.boolean(), products: z.record(z.string(), signal) }),
});

export function parseDialStatus(body: string): DialStatus {
  const data = summary.parse(JSON.parse(body));
  const services = (Object.keys(products) as (keyof typeof products)[]).map(product => {
    const source = data.fingerprintSignal.products[product];
    const official = data.officialStatus[product];
    const window = source?.currentWindow;
    return {
      product, health: official?.freshness === "fresh" ? official.health : "unknown",
      release: data.cliReleases[product]?.tag ?? null,
      signal: window?.status ?? "unknown", hours: window?.windowHours ?? null,
      rate: window?.rate ?? null, baseline: window?.baselineRate ?? null,
      dayRate: source?.last24h.rate ?? null,
      history: source?.hourly24h.filter(h => !h.isLivePoint).slice(-24)
        .map(h => ({ hour: h.hourStart, rate: h.hasEnoughSamples ? h.rate : null })) ?? [],
    };
  });
  if (services.every(s => s.signal === "unknown" && s.health === "unknown")) throw new Error("监测结果为空");
  return { view: "status", published: data.generatedAtUtc, paused: data.collectionPaused, stale: data.fingerprintSignal.stale, services };
}
