import {
  formatDailyRate,
  formatEarlyByDays,
  formatExhaustDate,
  formatProjectedPercent,
  type QuotaForecast as QuotaForecastData,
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
        <span className="quota-forecast-main">{main}</span>
        {sub && <span className="quota-forecast-sub">{sub}</span>}
      </div>
    );
  }

  const badge = statusTag(forecast.status);
  const titleText = windowLabel ? `${windowLabel} · 趋势预测` : "趋势预测";
  const showDetailMetrics = forecast.status !== "idle";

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
      {showDetailMetrics && (
        <>
          <div className="quota-forecast-detail-metrics">
            <span>
              当前日均 <strong>{formatDailyRate(forecast.dailyBurnPercent)}/天</strong>
            </span>
            <span>
              均匀基准 <strong>{formatDailyRate(forecast.evenDailyPercent)}/天</strong>
            </span>
            {forecast.status !== "exhausted" && !forecast.exhaustPassed && (
              <span>
                采样时剩余可用 <strong>{formatDailyRate(forecast.safeRemainingDailyPercent)}/天</strong>
              </span>
            )}
          </div>
          <div className="quota-forecast-bars" aria-label="采样时周期进度与已用额度对比">
            <div className="quota-forecast-bar-row">
              <span>采样时进度</span>
              <div className="quota-forecast-bar-track" aria-hidden="true">
                <div
                  className="quota-forecast-bar-fill"
                  style={{ width: `${Math.min(100, Math.max(0, forecast.timeProgressPercent))}%` }}
                />
              </div>
              <span className="quota-forecast-bar-value">
                {formatProjectedPercent(forecast.timeProgressPercent)}
              </span>
            </div>
            <div className="quota-forecast-bar-row">
              <span>已用额度</span>
              <div className="quota-forecast-bar-track" aria-hidden="true">
                <div
                  className={`quota-forecast-bar-fill ${forecast.status}`}
                  style={{ width: `${Math.min(100, Math.max(0, forecast.usedPercent))}%` }}
                />
              </div>
              <span className="quota-forecast-bar-value">
                {formatProjectedPercent(forecast.usedPercent)}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
