"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Plus, Search, X } from "lucide-react";
import {
  dialColumns, dialValue, modelDialBoards, sortedRows, type DialColumn, type DialRow, type DialSnapshot,
} from "@/lib/modeldial";
import s from "./modeldial.module.css";

const colors = ["var(--chart-blue)", "var(--chart-teal)", "var(--chart-orange)", "var(--chart-purple)"];
const label = (row: DialRow) => [row.name, row.effort].filter(Boolean).join(" · ");
const vendorLabel = (row: DialRow) => row.vendor || "未知厂商";

function Radar({ axes, rows }: { axes: readonly string[]; rows: DialRow[] }) {
  function point(index: number, radius: number) {
    const angle = index * Math.PI * 2 / axes.length;
    return [200 + Math.sin(angle) * radius, 119 - Math.cos(angle) * radius];
  }
  const polygon = (values: number[]) => values.map((value, i) => point(i, value).join(",")).join(" ");
  return <svg className={s.radar} viewBox="0 0 400 238" role="img" aria-label="各维度对比，外圈为 100 分">
    {[20, 40, 60, 80, 100].map(radius =>
      <polygon key={radius} points={polygon(axes.map(() => radius * .9))} stroke="var(--line-strong)" fill="none"/>)}
    {axes.map((axis, i) => {
      const [x, y] = point(i, 105);
      const [x2, y2] = point(i, 90);
      return <g key={axis}>
        <line x1="200" y1="119" x2={x2} y2={y2} stroke="var(--line)" />
        <text x={x} y={y + 5} textAnchor={x < 190 ? "end" : x > 210 ? "start" : "middle"}>{axis}</text>
      </g>;
    })}
    {rows.map((row, j) => <g key={row.key}>
      <title>{label(row)}，{axes.map((axis, i) => `${axis} ${row.values[i + 1]?.toFixed(1)}`).join("，")}</title>
      <polygon points={polygon(axes.map((_, i) => (row.values[i + 1] ?? 0) * .9))}
        fill={colors[j]} fillOpacity=".09" stroke={colors[j]} strokeWidth="2" strokeLinejoin="round"/>
      {axes.map((axis, i) => {
        const [x, y] = point(i, (row.values[i + 1] ?? 0) * .9);
        return <circle key={axis} cx={x} cy={y} r="2.7" fill={colors[j]}/>;
      })}
    </g>)}
  </svg>;
}

function Costs({ rows }: { rows: DialRow[] }) {
  const [amount, setAmount] = useState("100");
  const total = Number(amount);
  const valid = amount !== "" && total > 0 && total <= 1_000_000;
  return <div className={s.costs}>
    <label>基准输出量（万 Token）<input type="number" min="0.01" max="1000000" step="any"
      value={amount} onChange={e => setAmount(e.target.value)}/></label>
    {valid ? rows.map((row, i) => <div key={row.key} className={s.line}>
      <span><i style={{ background: colors[i] }}/>{row.name}</span>
      <strong>{row.values[2] == null ? "—" : dialValue(row.values[2] * total / 100, { label: "输出成本", unit: "USD" })}</strong>
    </div>) : <small>请输入 0 到 1,000,000 之间的正数。</small>}
    <small>按等效输出价估算同等任务成本，含思考 Token，不含输入和缓存费用。</small>
  </div>;
}

