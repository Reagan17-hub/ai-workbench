import { withWorkspace } from "@/lib/auth";
import { isDialView } from "@/lib/modeldial";
import { readModelDial } from "@/lib/modeldial-source";

export const GET = withWorkspace(async request => {
  const view = new URL(request.url).searchParams.get("view") ?? "coding";
  if (!isDialView(view)) return Response.json({ error: "未知实测栏目" }, { status: 400 });
  if (view === "status" && process.env.AIW_MODELDIAL_STATUS === "false") {
    return Response.json({ error: "当前站点未开启监测数据展示，请访问来源页。" }, { status: 403 });
  }
  try {
    return Response.json(await readModelDial(view));
  } catch {
    return Response.json({ error: "ModelDial 数据暂不可用，请稍后再试或查看来源页。" }, { status: 503 });
  }
});
