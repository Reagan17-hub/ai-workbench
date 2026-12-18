import { CalendarClock, Gauge } from "lucide-react";
import { quotaIsStale, type QuotaReport } from "@/lib/codex-connector";
import { codexWeek, planLabel, quotaWindows } from "@/lib/codex-week";
import { formatResetCountdown } from "@/lib/time";
import { computeQuotaForecast, cycleFromDurationMinutes, WEEKLY_CYCLE } from "@/lib/quota-forecast";
import { formatUsageCount } from "@/lib/usage-format";
import { QuotaForecast } from "@/components/QuotaForecast";
import { WeeklyQuotaReset } from "@/components/WeeklyQuotaReset";
import { useAmountsHidden } from "@/components/HomePrivacy";
import styles from "./CodexQuota.module.css";

const beijingTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" });
const shortTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const formatQuotaTime = (value: string) => beijingTime.format(new Date(value));
const compact = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumSignificantDigits: 3 });
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

function windowLabel(duration: number | null, index: number) {
  if (duration === 10_080) return "周额度";
  if (duration && duration % 1440 === 0) return `${duration / 1440} 天额度`;
  if (duration && duration % 60 === 0) return `${duration / 60} 小时额度`;
  return duration ? `${duration} 分钟额度` : `窗口 ${index + 1}`;
}

type Props = { report: QuotaReport; now: number };

function WindowBars({ windows, sampledAt, now, forecastVariant = "compact" }: {
  windows: ReturnType<typeof quotaWindows>; sampledAt: string; now: number; forecastVariant?: "compact" | "detail";
}) {
  return <div className={`resource-windows${forecastVariant === "detail" ? " detail-windows" : ""}`}>
    {windows.map(({ id, index, resetAt, durationMinutes, usedPercent }) => {
      const used = quotaIsStale(sampledAt, now, resetAt) ? null : usedPercent;
      const remaining = used === null ? null : Number((100 - used).toFixed(2));
      const tone = remaining === null ? "" : remaining <= 10 ? " critical" : remaining <= 30 ? " warning" : "";
      const label = `${id !== "codex" ? `${id} · ` : ""}${windowLabel(durationMinutes, index)}`;
      const cycle = cycleFromDurationMinutes(durationMinutes);
      const forecast = cycle ? computeQuotaForecast({ usedPercent, resetAt, sampledAt, now, cycle }) : null;
      return <div className="plan-row" key={`${id}-${index}`}>
        <div className="plan-row-head">
          <span className="plan-label">{label}</span>
          <strong className={`plan-percent${tone}`}>{remaining === null ? "未知" : `剩 ${number.format(remaining)}%`}</strong>
        </div>
        {remaining !== null && <div className="plan-bar" aria-hidden="true">
          <div className={`plan-bar-fill${tone}`} style={{ width: `${remaining}%` }} />
        </div>}
        {durationMinutes === 10_080
          ? <WeeklyQuotaReset resetAt={resetAt} remaining={remaining} sampledAt={sampledAt} now={now} />
          : <span className="plan-row-foot">{resetAt ? `${shortTime.format(Date.parse(resetAt))} ${Date.parse(resetAt) <= now ? "已过重置时间" : "重置"}` : "重置时间未知"}</span>}
        {forecast && <QuotaForecast forecast={forecast} variant={forecastVariant} windowLabel={forecastVariant === "detail" ? label : undefined} />}
      </div>;
    })}
  </div>;
}

