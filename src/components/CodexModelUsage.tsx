"use client";

import Link from "next/link";
import { useState } from "react";
import { CODEX_ANALYTICS_ACCOUNT_ID, shiftUsageDate, usageRange, type AnalyticsDay } from "@/lib/usage-analytics";
import { summarizeModelEfficiency } from "@/lib/usage-efficiency";
import { formatUsageCount } from "@/lib/usage-format";
import styles from "./CodexModelUsage.module.css";

const periods = { day: "今日", week: "本周", recent: "近 8 天" } as const;
const counts = new Intl.NumberFormat("zh-CN");
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });
const fields = { inputTokens: "非缓存输入", cacheReadTokens: "缓存输入", outputTokens: "输出" };

export function CodexModelUsage({ days, today }: { days: AnalyticsDay[]; today: string }) {
  const [period, setPeriod] = useState<keyof typeof periods>("recent");
  const start = period === "recent" ? shiftUsageDate(today, -7) : usageRange(period, today, today).start;
  const { models } = summarizeModelEfficiency(days.filter(day => day.date >= start && day.date <= today));
  models.sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0) || a.model.localeCompare(b.model));
  const total = models.reduce((sum, row) => sum + (row.tokens ?? 0), 0);
  const requests = models.reduce((sum, row) => sum + (row.requests ?? 0), 0);

  return <section className={styles.section} aria-label="Codex 模型用量">
    <div className={styles.head}>
      <h3>模型用量</h3>
      <div className="filters" role="group" aria-label="模型统计范围">
        {(Object.keys(periods) as (keyof typeof periods)[]).map(key =>
          <button type="button" key={key} className={`filter${period === key ? " active" : ""}`}
            aria-pressed={period === key} onClick={() => setPeriod(key)}>{periods[key]}</button>)}
      </div>
      {!!days.length && <Link className="text-link" href={`/ai/usage?account=${CODEX_ANALYTICS_ACCOUNT_ID}`}>查看历史趋势 →</Link>}
    </div>
    <p className="resource-sub">{start}{start !== today && ` 至 ${today}`} · 北京时间自然日，汇总已同步设备，与上方额度重置周期可能不同。</p>
    {models.length ? <>
      <p className={styles.totals} aria-live="polite">
        {models.length} 个模型 ·{" "}
        <span title={counts.format(requests)}>{formatUsageCount(requests)} 次响应</span> ·{" "}
        <span title={`${counts.format(total)} Token`}>{formatUsageCount(total)} Token</span>
      </p>
      <ol className={styles.list}>
        {models.map(({ model, requests, tokens, tokenBreakdown }) => {
          const share = total > 0 && tokens !== null ? tokens / total : null;
          const label = share === null ? "—" : share > 0 && share < 0.001 ? "<0.1%" : percent.format(share);
          return <li key={model}>
            <details>
              <summary>
                <span className={styles.name}>{model}{model === "codex-auto-review" && <small>自动审核</small>}</span>
                <span title={requests === null ? undefined : counts.format(requests)}>{requests === null ? "—" : formatUsageCount(requests)} 次响应</span>
                <b title={tokens === null ? undefined : `${counts.format(tokens)} Token`}>{tokens === null ? "—" : formatUsageCount(tokens)} Token</b>
                <span className={styles.share}>
                  <span className="plan-bar" aria-hidden="true"><span className="plan-bar-fill" style={{ width: `${(share ?? 0) * 100}%` }} /></span>
                  {label}
                </span>
              </summary>
              <dl className={styles.fields}>
                <div><dt>总 Token</dt><dd>{tokens === null ? "—" : counts.format(tokens)}</dd></div>
                {tokenBreakdown.map(({ field, value }) => field === "cacheCreationTokens" ? null :
                  <div key={field}><dt>{fields[field]}</dt><dd>{value === null ? "—" : counts.format(value)}</dd></div>)}
              </dl>
            </details>
          </li>;
        })}
      </ol>
      <p className="resource-sub">按 Token 占比排序，展开查看输入、缓存与输出。占比不代表额度扣减比例。</p>
    </> : <p className="resource-sub" role="status">这段时间暂无模型记录。</p>}
  </section>;
}
