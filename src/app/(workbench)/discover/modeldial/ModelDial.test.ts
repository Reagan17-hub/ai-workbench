// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DialResponse, DialRow, DialSnapshot } from "@/lib/modeldial";
import { Benchmark } from "./Benchmark";
import { ModelDial } from "./ModelDial";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const minute = 60_000;
function status(age: number, fetchedAgo: number): DialResponse {
  return {
    fetchedAt: new Date(Date.now() - fetchedAgo * minute).toISOString(), fallback: false,
    snapshot: {
      view: "status", published: new Date(Date.now() - age * minute).toISOString(),
      stale: false, paused: false, services: [],
    },
  };
}

async function openMonitor(age: number) {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => Response.json(status(age, 4)));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => root.render(createElement(ModelDial, { view: "status" })));
  expect(document.body.textContent).toContain("生成于");
  return fetcher;
}

it("warns on first render when a cached observation is 18 minutes old but was fetched 4 minutes ago", async () => {
  await openMonitor(18);
  expect(document.body.textContent).toContain("监测已延迟");
});

it("expires an open monitor before the next poll and clears the warning on a new observation", async () => {
  const fetcher = await openMonitor(14);
  expect(document.body.textContent).not.toContain("监测已延迟");
  act(() => vi.advanceTimersByTime(minute + 1));
  expect(document.body.textContent).toContain("监测已延迟");
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockImplementationOnce(async () => Response.json(status(0, 0)));
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="重新读取"]')!.click());
  expect(document.body.textContent).not.toContain("监测已延迟");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

function row(name: string, rank: number | null, vendor = ""): DialRow {
  return { name, key: name, model: name, rank, vendor, effort: "", values: [100 - (rank ?? 0), 80, 70, 60, 50, 40, 10, 5] };
}

function openBoard(rows: DialRow[]) {
  const data: DialSnapshot = { view: "coding", published: "2026-12-01", rows };
  act(() => root.render(createElement(Benchmark, { data })));
}

function click(label: string) {
  const button = [...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") ?? b.textContent) === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  act(() => button.click());
}
function check(label: string) {
  const input = [...document.querySelectorAll("label")].find(l => l.textContent.includes(label))?.querySelector("input");
  if (!input) throw new Error(`Missing checkbox: ${label}`);
  act(() => input.click());
}
function tableNames() {
  return [...document.querySelectorAll('[aria-label="可横向滚动的实测成绩"] tbody button')].map(b =>
    b.getAttribute("aria-label")?.split(" ")[1]);
}

it("restores original table order for reverse picks, ties and extra efforts without changing comparison order", () => {
  openBoard([row("A", 1), row("B", 1), row("C", 3), row("D", 4), row("E", 5), row("extra", null)]);
  click("加入对比 E");
  click("加入对比 A");
  check("只看已选");
  click("综合分");
  expect(tableNames()).toEqual(["A", "E"]);
  click("原榜名次 · 模型");
  expect(tableNames()).toEqual(["A", "E"]);
  check("只看已选");
  check("全部档位");
  click("加入对比 extra");
  click("加入对比 B");
  check("只看已选");
  click("综合分");
  click("原榜名次 · 模型");
  expect(tableNames()).toEqual(["A", "B", "E", "extra"]);
  const headers = [...document.querySelectorAll('[aria-label="已选分项成绩"] thead th')];
  expect(headers.map(h => h.textContent)).toEqual(["分项", "E", "A", "extra", "B"]);
});

it("can filter an unrecognized vendor separately from all vendors", () => {
  openBoard([row("A", 1, "Meta"), row("B", 2), row("C", 3, "Amazon")]);
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="厂商"]')!;
  function filter(text: string) {
    const option = [...select.options].find(o => o.textContent === text);
    if (!option) throw new Error(`Missing option: ${text}`);
    act(() => {
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  filter("未知厂商");
  expect(tableNames()).toEqual(["B"]);
  filter("全部厂商");
  expect(tableNames()).toEqual(["A", "B", "C"]);
});
