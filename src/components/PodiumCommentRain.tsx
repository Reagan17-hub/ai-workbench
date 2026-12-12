"use client";

import { useEffect, type CSSProperties } from "react";
import { AnimatedEmoji } from "@/components/AnimatedEmoji";
import type { PodiumCommentRecord } from "@/lib/podium-comments";
import styles from "./PodiumCommentRain.module.css";

export interface PodiumRainDrop {
  instanceId: string;
  comment: PodiumCommentRecord;
  lanePercent: number;
  delayMs: number;
  durationMs: number;
  swayPx: number;
  tiltStartDeg: number;
  tiltMidDeg: number;
}

export function buildRainDrops(
  comments: readonly PodiumCommentRecord[],
  options?: { maxDrops?: number; staggerMs?: number; batchKey?: string },
): PodiumRainDrop[] {
  const maxDrops = options?.maxDrops ?? 12;
  const staggerMs = options?.staggerMs ?? 280;
  const batchKey = options?.batchKey ?? String(Date.now());
  const selected = comments.slice(0, maxDrops);
  if (selected.length === 0) return [];

  // Shuffled horizontal lanes between 12% and 88% to spread bubbles cleanly across the viewport.
  const laneCount = Math.max(selected.length, 6);
  const lanes = Array.from({ length: laneCount }, (_, idx) => {
    const ratio = laneCount === 1 ? 0.5 : idx / (laneCount - 1);
    return Math.round(14 + ratio * 72);
  });
  for (let i = lanes.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
  }

  return selected.map((comment, idx) => {
    const durationMs = 4600 + Math.round(Math.random() * 1900);
    const delayMs = idx === 0 ? 0 : idx * staggerMs + Math.round(Math.random() * 140);
    const swayPx = (idx % 2 === 0 ? 1 : -1) * (12 + Math.round(Math.random() * 16));
    const tiltStartDeg = (idx % 2 === 0 ? -1 : 1) * (2 + Math.round(Math.random() * 3));
    const tiltMidDeg = -tiltStartDeg;
    return {
      instanceId: `${batchKey}-${comment.id}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      comment,
      lanePercent: lanes[idx % lanes.length],
      delayMs,
      durationMs,
      swayPx,
      tiltStartDeg,
      tiltMidDeg,
    };
  });
}

function RainDroplet({
  drop,
  onFinished,
}: {
  drop: PodiumRainDrop;
  onFinished: (instanceId: string) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onFinished(drop.instanceId);
    }, drop.delayMs + drop.durationMs + 600);
    return () => window.clearTimeout(timer);
  }, [drop.delayMs, drop.durationMs, drop.instanceId, onFinished]);

  const isEmojiOnly = !drop.comment.text && drop.comment.emojis.length > 0;
  const emojiSize = isEmojiOnly ? 36 : 26;

  const style = {
    "--drop-x": `${drop.lanePercent}%`,
    "--drop-delay": `${drop.delayMs}ms`,
    "--drop-duration": `${drop.durationMs}ms`,
    "--drop-sway": `${drop.swayPx}px`,
    "--drop-tilt-start": `${drop.tiltStartDeg}deg`,
    "--drop-tilt-mid": `${drop.tiltMidDeg}deg`,
  } as CSSProperties;

  return (
    <div
      className={styles.droplet}
      style={style}
      onAnimationEnd={() => onFinished(drop.instanceId)}
    >
      <div className={`${styles.pill}${isEmojiOnly ? ` ${styles.emojiOnlyPill}` : ""}`}>
        {drop.comment.emojis.length > 0 && (
          <span className={styles.emojis}>
            {drop.comment.emojis.map((emojiId, idx) => (
              <AnimatedEmoji
                key={`${drop.instanceId}-e-${idx}`}
                emojiId={emojiId}
                size={emojiSize}
                loop
                autoplay
              />
            ))}
          </span>
        )}
        {(drop.comment.text || drop.comment.authorLabel) && (
          <span className={styles.body}>
            {drop.comment.text && <span className={styles.text}>{drop.comment.text}</span>}
            <span className={styles.author}>@{drop.comment.authorLabel}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function PodiumCommentRain({
  drops,
  onDropFinished,
}: {
  drops: PodiumRainDrop[];
  onDropFinished: (instanceId: string) => void;
}) {
  if (drops.length === 0) return null;

  return (
    <div className={styles.overlay} aria-hidden="true">
      {drops.map((drop) => (
        <RainDroplet key={drop.instanceId} drop={drop} onFinished={onDropFinished} />
      ))}
    </div>
  );
}
