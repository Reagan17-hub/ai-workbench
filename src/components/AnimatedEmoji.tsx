"use client";

import { useEffect, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web";
import { getPodiumEmoji } from "@/lib/podium-emojis";

type LottieData = Record<string, unknown>;

const emojiDataCache = new Map<string, Promise<LottieData>>();

async function decodeTgsResponse(response: Response): Promise<LottieData> {
  const buffer = await response.arrayBuffer();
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
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to fetch ${assetPath}: ${res.status}`);
      return decodeTgsResponse(res);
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

interface AnimatedEmojiProps {
  emojiId: string;
  size?: number;
  loop?: boolean;
  autoplay?: boolean;
  hoverPlay?: boolean;
  className?: string;
}

export function AnimatedEmoji({
  emojiId,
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

  const assetPath = def?.assetPath;

  useEffect(() => {
    if (!assetPath) return;

    let cancelled = false;
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const shouldPlayImmediately = !prefersReduced && autoplay && !hoverPlay;

    Promise.all([
      import("lottie-web/build/player/lottie_svg"),
      loadEmojiAnimationData(assetPath),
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
  }, [assetPath, autoplay, hoverPlay, loop]);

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

  const fallbackChar = def?.char ?? "✨";
  const label = def?.label ?? "动态表情";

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
