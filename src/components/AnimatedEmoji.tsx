"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web";
import { getPodiumEmoji, type CustomEmojiFormat } from "@/lib/podium-emojis";

type LottieData = Record<string, unknown>;

const emojiDataCache = new Map<string, Promise<LottieData>>();

async function decodeTgsBytes(buffer: ArrayBuffer): Promise<LottieData> {
  const bytes = new Uint8Array(buffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream unavailable");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const jsonText = await new Response(stream).text();
    return JSON.parse(jsonText) as LottieData;
  }
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as LottieData;
}

function loadEmojiAnimationData(assetPath: string): Promise<LottieData> {
  const cached = emojiDataCache.get(assetPath);
  if (cached) return cached;

  const promise = fetch(assetPath, { cache: "force-cache" })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Failed to fetch ${assetPath}: ${res.status}`);
      return decodeTgsBytes(await res.arrayBuffer());
    })
    .catch((error) => {
      emojiDataCache.delete(assetPath);
      throw error;
    });

  emojiDataCache.set(assetPath, promise);
  return promise;
}

function cloneLottieData(data: LottieData): LottieData {
  if (typeof structuredClone === "function") {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data)) as LottieData;
}

export interface CustomEmojiAssetInput {
  format: CustomEmojiFormat;
  assetUrl?: string;
  bytes?: ArrayBuffer;
  mimeType?: string;
  label?: string;
}

interface AnimatedEmojiProps {
  emojiId: string;
  customAsset?: CustomEmojiAssetInput;
  size?: number;
  loop?: boolean;
  autoplay?: boolean;
  hoverPlay?: boolean;
  className?: string;
}

export function AnimatedEmoji({
  emojiId,
  customAsset,
  size = 28,
  loop = true,
  autoplay = true,
  hoverPlay = false,
  className,
}: AnimatedEmojiProps) {
  const def = getPodiumEmoji(emojiId);
  const containerRef = useRef<HTMLSpanElement>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const isRasterCustom = customAsset?.format === "webp";
  const tgsAssetUrl = customAsset
    ? (customAsset.format === "tgs" ? customAsset.assetUrl : undefined)
    : def?.assetPath;
  const tgsBytes = customAsset?.format === "tgs" ? customAsset.bytes : undefined;
  const rasterBytes = isRasterCustom ? customAsset?.bytes : undefined;
  const rasterMime = customAsset?.mimeType || "image/webp";

  useEffect(() => {
    if (!rasterBytes) {
      return;
    }
    const url = URL.createObjectURL(new Blob([rasterBytes], { type: rasterMime }));
    const timer = window.setTimeout(() => setBlobUrl(url), 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, [rasterBytes, rasterMime]);

  useEffect(() => {
    if (isRasterCustom || (!tgsAssetUrl && !tgsBytes)) return;

    let cancelled = false;
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const shouldPlayImmediately = !prefersReduced && autoplay && !hoverPlay;

    const dataPromise = tgsBytes
      ? decodeTgsBytes(tgsBytes)
      : loadEmojiAnimationData(tgsAssetUrl!);

    Promise.all([
      import("lottie-web/build/player/lottie_svg"),
      dataPromise,
    ])
      .then(([lottieModule, data]) => {
        if (cancelled || !containerRef.current) return;
        const lottie = lottieModule.default;
        containerRef.current.innerHTML = "";
        const item = lottie.loadAnimation({
          container: containerRef.current,
          renderer: "svg",
          loop: prefersReduced ? false : loop,
          autoplay: shouldPlayImmediately,
          animationData: cloneLottieData(data),
          rendererSettings: {
            preserveAspectRatio: "xMidYMid meet",
          },
        });
        if (!shouldPlayImmediately) {
          item.goToAndStop(0, true);
        }
        animRef.current = item;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      animRef.current?.destroy();
      animRef.current = null;
    };
  }, [autoplay, hoverPlay, isRasterCustom, loop, tgsAssetUrl, tgsBytes]);

  function handleActivate() {
    if (!hoverPlay) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    animRef.current?.goToAndPlay(0, true);
  }

  function handleDeactivate() {
    if (!hoverPlay) return;
    animRef.current?.goToAndStop(0, true);
  }

  const label = customAsset?.label ?? def?.label ?? "动态表情";
  const fallbackChar = def?.char ?? "✨";

  if (isRasterCustom) {
    const src = customAsset?.assetUrl || (rasterBytes ? blobUrl : null);
    return (
      <span
        className={className}
        role="img"
        aria-label={label}
        title={label}
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: size,
          height: size,
          flexShrink: 0,
          lineHeight: 1,
          verticalAlign: "middle",
        }}
      >
        {src ? (
          <Image
            src={src}
            alt={label}
            width={size}
            height={size}
            unoptimized
            style={{
              width: size,
              height: size,
              objectFit: "contain",
              borderRadius: 4,
              display: "block",
            }}
          />
        ) : (
          <span aria-hidden="true" style={{ fontSize: Math.round(size * 0.72), userSelect: "none" }}>
            {fallbackChar}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      className={className}
      role="img"
      aria-label={label}
      title={label}
      onMouseEnter={handleActivate}
      onMouseLeave={handleDeactivate}
      onFocus={handleActivate}
      onBlur={handleDeactivate}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
        lineHeight: 1,
        verticalAlign: "middle",
      }}
    >
      {(!ready || failed) && (
        <span
          aria-hidden="true"
          style={{
            fontSize: Math.round(size * 0.78),
            lineHeight: 1,
            userSelect: "none",
          }}
        >
          {fallbackChar}
        </span>
      )}
      {!failed && (
        <span
          ref={containerRef}
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: ready ? 1 : 0,
            transition: "opacity 0.16s ease",
            pointerEvents: "none",
          }}
        />
      )}
    </span>
  );
}
