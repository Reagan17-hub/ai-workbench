import { NextResponse } from "next/server";
import { sessionUser } from "@/db/identity";
import { deletePodiumComment } from "@/db/podium-comments";
import { isSiteAdmin } from "@/db/site-ai";
import { requestToken, withWorkspace } from "@/lib/auth";
import { assertSameOrigin, formatClientError, SameOriginError } from "@/lib/validation";

export const DELETE = withWorkspace(async (
  request,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    assertSameOrigin(request);
    const user = sessionUser(requestToken(request));
    if (!user) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const { id: rawId } = await context.params;
    const commentId = Number(rawId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return NextResponse.json({ error: "评论编号无效" }, { status: 400 });
    }

    const outcome = deletePodiumComment(commentId, {
      userId: user.id,
      isAdmin: isSiteAdmin(user.id),
    });

    if (outcome === "not_found") {
      return NextResponse.json({ error: "找不到该评论" }, { status: 404 });
    }
    if (outcome === "forbidden") {
      return NextResponse.json({ error: "仅作者或站长可删除该评论" }, { status: 403 });
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    if (error instanceof SameOriginError) {
      return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
    }
    return NextResponse.json({ error: formatClientError(error, "删除评论失败") }, { status: 400 });
  }
});
