import { useState } from "react";
import type { DailyMetrics, StatisticsReport } from "@perfectly/contracts";
import { managedCommunities, readStatistics } from "@/services/management";
import { AdminRead, useAdminRead } from "./AdminUi";
import "./statistics.css";

const measures = [
  { key: "totalUsers", label: "用户总量", unit: "人" },
  { key: "newUsers", label: "新增用户", unit: "人" },
  { key: "activeUsers", label: "活跃用户", unit: "人" },
  { key: "posts", label: "发帖量", unit: "篇" },
] as const;
const format = new Intl.NumberFormat("zh-CN");
const timestamp = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" });

export function PlatformStatistics() {
  const [id, setId] = useState<number>();
  const choices = useAdminRead(managedCommunities, []);
  return <AdminRead result={choices}>{(items) => <>
    <label className="management-field">统计范围<select className="text-input" value={id ?? ""}
      onChange={(event) => setId(event.target.value ? Number(event.target.value) : undefined)}>
      <option value="">全平台</option>
      {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <StatisticsPanel communityId={id} />
  </>}</AdminRead>;
}

export function StatisticsPanel({ communityId }: { communityId?: number }) {
  const [range, setRange] = useState({ dateFrom: "2026-12-01", dateTo: "2026-12-05" });
  const [draft, setDraft] = useState(range);
  const [error, setError] = useState("");
  const report = useAdminRead((signal) => readStatistics({ ...range, communityId }, signal), [range, communityId]);
  return <div className="statistics">
    <form className="statistics-filters" onSubmit={(event) => {
      event.preventDefault();
      if (draft.dateFrom > draft.dateTo || Date.parse(draft.dateTo) - Date.parse(draft.dateFrom) > 30 * 86400000) {
        setError("请选择起日不晚于止日、最多 31 天的日期范围");
        return;
      }
      setError("");
      setRange({ ...draft });
    }}>
      <label className="management-field">起始日期<input className="text-input" type="date" required value={draft.dateFrom}
        onChange={(event) => setDraft({ ...draft, dateFrom: event.target.value })} /></label>
      <label className="management-field">截止日期<input className="text-input" type="date" required value={draft.dateTo}
        onChange={(event) => setDraft({ ...draft, dateTo: event.target.value })} /></label>
      <button type="submit" className="primary-button">查询统计</button>
    </form>
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    <AdminRead result={report}>{(data) => <Report key={`${data.scope.communityId}:${data.dateFrom}:${data.dateTo}`} data={data} />}</AdminRead>
  </div>;
}

function Report({ data }: { data: StatisticsReport }) {
  const [metric, setMetric] = useState<keyof DailyMetrics>("posts");
  const [day, setDay] = useState(data.days.at(-1)?.date);
  const selected = data.days.find(({ date }) => date === day);
  const measure = measures.find(({ key }) => key === metric)!;
  const maximum = Math.max(1, ...data.days.map(({ metrics }) => metrics?.[metric] ?? 0));
  const reported = data.days.filter(({ metrics }) => metrics !== null).length;
  const dimension = data.scope.communityId === null ? "社区" : "分区";

  return <section className="statistics-report" aria-label="统计结果">
    <header><h3>{data.scope.name}使用统计</h3>
      <p>{data.dateFrom} 至 {data.dateTo} · 按日 · 北京时间（{data.timezone}）</p>
      <p>{data.source === "MOCK" ? "模拟数据 · " : ""}统计时间 {timestamp.format(new Date(data.calculatedAt))}</p>
    </header>
    <p>{data.scope.communityId === null ? "用户总量取日末注册账号数，新增取当日注册人数。" :
      "用户总量取日末获准成员数，新增取当日首次获准人数。"}活跃按当天发布帖子或评论的用户去重。发帖量按当天发布的帖子计数。</p>
    {!reported ? <p role="status">所选范围暂无统计快照</p> : <>
      <label className="management-field">概览日期<select className="text-input" value={day}
        onChange={(event) => setDay(event.target.value)}>
        {data.days.map(({ date }) => <option key={date}>{date}</option>)}
      </select></label>
      <dl className="statistics-summary">{measures.map(({ key, label, unit }) => <div key={key}>
        <dt>{label}</dt><dd>{selected?.metrics ? `${format.format(selected.metrics[key])} ${unit}` : "缺失"}</dd>
      </div>)}</dl>
      <label className="management-field">趋势指标<select className="text-input" value={metric}
        onChange={(event) => setMetric(event.target.value as keyof DailyMetrics)}>
        {measures.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <figure className="statistics-chart" aria-label={`${measure.label}每日趋势`}>
        <figcaption>{measure.label}每日趋势（{measure.unit}）</figcaption>
        {data.days.map(({ date, metrics }) => <div className="statistics-point" key={date}>
          <time dateTime={date}>{date.slice(5)}</time>
          <span className="statistics-track" aria-hidden="true">
            {metrics ? <span style={{ width: `${metrics[metric] * 100 / maximum}%` }} /> : null}
          </span>
          <span>{metrics ? format.format(metrics[metric]) : "缺失"}</span>
        </div>)}
      </figure>
      <div className="statistics-table" tabIndex={0} role="region" aria-label="每日明细，可横向滚动">
        <table><caption>每日明细</caption><thead><tr><th scope="col">日期</th>
          {measures.map(({ key, label, unit }) => <th scope="col" key={key}>{label}（{unit}）</th>)}
        </tr></thead><tbody>{data.days.map(({ date, metrics }) => <tr key={date}>
          <th scope="row">{date}</th>{measures.map(({ key }) => <td key={key}>{metrics ? format.format(metrics[key]) : "缺失"}</td>)}
        </tr>)}</tbody></table>
      </div>
      <p>区间内有 {reported} 天快照，共 {data.days.length} 天。下表仅汇总有快照日期的公开帖子与评论，评论包含回复。</p>
      <div className="statistics-table"><table>
        <caption>{dimension}内容与互动</caption>
        <thead><tr><th scope="col">{dimension}</th><th scope="col">发帖（篇）</th><th scope="col">评论（条）</th></tr></thead>
        <tbody>{data.breakdown.map((row) => <tr key={row.id}>
          <th scope="row">{row.name}</th><td>{format.format(row.posts)}</td><td>{format.format(row.comments)}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
