import { NextResponse } from "next/server";
import { sessionUser } from "@/db/identity";
import {
  createServerCustomEmoji,
  CustomEmojiQuotaError,
  listServerCustomEmojis,
} from "@/db/podium-custom-emojis";
import { isSiteAdmin } from "@/db/site-ai";
import { requestToken, withWorkspace } from "@/lib/auth";
import { CustomEmojiValidationError, processCustomEmojiBuffer } from "@/lib/podium-custom-emoji-server";
import { MAX_CUSTOM_EMOJI_BYTES, sanitizeCustomEmojiLabel } from "@/lib/podium-emojis";
import { assertSameOrigin, formatClientError, SameOriginError } from "@/lib/validation";

export const GET = withWorkspace((request) => {
  const user = sessionUser(requestToken(request));
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  return NextResponse.json(
    listServerCustomEmojis({
      userId: user.id,
      isAdmin: isSiteAdmin(user.id),
    }),
  );
});

export const POST = withWorkspace(async (request) => {
  try {
    assertSameOrigin(request);
    const user = sessionUser(requestToken(request));
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请先选择或拖入表情文件" }, { status: 400 });
    }
    if (file.size <= 0) {
      return NextResponse.json({ error: "表情文件不能为空" }, { status: 400 });
    }
    if (file.size > MAX_CUSTOM_EMOJI_BYTES) {
      return NextResponse.json({ error: "文件过大，单张表情不能超过 2 MB" }, { status: 413 });
    }

    const rawLabel = typeof formData.get("label") === "string" ? String(formData.get("label")) : "";
    const fallbackName = file.name.replace(/\.[^.]+$/, "");
    const label = sanitizeCustomEmojiLabel(rawLabel || fallbackName);

    const bytes = Buffer.from(await file.arrayBuffer());
    const processed = await processCustomEmojiBuffer(bytes);
    const ownerLabel = user.teamAlias || `成员 ${String(user.id).padStart(2, "0")}`;

    const result = createServerCustomEmoji({
      ownerUserId: user.id,
      ownerLabel,
      ownerIsAdmin: isSiteAdmin(user.id),
      label,
      format: processed.format,
      mimeType: processed.mimeType,
      buffer: processed.buffer,
      contentHash: processed.contentHash,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SameOriginError) {
      return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
    }
    if (error instanceof CustomEmojiQuotaError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof CustomEmojiValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: formatClientError(error, "上传表情失败，请稍后重试") }, { status: 400 });
  }
});
