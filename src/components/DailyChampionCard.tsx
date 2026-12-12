import { PencilLine, Trophy } from "lucide-react";
import type { ChampionStatus } from "@/lib/champion";
import styles from "./DailyChampionCard.module.css";

export function DailyChampionCard({ status, onEdit }: { status: ChampionStatus; onEdit: (date: string) => void }) {
  const winner = status.featured;
  if (!winner) return null;
  const day = winner.date === status.today ? "今日" : winner.date === status.yesterday ? "昨日" : "";
  return <section className={styles.card} aria-labelledby="daily-star-title" data-ag-label="冠军">
    <div className={styles.header}>
      <h2 id="daily-star-title"><Trophy size={18} aria-hidden="true" />每日之星 · AI 之王</h2>
      <time dateTime={winner.date}>{day && `${day} · `}{winner.date}</time>
    </div>
    <div className={styles.content}>
      <div className={styles.winner}>
        <strong>{winner.name}</strong>
        {winner.isMine && <span className="tag">我</span>}
        {winner.inherited && <span className="tag warn">沿用上次名言</span>}
      </div>
      {winner.quote ? <blockquote>“{winner.quote}”</blockquote>
        : <p className="secondary-text">{winner.isMine ? "为这次获奖写一句名言吧，之后随时可以修改。" : "这位冠军还未留下名言。"}</p>}
    </div>
    {winner.isMine && <button type="button" className="button small primary" onClick={() => onEdit(winner.date)}>
      <PencilLine size={15} aria-hidden="true" />{winner.quote && !winner.inherited ? "修改名言" : "填写名言"}
    </button>}
  </section>;
}
