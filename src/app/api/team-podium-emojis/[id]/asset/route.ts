import { NextResponse } from "next/server";
import { getServerCustomEmojiAsset } from "@/db/podium-custom-emojis";
import { withWorkspace } from "@/lib/auth";

type Context = { params: Promise<{ id: string }> };

const readAsset = withWorkspace(async (request, { params }: Context) => {
  const { id: rawId } = await params;
  const emojiId = Number(rawId);
  if (!Number.isInteger(emojiId) || emojiId <= 0) {
    return NextResponse.json({ error: "表情编号无效" }, { status: 400 });
  }

  const asset = getServerCustomEmojiAsset(emojiId);
  const version = new URL(request.url).searchParams.get("v") ?? "";
  if (!asset || (version && version !== asset.contentHash)) {
    return new Response(null, { status: 404 });
  }

  const etag = `"${asset.contentHash}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { etag } });
  }

  return new Response(new Uint8Array(asset.buffer), {
    headers: {
      etag,
      "Content-Type": asset.mimeType,
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export async function GET(request: Request, context: Context) {
  const response = await readAsset(request, context);
  if (response.headers.has("etag")) {
    response.headers.set("Cache-Control", "private, max-age=31536000, immutable");
    response.headers.set("Vary", "Cookie");
  }
  return response;
}
