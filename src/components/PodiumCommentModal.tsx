"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Sparkles, Send, Trash2, X, CloudRain } from "lucide-react";
import { AnimatedEmoji } from "@/components/AnimatedEmoji";
import { AvatarDisplay } from "@/components/AvatarDisplay";
import { apiRequest } from "@/components/ClientPage";
import { useToast } from "@/components/ToastProvider";
import {
  countVisualUnits,
  MAX_COMMENT_EMOJIS,
  MAX_COMMENT_VISUAL_UNITS,
  sanitizeCommentText,
  type PodiumCommentRecord,
  type PodiumCommentScope,
} from "@/lib/podium-comments";
import {
  getPodiumEmoji,
  PODIUM_EMOJIS,
  PODIUM_EMOJI_CATEGORIES,
  type PodiumEmojiCategory,
} from "@/lib/podium-emojis";
import styles from "./PodiumCommentModal.module.css";

interface PodiumCommentModalProps {
  scope: PodiumCommentScope;
  scopeLabel: string;
  targetName: string;
  targetAvatarUrl?: string;
  comments: PodiumCommentRecord[];
  loading: boolean;
  autoRainEnabled: boolean;
  onToggleAutoRain: () => void;
  onReplayRain: () => void;
  onCommentCreated: (comment: PodiumCommentRecord, totalCount: number) => void;
  onCommentDeleted: (commentId: number) => void;
  onClose: () => void;
}

function formatCommentTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return new Date(ms).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

