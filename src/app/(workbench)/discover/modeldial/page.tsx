import Link from "next/link";
import { ArrowUpRight, Gauge } from "lucide-react";
import { WorkspaceHeader } from "@/components/WorkspaceHeader";
import { modelDialBoards, isDialView } from "@/lib/modeldial";
import { ModelDial } from "./ModelDial";
import s from "./modeldial.module.css";

const tools = [
  ["模型检测", "https://modeldial.com/model-detector"],
  ["Claude 环境检测", "https://modeldial.com/network-detector"],
  ["挑战赛回放", "https://arena.modeldial.com/"],
  ["模型目录", "https://modeldial.com/models"],
  ["评测方法", "https://modeldial.com/method"],
];

export default async function ModelDialPage({ searchParams }: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
  const active = isDialView(view) ? view : "coding";
  const monitor = process.env.AIW_MODELDIAL_STATUS !== "false";
  return <div className={s.stack}>
    <WorkspaceHeader area="discover">
      <a className="button small" href="https://modeldial.com/subscriptions" target="_blank" rel="noopener noreferrer">额度实测 <ArrowUpRight size={14}/></a>
    </WorkspaceHeader>
    <section className={s.intro} aria-label="模型实测">
      <h2><Gauge size={21} />模型实测</h2>
      <nav className={s.tabs} aria-label="实测榜单与监测">
        {Object.entries(modelDialBoards).map(([key, board]) =>
          key === "status" && !monitor
            ? <a key={key} href="https://modeldial.com/status" target="_blank" rel="noopener noreferrer">降智监测 ↗</a>
            : <Link key={key} href={key === "coding" ? "/discover/modeldial" : `/discover/modeldial?view=${key}`}
                aria-current={active === key ? "page" : undefined} scroll={false}>{board.label}</Link>)}
      </nav>
    </section>
    {active === "status" && !monitor
      ? <a className="text-link" href="https://modeldial.com/status" target="_blank" rel="noopener noreferrer">到 ModelDial 查看降智监测 ↗</a>
      : <ModelDial key={active} view={active} />}
    <nav className={s.tools} aria-label="ModelDial 站外工具">
      <strong>ModelDial 工具</strong>
      {tools.map(([name, url]) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{name}<ArrowUpRight size={13}/></a>)}
    </nav>
  </div>;
}