function Comparison({ rows, axes, columns, custom, onRemove, onClear }: {
  rows: DialRow[]; axes: readonly string[]; columns: DialColumn[]; custom: boolean;
  onRemove: (key: string) => void; onClear: () => void;
}) {
  const efficiency = axes.length === 0;
  return <section className={s.summary} aria-label="实测对比" id="dial-compare">
    <div className={s.compareBody}>
      <div className={s.line}>
        <h3>{custom ? `已选对比 · ${rows.length}/4` : "榜单前三"}</h3>
        {custom ? <button className={s.clear} onClick={onClear}>清空对比</button>
          : <small>{efficiency ? "消耗倍率越低越省" : "综合分 / 100"}</small>}
      </div>
      {rows.map((row, i) => <div className={s.legend} key={row.key}>
        <i style={{ background: colors[i] }}/>
        <div>
          <div className={s.line}>
            <strong>{row.name} {row.effort && <small>{row.effort}</small>}</strong>
            <b>{dialValue(row.values[0], columns[0])}</b>
          </div>
          {!efficiency && <div className={s.track}>
            <div style={{ width: `${row.values[0]}%`, background: colors[i] }}/>
          </div>}
        </div>
        {custom && <button aria-label={`移除 ${label(row)}`} onClick={() => onRemove(row.key)}><X size={15}/></button>}
      </div>)}
      <small>{custom ? "下方可继续选择，最多同时对比 4 项。" : "点选表格中的加号，自选模型或工具对比。"}</small>
    </div>
    {efficiency ? <Costs rows={rows}/> : <Radar rows={rows} axes={axes}/>}
    {custom && <div className={s.matrix} tabIndex={0} role="region" aria-label="已选分项成绩">
      <table>
        <thead><tr><th>分项</th>{rows.map((row, i) => <th key={row.key}>
          <i style={{ background: colors[i] }}/>{label(row)}
        </th>)}</tr></thead>
        <tbody>{columns.map((column, i) => {
          const values = rows.map(row => row.values[i]).filter(v => v != null);
          const best = column.lower ? Math.min(...values) : Math.max(...values);
          return <tr key={column.label}>
            <th scope="row">{column.label}</th>
            {rows.map(row => <td key={row.key} className={row.values[i] === best && values.length > 1 ? s.best : undefined}>
              {dialValue(row.values[i], column)}
            </td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}

export function Benchmark({ data }: { data: DialSnapshot }) {
  const { rows, view } = data;
  const [search, setSearch] = useState("");
  const [vendor, setVendor] = useState("");
  const [allEfforts, setAllEfforts] = useState(false);
  const [sort, setSort] = useState({ column: -1, ascending: true });
  const [keys, setKeys] = useState<string[]>([]);
  const [onlySelected, setOnlySelected] = useState(false);
  const selected = keys.flatMap(key => rows.filter(r => r.key === key));
  const ranked = rows.filter(r => r.rank != null);
  const vendors = view === "harness" ? [] : [...new Set(rows.map(vendorLabel))].sort();
  const columns = dialColumns(view);
  const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, "");
  const query = normalize(search);
  const custom = selected.length > 0;
  const selectOnly = custom && onlySelected;
  const filtered = selectOnly ? rows.filter(row => keys.includes(row.key)) : (allEfforts ? rows : ranked).filter(row =>
    (!vendor || vendor === vendorLabel(row)) && normalize([row.name, row.model, row.vendor, row.effort].join(" ")).includes(query));
  const ordered = sortedRows(filtered, sort.column, sort.ascending);
  function toggle(key: string) {
    const current = selected.map(row => row.key);
    const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
    if (next.length <= 4) setKeys(next);
    if (!next.length) setOnlySelected(false);
  }
  function reset() {
    setSearch(""); setVendor(""); setAllEfforts(false); setOnlySelected(false);
    setSort({ column: -1, ascending: true });
  }
  return <>
    <Comparison rows={custom ? selected : ranked.slice(0, 3)} axes={modelDialBoards[view].axes}
      columns={columns} custom={custom} onRemove={toggle} onClear={() => { setKeys([]); setOnlySelected(false); }}/>
    <div className={s.board}>
      <div className={s.controls}>
        <h3>{modelDialBoards[view].label}榜 <small>· {ordered.length} 项</small></h3>
        <label className="library-search"><Search size={16}/>
          <input type="search" placeholder={view === "harness" ? "搜索工具" : "搜索模型、厂商或档位"} aria-label="搜索实测"
            disabled={selectOnly} value={search} onChange={e => setSearch(e.target.value)}/>
        </label>
        {vendors.length > 0 && <select aria-label="厂商" disabled={selectOnly} value={vendor} onChange={e => setVendor(e.target.value)}>
          <option value="">全部厂商</option>
          {vendors.map(v => <option key={v} value={v}>{v}</option>)}
        </select>}
        {rows.length > ranked.length && <label className="check-label">
          <input type="checkbox" disabled={selectOnly} checked={allEfforts} onChange={e => setAllEfforts(e.target.checked)}/>
          全部档位（{rows.length}）
        </label>}
        {custom && <label className="check-label"><input type="checkbox" checked={selectOnly}
          onChange={e => setOnlySelected(e.target.checked)}/>只看已选</label>}
        {(search || vendor || allEfforts || sort.column >= 0 || selectOnly) && <button className={s.clear} onClick={reset}>重置</button>}
      </div>
      <p className={s.explain}>
        {view === "efficiency" ? (data.references
          ? "按默认思考档位测试，金额为每百万输出 Token 的美元价格。等效价使用原始实测倍率计算。"
          : `仅列源站首屏的 ${ranked.length} 款模型，完整结果见来源页。金额为每百万输出 Token 的美元价格。`)
          : view === "harness" ? "同一基础模型下的编程工具实测。稳定完成率以百分比计，其余维度为分数。"
          : "点击表头排序，名次沿用原榜。"}
        {view === "coding" && " 其他思考档位不单独排名。"}
        {(view === "coding" || view === "intelligence") && " 费用为本批评测的 API 估算，缺失项显示为 —。"}
      </p>
      <div className={s.scroller} tabIndex={0} role="region" aria-label="可横向滚动的实测成绩">
        <table>
          <thead><tr>
            <th scope="col"><button onClick={() => setSort({ column: -1, ascending: true })}>原榜名次 · {view === "harness" ? "工具" : "模型"}</button></th>
            {columns.map((column, i) => <th scope="col" key={column.label}
              aria-sort={sort.column !== i ? "none" : sort.ascending ? "ascending" : "descending"}>
              <button onClick={() => setSort({ column: i, ascending: sort.column === i ? !sort.ascending : Boolean(column.lower) })}>
                {column.label}{sort.column !== i ? <ArrowUpDown size={12}/> : sort.ascending ? <ArrowUp size={13}/> : <ArrowDown size={13}/>}
              </button>
            </th>)}
          </tr></thead>
          <tbody>{ordered.map(row => {
            const checked = keys.includes(row.key);
            return <tr key={row.key} data-selected={checked}>
              <th scope="row">
                <div className={s.model}>
                  <button aria-label={`${checked ? "取消对比" : "加入对比"} ${label(row)}`}
                    disabled={!checked && selected.length >= 4} onClick={() => toggle(row.key)} aria-pressed={checked}>
                    {checked ? <Check size={16}/> : <Plus size={16}/>}
                  </button>
                  <span className={s.rank}>{row.rank ?? "—"}</span>
                  <div>{row.name}{row.effort && <small>{row.effort}</small>}</div>
                </div>
              </th>
              {columns.map((column, i) => <td key={column.label} className={i === 0 || i === sort.column ? s.emphasis : undefined}>
                {dialValue(row.values[i], column)}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
        {!ordered.length && <p className="empty">没有匹配的结果。<button onClick={reset} className={s.clear}>清除筛选</button></p>}
      </div>
      {custom && <div className={s.selection}>
        <span aria-live="polite">已选 {selected.length} / 4</span>
        <a className="text-link" href="#dial-compare">查看对比 ↑</a>
        <button className={s.clear} onClick={() => { setKeys([]); setOnlySelected(false); }}>清空</button>
      </div>}
    </div>
    {data.references && data.references.length > 0 && <details className={s.references}>
      <summary>未入榜参考 · {data.references.length} 款</summary>
      <p className={s.note}>以下模型未通过全部测试或思考过程被截断，不参与排名和成本对比。截断结果只表示下限。</p>
      <div className={s.matrix} tabIndex={0} role="region" aria-label="未入榜参考数据">
        <table>
          <thead><tr><th>模型</th><th>原因</th><th>消耗倍率</th><th>等效价 / 1M</th></tr></thead>
          <tbody>{data.references.map(row => <tr key={row.id}>
            <th scope="row">{row.id}</th>
            <td>{row.truncated ? "思考截断" : "未全部通过"}</td>
            <td>{row.truncated && "≥ "}{dialValue(row.mult, columns[0])}</td>
            <td>{row.truncated && "≥ "}{dialValue(row.effOutPerM, columns[2])}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </>;
}