export function PodiumCommentModal({
  scope,
  scopeLabel,
  targetName,
  targetAvatarUrl,
  comments,
  loading,
  autoRainEnabled,
  onToggleAutoRain,
  onReplayRain,
  onCommentCreated,
  onCommentDeleted,
  onClose,
}: PodiumCommentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeCategory, setActiveCategory] = useState<PodiumEmojiCategory>("celebrate");
  const [text, setText] = useState("");
  const [selectedEmojis, setSelectedEmojis] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    dialog.showModal();
    inputRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const cleanedText = sanitizeCommentText(text);
  const visualUnits = countVisualUnits(cleanedText);
  const remainingUnits = MAX_COMMENT_VISUAL_UNITS - visualUnits;
  const isOverLimit = visualUnits > MAX_COMMENT_VISUAL_UNITS;
  const isWarnLimit = !isOverLimit && visualUnits >= Math.floor(MAX_COMMENT_VISUAL_UNITS * 0.85);
  const progressPercent = Math.min(100, Math.round((visualUnits / MAX_COMMENT_VISUAL_UNITS) * 100));
  const canSubmit = !pending && !isOverLimit && (cleanedText.length > 0 || selectedEmojis.length > 0);

  function addEmoji(emojiId: string) {
    if (pending || selectedEmojis.length >= MAX_COMMENT_EMOJIS) return;
    setSelectedEmojis((prev) => [...prev, emojiId]);
    setError("");
  }

  function removeEmojiAt(index: number) {
    if (pending) return;
    setSelectedEmojis((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setPending(true);
    setError("");
    try {
      const result = await apiRequest<{ item: PodiumCommentRecord; totalCount: number }>(
        "/api/team-podium-comments",
        {
          method: "POST",
          body: JSON.stringify({
            period: scope.period,
            rangeStart: scope.rangeStart,
            rangeEnd: scope.rangeEnd,
            metric: scope.metric,
            targetUserId: scope.targetUserId,
            text: cleanedText,
            emojis: selectedEmojis,
          }),
        },
      );
      setText("");
      setSelectedEmojis([]);
      onCommentCreated(result.item, result.totalCount);
      toast.success("已为榜首送出祝福弹幕");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "发送失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete(commentId: number) {
    if (deletingId !== null) return;
    setDeletingId(commentId);
    try {
      await apiRequest(`/api/team-podium-comments/${commentId}`, { method: "DELETE" });
      onCommentDeleted(commentId);
      toast.success("已撤回该条评论");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setDeletingId(null);
    }
  }

  const categoryEmojis = PODIUM_EMOJIS.filter((item) => item.category === activeCategory);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label={`给 ${targetName} 的榜首留言`}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) {
          onClose();
        }
      }}
    >
      <div className={styles.glassCard}>
        <header className={styles.header}>
          <div className={styles.targetInfo}>
            <AvatarDisplay userId={scope.targetUserId} avatarUrl={targetAvatarUrl} size="medium" />
            <div className={styles.targetMeta}>
              <div className={styles.targetTitleRow}>
                <h2 className={styles.targetName}>{targetName}</h2>
                <span className={styles.crownChip}>👑 TOP 1</span>
              </div>
              <span className={styles.scopeLabel}>{scopeLabel}</span>
            </div>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.ghostAction}
              onClick={onReplayRain}
              disabled={comments.length === 0}
              title="重播天降弹幕动效"
            >
              <Sparkles size={13} aria-hidden="true" />
              重播
            </button>
            <button
              type="button"
              className={`${styles.ghostAction}${autoRainEnabled ? ` ${styles.ghostActionActive}` : ""}`}
              aria-pressed={autoRainEnabled}
              onClick={onToggleAutoRain}
              title="进入团队排行时自动天降表情与留言"
            >
              <CloudRain size={13} aria-hidden="true" />
              进页掉落
            </button>
            <button
              type="button"
              className={styles.closeButton}
              onClick={onClose}
              disabled={pending}
              aria-label="关闭评论窗口"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className={styles.commentList} aria-live="polite">
          {loading ? (
            <p className={styles.emptyList}>正在加载榜首弹幕…</p>
          ) : comments.length === 0 ? (
            <p className={styles.emptyList}>还没有人给这位榜首留言，发第一条动态弹幕吧 ✨</p>
          ) : (
            comments.map((item) => (
              <div key={item.id} className={styles.commentItem}>
                <AvatarDisplay
                  userId={item.authorUserId ?? 1}
                  avatarUrl={item.authorAvatarUrl}
                  size="small"
                />
                <div className={styles.commentMain}>
                  <div className={styles.commentMeta}>
                    <span className={styles.commentAuthor}>{item.authorLabel}</span>
                    <span className={styles.commentTime}>{formatCommentTime(item.createdAt)}</span>
                  </div>
                  <div className={styles.commentBody}>
                    {item.emojis.length > 0 && (
                      <span className={styles.commentEmojis}>
                        {item.emojis.map((emojiId, idx) => (
                          <AnimatedEmoji
                            key={`${item.id}-${idx}`}
                            emojiId={emojiId}
                            size={item.text ? 24 : 32}
                            loop
                            autoplay
                          />
                        ))}
                      </span>
                    )}
                    {item.text && <span className={styles.commentText}>{item.text}</span>}
                  </div>
                </div>
                {item.canDelete && (
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    onClick={() => void handleDelete(item.id)}
                    disabled={deletingId === item.id}
                    aria-label="删除此条评论"
                    title="删除"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <form className={styles.composer} onSubmit={handleSubmit}>
          <div className={styles.selectedTray}>
            <div className={styles.selectedChips}>
              {selectedEmojis.length === 0 ? (
                <span className={styles.selectedHint}>点选下方动态表情，最多附带 {MAX_COMMENT_EMOJIS} 个</span>
              ) : (
                selectedEmojis.map((emojiId, idx) => {
                  const def = getPodiumEmoji(emojiId);
                  return (
                    <button
                      key={`${emojiId}-${idx}`}
                      type="button"
                      className={styles.selectedChip}
                      onClick={() => removeEmojiAt(idx)}
                      title={`移除 ${def?.label ?? "表情"}`}
                    >
                      <AnimatedEmoji emojiId={emojiId} size={22} loop autoplay />
                      <X size={11} aria-hidden="true" />
                    </button>
                  );
                })
              )}
            </div>
            <span className={styles.trayCounter}>
              表情 {selectedEmojis.length}/{MAX_COMMENT_EMOJIS}
            </span>
          </div>

          <div className={styles.inputWrap}>
            <input
              ref={inputRef}
              type="text"
              className={`${styles.input}${isOverLimit ? ` ${styles.inputOver}` : ""}`}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                if (error) setError("");
              }}
              placeholder="夸夸第一名，例如：大佬带飞 / Tokens burning!"
              disabled={pending}
              aria-describedby="podium-comment-meter"
            />
            <div className={styles.meterRow} id="podium-comment-meter">
              <span className={isOverLimit ? styles.meterTextOver : isWarnLimit ? styles.meterTextWarn : undefined}>
                {isOverLimit
                  ? `已超出 ${Math.abs(remainingUnits)} 视觉单位（中文占 2，英文/数字占 1）`
                  : `${visualUnits}/${MAX_COMMENT_VISUAL_UNITS} 视觉单位 · 约剩 ${Math.floor(remainingUnits / 2)} 汉字 / ${remainingUnits} 英文字符`}
              </span>
              <div className={styles.meterBarTrack} aria-hidden="true">
                <div
                  className={`${styles.meterBarFill}${isOverLimit ? ` ${styles.meterBarOver}` : isWarnLimit ? ` ${styles.meterBarWarn}` : ""}`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className={styles.pickerBox}>
            <div className={styles.categoryTabs} role="tablist" aria-label="动态表情分类">
              {PODIUM_EMOJI_CATEGORIES.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === category.id}
                  className={`${styles.categoryTab}${activeCategory === category.id ? ` ${styles.categoryTabActive}` : ""}`}
                  onClick={() => setActiveCategory(category.id)}
                >
                  {category.label}
                </button>
              ))}
            </div>
            <div className={styles.emojiGrid}>
              {categoryEmojis.map((emoji) => {
                const selected = selectedEmojis.includes(emoji.id);
                const full = selectedEmojis.length >= MAX_COMMENT_EMOJIS;
                return (
                  <button
                    key={emoji.id}
                    type="button"
                    className={`${styles.emojiCell}${selected ? ` ${styles.emojiCellSelected}` : ""}`}
                    onClick={() => addEmoji(emoji.id)}
                    disabled={pending || full}
                    title={`${emoji.label}（点击加入）`}
                    aria-label={emoji.label}
                  >
                    <AnimatedEmoji emojiId={emoji.id} size={30} hoverPlay loop />
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className={styles.errorBanner} role="alert">
              {error}
            </p>
          )}

          <div className={styles.footerRow}>
            <span className={styles.footerTip}>支持纯表情或图文混排，发送后立即天降显示</span>
            <button type="submit" className={styles.submitBtn} disabled={!canSubmit}>
              <Send size={14} aria-hidden="true" />
              {pending ? "发送中…" : "发送弹幕"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
