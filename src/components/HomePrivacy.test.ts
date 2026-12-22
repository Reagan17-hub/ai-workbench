import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FinanceSummary } from "./FinanceSummary";
import { AmountsPrivacyProvider, HomePrivacy, useAmountsHidden, useAmountsHiddenControl, type AmountsHiddenControl } from "./HomePrivacy";
import { SubscriptionsPanel } from "./SubscriptionsPanel";
import { ResourceBoard } from "./ResourceBoard";
import { UsageOverview } from "./UsageOverview";
import { emptyResources, type Resources } from "@/lib/resources";
import type { Subscription } from "@/lib/types";
import { minorToCost, summarizeBill, type MonthBill } from "@/lib/finance";
import { summarizeUsage } from "@/lib/usage-overview";

it("removes monetary values, credits and cost controls from the home markup while retaining usage and quota", () => {
  const today = "2026-12-15";
  const sampledAt = `${today}T00:00:00.000Z`;
  const now = Date.parse(sampledAt);
  const usage = summarizeUsage(today, [{ id: 1, name: "Relay", createdDate: today, days: [{ date: today, currency: "USD",
    actualCost: minorToCost(14783), requests: 37, tokens: 1225, sampledAt, modelsCurrent: false, modelsCheckedOn: null, models: [] }] }]);
  const rows: MonthBill["rows"] = [{ key: "1", title: "Sub", kind: "subscription", currency: "CNY", dates: [], gap: "", amount: minorToCost(6739) }];
  const bill: MonthBill = { month: "2026-12", start: "2026-12-01", end: today, today, cash: [], rows,
    currencies: summarizeBill(rows, [], [{ currency: "CNY", limitMinor: 97000 }]) };
  const common = { version: 1, mode: "local", sampledAt, eventId: "fixture", deviceId: "test" } as const;
  const base = { windowDays: 7, sessionsScanned: 1, sessionsIncluded: 1, sessionsIgnored: 0, allowedProviders: [], ignoredProviders: [] };
  const data: Resources = {
    ...emptyResources,
    sharedQuotas: [{ poolId: 1, modelPool: "gemini", poolName: "Shared", memberCount: 2, lastSyncedAt: sampledAt, sampledAt,
      tokenActive: true, cnyRate: 6.7, myWeeklyRequests: 9, activeWeekly: null, active5h: { remainingPercent: 62, usedPercent: 38,
        resetAt: new Date(now + 60_000).toISOString(), sampledAt, mySharePercent: 55, myAttributedQuotaPercent: 22, myCostUsd: 381.49, isComplete: true } }],
    personalCodex: { report: { ...common, quota: { plan: "plus", limits: [], credits: { balance: "592.56", unlimited: false } } } },
    personalWorkbuddy: { report: { ...common, quota: { planLabel: null, creditsToday: 87.63, creditsWindow: 97.65, windowDays: 7, contextTokens: null, contextWindow: null } } },
    personalDsh: { report: { ...common, summary: { ...base, estimatedCostTodayCny: 27.17, estimatedCostWindowCny: 74.21 } } },
    personalPi: { report: { ...common, mode: "mock", summary: { ...base, estimatedCostTodayUsd: 94.32, estimatedCostWindowUsd: 123.69 } } },
  };
  const resources = createElement(ResourceBoard, { data, now, refresh: async () => {}, onRefresh: () => {}, refreshing: new Set<number>() });
  const billing = createElement(FinanceSummary, { bill, home: true });
  const render = (value: boolean) => renderToStaticMarkup(createElement(HomePrivacy, { value }, createElement(UsageOverview, { usage, resources, billing, alerts: [] })));
  const visible = render(false);
  const hidden = render(true);
  for (const amount of ["147.83", "67.39", "970.00", "381.49", "592.56", "87.63", "97.65", "27.17", "74.21", "94.32", "123.69"]) {
    expect(visible).toContain(amount);
    expect(hidden).not.toContain(amount);
  }
  expect(hidden).not.toContain(">实扣</button>");
  expect(hidden).toContain("37 次");
  expect(hidden).toContain("62%");
  expect(hidden).toContain("••••");
});