export function CodexQuota({ report, now, detail = false }: Props & { detail?: boolean }) {
  const { quota, sampledAt } = report;
  const hidden = useAmountsHidden();
  const { week, others, stale, expired, used, remaining, start, daily, usage, estimate } = codexWeek(report, now);
  const weekForecast = week ? computeQuotaForecast({
    usedPercent: week.usedPercent,
    resetAt: week.resetAt,
    sampledAt,
    now,
    cycle: WEEKLY_CYCLE,
  }) : null;
  const balance = quota.credits?.balance;
  const credits = quota.credits?.unlimited ? "积分不限" : balance && (detail || Number(balance) !== 0) ? `${balance} 积分` : null;
  const color = remaining === null ? "var(--muted)" : remaining <= 10 ? "var(--red)" : remaining <= 30 ? "var(--amber)" : "var(--cyan)";
  const footer = <div className="resource-footer">
    <span className={`resource-status${stale ? " stale" : ""}`}>
      {stale ? "快照已过期 · " : "采样于 "}<time dateTime={sampledAt}>{formatQuotaTime(sampledAt)}</time>
    </span>
    <span>{planLabel(quota.plan)}{!hidden && !stale && credits ? ` · ${credits}` : ""}</span>
  </div>;

  if (!detail) {
    const windows = week ? [week, ...others] : others;
    return <>
      {windows.length ? <WindowBars windows={windows} now={now} sampledAt={sampledAt} /> : <p className="resource-sub">当前额度未知</p>}
      {estimate && <p className="resource-sub">整周{estimate.early ? "粗估" : "估算"}约 {compact.format(estimate.tokens)} Token · 含缓存</p>}
      {footer}
    </>;
  }

  return <>
    <div className={styles.dashboard}>
      <section className={styles.window}>
        <h3><Gauge size={18} aria-hidden="true" />周额度<span>7 天</span></h3>
        <div className={styles.overview}>
          <div className={styles.ring} style={{ background: `conic-gradient(${color} ${remaining ?? 0}%, var(--panel-strong) 0)` }}>
            <div><strong style={{ color }}>{remaining === null ? "—" : `${number.format(remaining)}%`}</strong>剩余</div>
          </div>
          <div className={styles.reset}>
            <strong>{!week ? "未返回周窗口" : expired ? "已到重置时间" : stale ? "快照已过期" : used === null ? "用量未知" : `已用 ${number.format(used)}%`}</strong>
            {week?.resetAt && !expired && <span><CalendarClock size={15} aria-hidden="true" />{formatResetCountdown(week.resetAt, now)}</span>}
            <p>{!week ? "以官方返回的窗口为准" : expired || stale ? "等待本机同步新额度" : week.resetAt ? `${shortTime.format(Date.parse(week.resetAt))} 重置（北京时间）` : "重置时间未知"}</p>
          </div>
        </div>
        {daily !== null && week?.resetAt && <p className={styles.pace}>
          {Date.parse(week.resetAt) - now > 86_400_000
            ? <>均匀用到重置，每天可用约 <b>{number.format(daily)}%</b> 的周额度</>
            : <>距重置不超过一天，本周期还可用 <b>{number.format(daily)}%</b></>}
        </p>}
        {weekForecast && <QuotaForecast forecast={weekForecast} variant="detail" />}
      </section>
      <section className={styles.capacity}>
        <h3>整周大约能用多少<span>{estimate ? estimate.early ? "早期粗估" : "按本机用量估算" : "本机统计"}</span></h3>
        {estimate ? <>
          <div className={styles.total}>约 <strong>{compact.format(estimate.tokens)}</strong> Token <span>约 {compact.format(estimate.requests)} 次响应</span></div>
          <p>本机用量除以已用比例，含缓存输入。{estimate.early && "当前样本较少，估值波动大。"}模型、缓存和其他设备会影响结果，本次官方数据只提供比例。</p>
        </> : <p className={styles.reason}>{
          stale || expired ? "等待新的额度快照，暂不估算。" :
          !week?.resetAt || used === null ? "没有完整的官方周窗口，暂不估算。" :
          !usage ? "缺少同一周期的本机统计。Linux 请使用 codex-cost 0.1.1 或更新版本。" :
          used >= 100 ? "本周期额度已用完，下方为本机实际用量。" :
          "样本不足。周额度已用达到 2% 且本机至少有 10 次有效响应后显示粗估。"
        }</p>}
        {usage && start !== null && <div className={styles.actual}>
          <span>本机已用 · {shortTime.format(start)} 起</span>
          <b>
            <span title={`${number.format(usage.totalTokens)} Token`}>{formatUsageCount(usage.totalTokens)} Token</span> ·{" "}
            <span title={number.format(usage.requests)}>{formatUsageCount(usage.requests)} 次响应</span>
          </b>
        </div>}
      </section>
    </div>
    {others.length > 0 && <WindowBars windows={others} sampledAt={sampledAt} now={now} forecastVariant="detail" />}
    {footer}
  </>;
}
