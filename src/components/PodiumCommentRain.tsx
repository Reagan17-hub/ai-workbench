"use client";

import { useEffect, type CSSProperties } from "react";
import { AnimatedEmoji, type CustomEmojiAssetInput } from "@/components/AnimatedEmoji";
import type { PodiumCommentRecord } from "@/lib/podium-comments";
import styles from "./PodiumCommentRain.module.css";

export interface PodiumRainDrop {
  instanceId: string;
  comment: PodiumCommentRecord;
  localAssets?: CustomEmojiAssetInput[];
  lanePercent: number;
  delayMs: number;
  durationMs: number;
  swayPx: number;
  tiltStartDeg: number;
  tiltMidDeg: number;
}

export function buildRainDrops(
  comments: readonly PodiumCommentRecord[],
  options?: { maxDrops?: number; staggerMs?: number; batchKey?: string; localAssets?: CustomEmojiAssetInput[] },
): PodiumRainDrop[] {
  const maxDrops = options?.maxDrops ?? 12;
  const staggerMs = options?.staggerMs ?? 420;
  const batchKey = options?.batchKey ?? String(Date.now());
  const selected = comments.slice(0, maxDrops);
  if (selected.length === 0) return [];

  // Spread drops across alternating left/right/center lanes to minimize mid-air collisions.
  const laneAnchors = [18, 78, 36, 62, 26, 84, 50];
  const jitterOffset = Math.floor(Math.random() * laneAnchors.length);

  return selected.map((comment, idx) => {
    const baseLane = laneAnchors[(idx + jitterOffset) % laneAnchors.length];
    const lanePercent = Math.max(14, Math.min(86, baseLane + Math.round((Math.random() - 0.5) * 6)));
    const durationMs = 4900 + Math.round(Math.random() * 650);
    const delayMs = idx === 0 ? 0 : idx * staggerMs + Math.round(Math.random() * 90);
    const swayPx = (idx % 2 === 0 ? 1 : -1) * (10 + Math.round(Math.random() * 12));
    const tiltStartDeg = (idx % 2 === 0 ? -1 : 1) * (2 + Math.round(Math.random() * 2));
    const tiltMidDeg = -tiltStartDeg;
    return {
      instanceId: `${batchKey}-${comment.id}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      comment,
      ...(options?.localAssets ? { localAssets: options.localAssets } : {}),
      lanePercent,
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

  const emojiCount = drop.localAssets?.length ?? drop.comment.resolvedEmojis?.length ?? drop.comment.emojis.length;
  const isEmojiOnly = !drop.comment.text && emojiCount > 0;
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
        {drop.localAssets && drop.localAssets.length > 0 ? (
          <span className={styles.emojis}>
            {drop.localAssets.map((asset, idx) => (
              <AnimatedEmoji
                key={`${drop.instanceId}-local-${idx}`}
                emojiId={`local-${idx}`}
                customAsset={asset}
                size={emojiSize}
                loop
                autoplay
              />
            ))}
          </span>
        ) : drop.comment.resolvedEmojis && drop.comment.resolvedEmojis.length > 0 ? (
          <span className={styles.emojis}>
            {drop.comment.resolvedEmojis.map((item, idx) => (
              <AnimatedEmoji
                key={`${drop.instanceId}-r-${idx}`}
                emojiId={item.id}
                customAsset={item.kind === "custom" ? {
                  format: item.format,
                  assetUrl: item.assetUrl,
                  label: item.label,
                } : undefined}
                size={emojiSize}
                loop
                autoplay
              />
            ))}
          </span>
        ) : drop.comment.emojis.length > 0 ? (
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
        ) : null}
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
