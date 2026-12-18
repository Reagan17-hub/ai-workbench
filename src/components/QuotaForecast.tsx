import { useId } from "react";
import {
  buildQuotaForecastChart,
  formatDailyRate,
  formatEarlyByDays,
  formatExhaustDate,
  formatProjectedPercent,
  type QuotaForecast as QuotaForecastData,
  type QuotaForecastStatus,
} from "@/lib/quota-forecast";

export interface QuotaForecastProps {
  forecast: QuotaForecastData | null;
  variant?: "compact" | "detail";
  windowLabel?: string;
  scopeLabel?: string;
}

function formatDetailCycleLabel(cycleLabel: string): string {
  return cycleLabel.replace(/(\d)(天)/, "$1 $2");
}

function buildDetailSummary(forecast: QuotaForecastData, scopeLabel?: string): string {
  const scopePrefix = scopeLabel ?? "";
  const cyclePhrase = formatDetailCycleLabel(forecast.cycleLabel);

  if (forecast.status === "idle") {
    return `${scopePrefix}本周期暂未消耗，按采样时剩余时间均匀使用每天可用约 ${formatDailyRate(forecast.safeRemainingDailyPercent)}。`;
  }
  if (forecast.status === "exhausted") {
    return `${scopePrefix}本周期额度已用尽，等待重置后恢复。`;
  }

  const rateText = formatDailyRate(forecast.dailyBurnPercent);
  const projectedText = formatProjectedPercent(forecast.projectedEndPercent);

  if (forecast.status === "safe") {
    const spareText = formatProjectedPercent(Math.max(0, 100 - forecast.projectedEndPercent));
    return `按${scopePrefix}当前节奏（日均 ${rateText}），${cyclePhrase}预计用 ${projectedText}，不会超额，预计结余约 ${spareText}。`;
  }
  if (forecast.status === "tight") {
    return `按${scopePrefix}当前节奏（日均 ${rateText}），${cyclePhrase}预计用 ${projectedText}，接近本周期上限。`;
  }
  if (forecast.exhaustPassed || forecast.exhaustAtMs === null) {
    return `按${scopePrefix}上次采样节奏（日均 ${rateText}），${cyclePhrase}预计用 ${projectedText}，预计用尽时间已过，建议刷新最新额度。`;
  }

  const dateText = formatExhaustDate(forecast.exhaustAtMs, forecast.nowMs, "detail");
  const dayText = forecast.exhaustCycleDay ? `第 ${forecast.exhaustCycleDay} 天` : "";
  let dayPhrase: string;
  if (dateText.includes("（") && dayText) {
    dayPhrase = `预计${dateText.replace("）", `，${dayText}）`)}`;
  } else if (dateText.startsWith("今天")) {
    dayPhrase = dayText ? `预计${dateText}（${dayText}）` : `预计${dateText}`;
  } else {
    dayPhrase = dayText ? `预计 ${dateText}（${dayText}）` : `预计 ${dateText}`;
  }

  return `按${scopePrefix}当前节奏（日均 ${rateText}），${cyclePhrase}预计用 ${projectedText}，${dayPhrase}超出额度，比重置提前${formatEarlyByDays(forecast.earlyByDays ?? 0)}。`;
}

function buildCompactLines(
  forecast: QuotaForecastData,
  scopeLabel?: string,
): { main: string; sub: string | null } {
  const scopePrefix = scopeLabel ?? "";
  if (forecast.status === "exhausted") {
    return { main: `${scopePrefix}本周期已用尽`, sub: null };
  }

  const projectedText = formatProjectedPercent(forecast.projectedEndPercent);
  const main = `${scopePrefix}${forecast.cycleLabel}预计 ${projectedText}`;
  const earlySuffix = forecast.isEarly ? " · 首日" : "";

  if (forecast.status === "safe") {
    return { main, sub: `不会超额${earlySuffix}` };
  }
  if (forecast.status === "tight") {
    return { main, sub: `接近上限${earlySuffix}` };
  }
  if (forecast.exhaustPassed || forecast.exhaustAtMs === null) {
    return { main, sub: "按上次快照可能已超额" };
  }

  const dateText = formatExhaustDate(forecast.exhaustAtMs, forecast.nowMs, "compact");
  if (dateText.startsWith("今天")) {
    return { main, sub: `预计${dateText} 超额` };
  }
  if (dateText === "明天") {
    return { main, sub: "预计明天超额" };
  }
  const dayPart = forecast.exhaustCycleDay ? `（第${forecast.exhaustCycleDay}天）` : "";
  return { main, sub: `预计 ${dateText}${dayPart}超额` };
}

