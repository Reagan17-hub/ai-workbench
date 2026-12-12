"use client";

import { useState, type FormEvent } from "react";
import { apiRequest, useApi } from "@/components/ClientPage";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/ToastProvider";
import { MAX_QUOTE_LENGTH, normalizeQuote, quoteLength, type ChampionQuote } from "@/lib/champion";
import styles from "./ChampionQuoteDialog.module.css";

export function ChampionQuoteDialog({ date, onDateChange, onSaved, onClose }: {
  date: string; onDateChange: (date: string) => void; onSaved: () => void; onClose: () => void;
}) {
  const history = useApi<{ awards: ChampionQuote[] } | null>("/api/me/quote", null, 0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const toast = useToast();
  const awards = history.data?.awards ?? [];
  const award = awards.find(item => item.date === date);
  const value = award ? drafts[award.date] ?? award.quote ?? award.inheritedQuote ?? "" : "";
  const text = normalizeQuote(value);
  const length = quoteLength(text);
  const canSave = !!award && !pending && length > 0 && length <= MAX_QUOTE_LENGTH && text !== award.quote;

  function hasDraft(item: ChampionQuote) {
    return drafts[item.date] !== undefined && drafts[item.date] !== (item.quote ?? item.inheritedQuote ?? "");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/me/quote", { method: "POST", body: JSON.stringify({ date, quote: text }) });
      onSaved();
      // Stay in the editor when another date still has an unsaved draft.
      if (awards.some(item => item.date !== date && hasDraft(item))) {
        const rest = { ...drafts };
        delete rest[date];
        setDrafts(rest);
        setNotice(`${date} 的名言已保存，还有其他日期的草稿未保存。`);
        await history.refresh();
      } else {
        toast.success(`${date} 的冠军名言已保存`);
        onClose();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "名言保存失败，请重试");
    } finally {
      setPending(false);
    }
  }

  return <Modal title="我的冠军名言" onClose={() => { if (!pending) onClose(); }}>
    <form className={`form ${styles.editor}`} onSubmit={submit}>
      {history.loading && <p role="status">正在读取获奖记录…</p>}
      {history.error && <div className="notice" role="alert">获奖记录读取失败。<button type="button" className="button small" onClick={() => void history.refresh()}>重试</button></div>}
      {history.data && !award && <p className="notice" role="alert">当前账号没有这一天的获奖记录，请核对账号或获奖日期。</p>}
      {awards.length > 0 && <div className={styles.award}>
        <label className="field">获奖日期
          <select value={award?.date ?? ""} disabled={pending} onChange={event => { onDateChange(event.target.value); setError(""); setNotice(""); }}>
            {!award && <option value="" disabled>请选择本人的获奖日期</option>}
            {awards.map(item => <option key={item.date} value={item.date}>
              {item.date} · {hasDraft(item) ? "草稿" : item.quote ? "已填写" : item.inheritedQuote ? "沿用上次" : "待填写"}
            </option>)}
          </select>
        </label>
        {award?.inheritedQuote && <p className="secondary-text">沿用上次名言，保存后单独记录。</p>}
      </div>}
      {award && <div className={styles.quote}>
        <label className="field">冠军名言
          <textarea value={value} onChange={event => {
            setDrafts({ ...drafts, [date]: event.target.value });
            setError("");
            setNotice("");
          }} rows={3} disabled={pending} aria-describedby="champion-quote-hint" placeholder="写一句想和团队分享的话…" />
        </label>
        <p className="secondary-text" id="champion-quote-hint">{length}/{MAX_QUOTE_LENGTH} 字 · 团队可见，随时可修改</p>
        {length > MAX_QUOTE_LENGTH && <p className="notice" role="alert">请再精简 {length - MAX_QUOTE_LENGTH} 字。</p>}
      </div>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <div className={`form-actions ${styles.actions}`}>
        <button type="button" className="button" onClick={onClose} disabled={pending}>关闭</button>
        {award && <button type="submit" className="button primary" disabled={!canSave}>{pending ? "保存中…" : "保存名言"}</button>}
      </div>
    </form>
  </Modal>;
}