const subscription: Subscription = {
  id: 1, accountId: null, name: "Sub", priceMinor: 12345, pricingUpdatedAt: null, currency: "CNY",
  billingCycle: "monthly", renewDate: "2027-01-15", autoRenew: true, manualUsed: "", manualUpdatedAt: null,
  notes: "", archivedAt: null, createdAt: "2026-12-01T00:00:00.000Z",
};

function financeBill(): MonthBill {
  const rows: MonthBill["rows"] = [
    { key: "api", title: "Relay", kind: "api", currency: "CNY", dates: [], gap: "", amount: minorToCost(4567) },
    { key: "sub", title: "Sub", kind: "subscription", currency: "CNY", dates: [], gap: "", amount: minorToCost(6739), subscriptionId: 1 },
  ];
  const cash: MonthBill["cash"] = [
    { id: 1, paidOn: "2026-12-10", title: "Sub", kind: "subscription", currency: "CNY", amountMinor: 8912, subscriptionId: 1 },
  ];
  return { month: "2026-12", start: "2026-12-01", end: "2026-12-15", today: "2026-12-15", cash, rows,
    currencies: summarizeBill(rows, cash, [{ currency: "CNY", limitMinor: 97000 }]) };
}

it("masks subscription prices, shares, payments and the monthly estimate in the ledger", () => {
  const bill = financeBill();
  const panel = createElement(SubscriptionsPanel, {
    catalog: { accounts: [], subscriptions: [subscription] }, today: bill.today, month: bill.month, bill,
    loading: false, onChange: async () => {}, onRecordPayment: () => {}, onEditPayment: () => {},
    onDeletePayment: () => {}, paymentPending: false,
  });
  const render = (value: boolean) => renderToStaticMarkup(createElement(HomePrivacy, { value }, panel));
  const visible = render(false);
  const hidden = render(true);
  for (const amount of ["123.45", "67.39", "89.12"]) {
    expect(visible).toContain(amount);
    expect(hidden).not.toContain(amount);
  }
  expect(hidden).toContain("•••• / 月");
  expect(hidden).toContain("当月分摊 ••••");
  expect(hidden).toContain("已登记实付 ••••");
});

it("masks the non-home finance summary (cash paid, API cost, shares, monthly estimate)", () => {
  const bill = financeBill();
  const summary = createElement(FinanceSummary, { bill, subscriptions: [subscription] });
  const render = (value: boolean) => renderToStaticMarkup(createElement(HomePrivacy, { value }, summary));
  const visible = render(false);
  const hidden = render(true);
  for (const amount of ["45.67", "67.39", "89.12", "123.45", "970.00"]) {
    expect(visible).toContain(amount);
    expect(hidden).not.toContain(amount);
  }
  expect(hidden).toContain("••••");
});

it("defaults the control to hidden with no-op toggles outside a provider", () => {
  let control: AmountsHiddenControl | undefined;
  function Probe() {
    control = useAmountsHiddenControl();
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  expect(control?.hidden).toBe(true);
  expect(() => { control?.toggle(); control?.setHidden(false); }).not.toThrow();
});

it("provides both the boolean and the control from AmountsPrivacyProvider", () => {
  let control: AmountsHiddenControl | undefined;
  let booleanHidden: boolean | undefined;
  function Probe() {
    control = useAmountsHiddenControl();
    booleanHidden = useAmountsHidden();
    return null;
  }
  // Server rendering uses the safe snapshot: hidden until the client reads
  // the stored preference, so amounts never flash on first paint.
  renderToStaticMarkup(createElement(AmountsPrivacyProvider, { workspaceId: 7 }, createElement(Probe)));
  expect(control?.hidden).toBe(true);
  expect(booleanHidden).toBe(true);
  expect(typeof control?.toggle).toBe("function");
  expect(typeof control?.setHidden).toBe("function");
});
