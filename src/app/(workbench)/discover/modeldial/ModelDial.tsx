"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { useApi } from "@/components/ClientPage";
import { timestamp } from "@/components/RadarDetails";
import { shanghaiDay } from "@/lib/model-timeline";
import { modelDialBoards, products, type DialResponse, type DialStatus, type DialView } from "@/lib/modeldial";
import { Benchmark } from "./Benchmark";
import s from "./modeldial.module.css";

export function ModelDial({ view }: { view: DialView }) {
  const { data, loading, error, refresh } = useApi<DialResponse | null>(
    `/api/discover/modeldial?view=${view}`, null, view === "status" ? 300_000 : 3_600_000,
  );
  const [checking, setChecking] = useState(false);
  const snapshot = data?.snapshot;
  const board = modelDialBoards[view];
  const live = view === "status";
  return <section className={s.stack} aria-label={board.label}>
    <div className={s.source}>
      <a className="text-link" href={`https://modeldial.com${board.path}`} target="_blank" rel="noopener noreferrer">
        ModelDial {board.label} ↗
      </a>
      {snapshot && <>
        <span title={snapshot.view === "coding" ? snapshot.batch : undefined}>
          {live ? `生成于 ${timestamp(snapshot.published)}` : `数据批次 ${shanghaiDay(snapshot.published)}`}
        </span>
        {!live && view !== "efficiency" && <span>
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · 已整理和可视化
        </span>}
        <span>读取于 {timestamp(data.fetchedAt)}</span>
      </>}
      <button type="button" className={s.refresh} aria-label="重新读取" title="重新读取工作台缓存" disabled={checking || loading}
        onClick={async () => { setChecking(true); try { await refresh(); } finally { setChecking(false); } }}>
        <RefreshCw size={14} className={checking ? "sync-spinner" : undefined}/>{checking ? "读取中…" : "刷新"}
      </button>
    </div>
    {loading && <p className="empty" role="status">正在读取{board.label}数据…</p>}
    {error && <p className="notice" role="alert">{error}{snapshot && " 下面保留上次读取的结果。"}</p>}
    {data?.fallback && !live && <p className="notice" role="status">来源暂时无法更新，当前显示上次成功读取的快照。</p>}
    {snapshot && (snapshot.view === "status"
      ? <Monitor data={snapshot} outdated={Boolean(error || data.fallback)}/>
      : <Benchmark data={snapshot}/>)}
  </section>;
}

const healthLabels: Record<string, string> = {
  operational: "正常", degraded: "性能下降", partial_outage: "部分中断", major_outage: "大范围中断",
  outage: "中断", maintenance: "维护中", unknown: "暂无数据",
};
const signals: Record<string, string> = {
  normal: "正常", elevated: "偏高", warning: "预警", alert: "告警", insufficient: "样本不足", unknown: "暂无数据",
};
const percent = (value: number | null) => value == null ? "—" : `${(value * 100).toFixed(1)}%`;

function useObservationExpired(published: string) {
  const expiresAt = Date.parse(published) + 15 * 60_000;
  const subscribe = useCallback((notify: () => void) => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return () => {};
    const timer = window.setTimeout(notify, remaining);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  return useSyncExternalStore(subscribe, () => Date.now() >= expiresAt, () => false);
}

function Monitor({ data, outdated }: { data: DialStatus; outdated: boolean }) {
  const expired = useObservationExpired(data.published);
  const delayed = data.paused || data.stale || outdated || expired;
  const limit = Math.max(0.1, ...data.services.flatMap(service => service.history.map(h => h.rate ?? 0)));
  return <>
    {delayed && <p role="status" className="notice">{data.paused ? "来源已暂停采集" : "监测已延迟"}，以下为历史观测。</p>}
    <div className={s.services}>
      {data.services.map(service => <article className={s.service} key={service.product}>
        <div className={s.line}>
          <h3>{products[service.product]}</h3>
          <small>{service.release}</small>
        </div>
        <div className={s.line}>
          <span>官方服务</span>
          <strong className={service.health === "operational" && !delayed ? s.good : undefined}>
            {healthLabels[service.health] ?? service.health}
          </strong>
        </div>
        <div className={s.line}>
          <span>{service.hours ? `近 ${service.hours} 小时` : ""}降档信号</span>
          <strong className={service.signal === "normal" && !delayed ? s.good : s.warning}>
            {signals[service.signal] ?? service.signal}
          </strong>
        </div>
        <div className={s.line}>
          <small>观测值 / 基线</small>
          <span>{service.signal === "insufficient" ? "—" : `${percent(service.rate)} / ${percent(service.baseline)}`}</span>
        </div>
        <div className={s.history}>
          <div className={s.line}><small>近 24 小时降档率</small><strong>{percent(service.dayRate)}</strong></div>
          {service.history.length > 0 ? <div className={s.bars} role="img"
            aria-label={service.history.map(h => `${timestamp(new Date(h.hour * 1000).toISOString())} ${percent(h.rate)}`).join("，")}>
            {service.history.map(h => <i key={h.hour} data-missing={h.rate == null}
              title={`${timestamp(new Date(h.hour * 1000).toISOString())} · ${h.rate == null ? "样本不足" : percent(h.rate)}`}
              style={{ height: `${100 * (h.rate ?? 0) / limit}%` }}/>)}
          </div> : <small>暂无逐时观测</small>}
        </div>
      </article>)}
    </div>
    <p className={s.note}>官方服务状态与 ModelDial 实测信号分别展示。柱高表示各小时的降档率，灰色短线表示样本不足。波动本身不能证明厂商调整了模型。每 5 分钟检查一次。</p>
  </>;
}