function statusTag(status: QuotaForecastData["status"]): { label: string; className: string } {
  switch (status) {
    case "safe":
      return { label: "不会超额", className: "tag cyan" };
    case "tight":
      return { label: "接近上限", className: "tag warn" };
    case "exceed":
      return { label: "预计超额", className: "tag danger" };
    case "exhausted":
      return { label: "已用尽", className: "tag danger" };
    case "idle":
      return { label: "暂未消耗", className: "tag" };
  }
}

function statusStrokeColor(status: QuotaForecastStatus): string {
  switch (status) {
    case "safe":
      return "var(--accent-bar)";
    case "tight":
      return "var(--amber)";
    case "exceed":
    case "exhausted":
      return "var(--red)";
    case "idle":
      return "var(--line-strong)";
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function fracPct(fraction: number): number {
  return round1(fraction * 100);
}

function QuotaForecastCurve({
  forecast,
  variant,
}: {
  forecast: QuotaForecastData;
  variant: "compact" | "detail";
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const areaGradId = `qf-area-${forecast.status}-${rawId}`;
  const dangerGradId = `qf-danger-${rawId}`;
  const chart = buildQuotaForecastChart(forecast);
  const strokeColor = statusStrokeColor(forecast.status);
  const isDanger = forecast.status === "exceed" || forecast.status === "exhausted";

  const sx = round1(chart.sampleX * 1000);
  const sy = round1((100 - chart.sampleY) * 10);
  const tx = round1(chart.targetX * 1000);
  const ty = round1((100 - chart.targetY) * 10);
  const dx = chart.dangerStartX !== null ? round1(chart.dangerStartX * 1000) : null;

  const sampleLeftPct = fracPct(chart.sampleX);
  const sampleBottomPct = round1(chart.sampleY);
  const targetLeftPct = fracPct(chart.targetX);
  const targetBottomPct = round1(chart.targetY);
  const showTargetDot =
    chart.hasProjection &&
    forecast.status !== "idle" &&
    (targetLeftPct !== sampleLeftPct || targetBottomPct !== sampleBottomPct);

  const svg = (
    <svg
      className="qf-svg"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity={variant === "detail" ? 0.22 : 0.2} />
          <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
        </linearGradient>
        {dx !== null && dx < 1000 && (
          <linearGradient id={dangerGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--red)" stopOpacity={variant === "detail" ? 0.14 : 0.16} />
            <stop offset="100%" stopColor="var(--red)" stopOpacity={0.02} />
          </linearGradient>
        )}
      </defs>

      {dx !== null && dx < 1000 && (
        <rect
          className="qf-danger-zone"
          x={dx}
          y={0}
          width={round1(1000 - dx)}
          height={1000}
          fill={`url(#${dangerGradId})`}
        />
      )}

      {/* 100% ceiling & 0% baseline */}
      <line
        x1={0}
        y1={0}
        x2={1000}
        y2={0}
        stroke={isDanger ? "var(--red)" : "var(--line-strong)"}
        strokeOpacity={isDanger ? 0.45 : 0.65}
        strokeWidth={1.1}
        strokeDasharray="4 4"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={0}
        y1={1000}
        x2={1000}
        y2={1000}
        stroke="var(--line)"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />

      {/* Even-pace diagonal reference (0% -> 100%) */}
      <line
        className="qf-ref-line"
        x1={0}
        y1={1000}
        x2={1000}
        y2={0}
        stroke="var(--line-strong)"
        strokeOpacity={0.75}
        strokeWidth={1.1}
        strokeDasharray="3 4"
        vectorEffect="non-scaling-stroke"
      />

      {/* Observed gradient area fill */}
      {chart.sampleX > 0 && chart.sampleY > 0 && (
        <polygon points={`0,1000 ${sx},${sy} ${sx},1000`} fill={`url(#${areaGradId})`} />
      )}

      {/* Single vertical accent guide only at 100% hit point */}
      {forecast.willExceed && chart.targetX > 0 && chart.targetX < 1 && (
        <line
          x1={tx}
          y1={0}
          x2={tx}
          y2={1000}
          stroke="var(--red)"
          strokeOpacity={0.55}
          strokeWidth={1.15}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {forecast.status === "exhausted" && chart.sampleX > 0 && chart.sampleX < 1 && (
        <line
          x1={sx}
          y1={0}
          x2={sx}
          y2={1000}
          stroke="var(--red)"
          strokeOpacity={0.55}
          strokeWidth={1.15}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      )}

      {/* Observed solid trajectory */}
      {chart.sampleX > 0 && (
        <line
          className="qf-actual-line"
          x1={0}
          y1={1000}
          x2={sx}
          y2={sy}
          stroke={strokeColor}
          strokeWidth={variant === "detail" ? 2.4 : 2}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}

      {/* Projected dashed trajectory */}
      {chart.hasProjection && (
        <line
          className="qf-forecast-line"
          x1={sx}
          y1={sy}
          x2={tx}
          y2={ty}
          stroke={strokeColor}
          strokeWidth={variant === "detail" ? 2 : 1.75}
          strokeDasharray="5 4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );

  if (variant === "compact") {
    return (
      <div className="qf-mini" aria-hidden="true">
        <div className="qf-mini-canvas">
          {svg}
          <span
            className={`qf-dot qf-dot-mini qf-dot-current ${forecast.status}`}
            style={{ left: `${sampleLeftPct}%`, bottom: `${sampleBottomPct}%` }}
          />
          {showTargetDot && (
            <span
              className={`qf-dot qf-dot-mini ${forecast.willExceed ? "qf-dot-exceed" : "qf-dot-target"} ${forecast.status}`}
              style={{ left: `${targetLeftPct}%`, bottom: `${targetBottomPct}%` }}
            />
          )}
        </div>
      </div>
    );
  }

  const usedText = formatProjectedPercent(forecast.usedPercent);
  const exhaustDateShort = forecast.exhaustAtMs !== null
    ? formatExhaustDate(forecast.exhaustAtMs, forecast.nowMs, "compact")
    : null;
  const readoutText = forecast.willExceed
    ? forecast.exhaustPassed || exhaustDateShort === null
      ? `已用 ${usedText} → 预计已达 100%`
      : `已用 ${usedText} → ${exhaustDateShort} 达 100%`
    : forecast.status === "exhausted"
      ? "已用 100%"
      : forecast.status === "idle"
        ? "当前 0%"
        : `已用 ${usedText} → 预计 ${formatProjectedPercent(forecast.projectedEndPercent)}`;

  const exhaustAxisLabel = exhaustDateShort?.startsWith("今天") ? "今天" : exhaustDateShort;
  const showExceedAxisTick =
    forecast.willExceed &&
    !forecast.exhaustPassed &&
    exhaustAxisLabel !== null &&
    exhaustAxisLabel !== chart.startDateLabel &&
    exhaustAxisLabel !== chart.resetDateLabel &&
    chart.targetX >= 0.28 &&
    chart.targetX <= 0.72;

  const progressText = formatProjectedPercent(forecast.timeProgressPercent);
  const chartAriaLabel = `额度使用趋势曲线（${chart.startDateLabel} 至 ${chart.resetDateLabel} 重置）：采样时进度 ${progressText}，${readoutText}`;

  return (
    <div className="qf-chart" role="img" aria-label={chartAriaLabel}>
      <div className="qf-legend">
        <div className="qf-legend-items">
          <span><i className={`qf-swatch solid ${forecast.status}`} aria-hidden="true" />已用</span>
          {chart.hasProjection && (
            <span><i className={`qf-swatch dashed ${forecast.status}`} aria-hidden="true" />预测</span>
          )}
          <span><i className="qf-swatch ref" aria-hidden="true" />均匀线</span>
        </div>
        <span className={`qf-legend-readout ${forecast.status}`}>{readoutText}</span>
      </div>

      <div className="qf-plot">
        <div className="qf-yaxis" aria-hidden="true">
          <span className={isDanger ? "danger" : undefined}>100%</span>
          <span>0%</span>
        </div>
        <div className="qf-canvas">
          {svg}
          <span
            className={`qf-dot qf-dot-current ${forecast.status}`}
            style={{ left: `${sampleLeftPct}%`, bottom: `${sampleBottomPct}%` }}
            title={`采样时已用 ${usedText}`}
          />
          {showTargetDot && (
            <span
              className={`qf-dot ${forecast.willExceed ? "qf-dot-exceed" : "qf-dot-target"} ${forecast.status}`}
              style={{ left: `${targetLeftPct}%`, bottom: `${targetBottomPct}%` }}
              title={readoutText}
            />
          )}
        </div>
      </div>

      <div className="qf-xaxis" aria-hidden="true">
        <span />
        <div className="qf-xaxis-track">
          <span>{chart.startDateLabel}</span>
          {showExceedAxisTick && (
            <span className="qf-xaxis-exceed" style={{ left: `${targetLeftPct}%` }}>
              {exhaustAxisLabel}
            </span>
          )}
          <span>{chart.resetDateLabel} 重置</span>
        </div>
      </div>
    </div>
  );
}

export function QuotaForecast({
  forecast,
  variant = "compact",
  windowLabel,
  scopeLabel,
}: QuotaForecastProps) {
  if (!forecast) return null;

  const summary = buildDetailSummary(forecast, scopeLabel);

  if (variant === "compact") {
    if (forecast.status === "idle") return null;
    const { main, sub } = buildCompactLines(forecast, scopeLabel);
    const title = forecast.isEarly && forecast.status !== "exhausted"
      ? `${summary}（首日推算，仅供参考）`
      : summary;
    return (
      <div className={`quota-forecast ${forecast.status}`} title={title}>
        <div className="quota-forecast-head">
          <span className="quota-forecast-main">{main}</span>
          {sub && <span className="quota-forecast-sub">{sub}</span>}
        </div>
        <QuotaForecastCurve forecast={forecast} variant="compact" />
      </div>
    );
  }

  const badge = statusTag(forecast.status);
  const titleText = windowLabel ? `${windowLabel} · 趋势预测` : "趋势预测";

  return (
    <div className={`quota-forecast-detail ${forecast.status}`}>
      <div className="quota-forecast-detail-head">
        <span className="quota-forecast-detail-title">{titleText}</span>
        <div className="quota-forecast-detail-tags">
          <span className={badge.className}>{badge.label}</span>
          {forecast.isEarly && forecast.status !== "idle" && forecast.status !== "exhausted" && (
            <span className="tag">首日推算</span>
          )}
        </div>
      </div>
      <p className="quota-forecast-detail-summary">{summary}</p>
      <QuotaForecastCurve forecast={forecast} variant="detail" />
      <div className="quota-forecast-detail-metrics">
        {forecast.status !== "idle" && (
          <span>
            当前日均 <strong>{formatDailyRate(forecast.dailyBurnPercent)}/天</strong>
          </span>
        )}
        <span>
          均匀基准 <strong>{formatDailyRate(forecast.evenDailyPercent)}/天</strong>
        </span>
        {forecast.status !== "exhausted" && !forecast.exhaustPassed && (
          <span>
            采样时剩余可用 <strong>{formatDailyRate(forecast.safeRemainingDailyPercent)}/天</strong>
          </span>
        )}
      </div>
    </div>
  );
}
