import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type { DailyMetrics, StatisticsReport } from "@perfectly/contracts";
import { managedCommunities, readStatistics } from "@/services/management";
import { AdminRead, useAdminRead } from "./AdminUi";
import "./statistics.css";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";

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
    <label className="management-field">统计范围
      <DropdownSelect
        label="统计范围"
        value={id ?? ""}
        options={[
          { value: "", label: "全平台" },
          ...(items.map((item) => ({ value: item.id, label: item.name }))),
        ]}
        onChange={(nextValue) => setId(String(nextValue) ? Number(nextValue) : undefined)}
      />
    </label>
    <StatisticsPanel communityId={id} />
  </>}</AdminRead>;
}

export function StatisticsPanel({ communityId }: { communityId?: number }) {
  const [range, setRange] = useState(() => {
    const beijingDate = Date.now() + 8 * 3600000;
    const day = (offset: number) => new Date(beijingDate - offset * 86400000).toISOString().slice(0, 10);
    return __MOCK_MODE__ ? { dateFrom: "2026-12-01", dateTo: "2026-12-05" } : { dateFrom: day(6), dateTo: day(0) };
  });
  const [draft, setDraft] = useState(range);
  const [error, setError] = useState("");
  const report = useAdminRead((signal) => readStatistics({ ...range, communityId }, signal), [range, communityId]);
  return <div className="statistics">
    <form className="statistics-filters" onSubmit={(event) => {
      event.preventDefault();
      if (draft.dateFrom > draft.dateTo || Date.parse(draft.dateTo) - Date.parse(draft.dateFrom) > 365 * 86400000) {
        setError("请选择起日不晚于止日、最多 366 天的日期范围");
        return;
      }
      setError("");
      setRange({ ...draft });
    }}>
      <PollDeadlinePicker label="起始日期" title="选择起始日期" hint="北京时间 · 必填" mode="date" allowClear={false}
        value={draft.dateFrom} onChange={(dateFrom) => setDraft({ ...draft, dateFrom })} disabled={false} />
      <PollDeadlinePicker label="截止日期" title="选择截止日期" hint="北京时间 · 必填" mode="date" allowClear={false}
        value={draft.dateTo} onChange={(dateTo) => setDraft({ ...draft, dateTo })} disabled={false} />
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
  const visibleMeasures = data.source === "SERVICE" ? measures.filter(({ key }) => key !== "totalUsers") : measures;
  const measure = visibleMeasures.find(({ key }) => key === metric)!;
  const maximum = Math.max(1, ...data.days.map(({ metrics }) => metrics?.[metric] ?? 0));
  const reported = data.days.filter(({ metrics }) => metrics !== null).length;
  const dimension = data.scope.communityId === null ? "社区" : "分区";

  return <section className="statistics-report" aria-label="统计结果">
    <header><h3>{data.scope.name}使用统计</h3>
      <p>{data.dateFrom} 至 {data.dateTo} · 按日 · 北京时间（{data.timezone}）</p>
      <p>{data.source === "MOCK" ? "模拟数据 · " : ""}统计时间 {timestamp.format(new Date(data.calculatedAt))}</p>
    </header>
    {data.source === "SERVICE" && data.totals ? <dl className="statistics-summary">
      <div><dt>当前{data.scope.communityId === null ? "平台账号" : "获准成员"}</dt><dd>{format.format(data.totals.users)} 人</dd></div>
      <div><dt>区间新增</dt><dd>{format.format(data.totals.newUsers)} 人</dd></div>
      <div><dt>区间活跃</dt><dd>{format.format(data.totals.activeUsers)} 人</dd></div>
      <div><dt>区间发帖</dt><dd>{format.format(data.totals.posts)} 篇</dd></div>
      <div><dt>区间评论</dt><dd>{format.format(data.totals.comments)} 条</dd></div>
    </dl> : null}
    {data.source === "SERVICE" ? <p>总量是查询时的实际值。新增、活跃、发帖和评论按所选区间计算；活跃包含登录、发帖和评论。</p> : <p>{data.scope.communityId === null ? "用户总量取日末注册账号数，新增取当日注册人数。" :
      "用户总量取日末获准成员数，新增取当日首次获准人数。"}活跃按当天发布帖子或评论的用户去重。发帖量按当天发布的帖子计数。</p>}
    {!reported ? <p role="status">所选范围暂无统计快照</p> : <>
      <label className="management-field">概览日期
        <DropdownSelect
          label="概览日期"
          value={day}
          options={data.days.map(({ date }) => ({ value: date, label: date }))}
          onChange={setDay}
        />
      </label>
      <dl className="statistics-summary">{visibleMeasures.map(({ key, label, unit }) => <div key={key}>
        <dt>{label}</dt><dd>{selected?.metrics?.[key] != null ? `${format.format(selected.metrics[key])} ${unit}` : "缺失"}</dd>
      </div>)}</dl>
      <label className="management-field">趋势指标
        <DropdownSelect
          label="趋势指标"
          value={metric}
          options={visibleMeasures.map(({ key, label }) => ({ value: key, label }))}
          onChange={(nextValue) => setMetric(nextValue as keyof DailyMetrics)}
        />
      </label>
      <figure className="statistics-chart" aria-label={`${measure.label}每日趋势`}>
        <figcaption>{measure.label}每日趋势（{measure.unit}）</figcaption>
        {data.days.map(({ date, metrics }) => {
          const value = metrics?.[metric];
          return <div className="statistics-point" key={date}>
            <time dateTime={date}>{date.slice(5)}</time>
            <span className="statistics-track" aria-hidden="true">
              {value != null ? <span style={{ width: `${value * 100 / maximum}%` }} /> : null}
            </span>
            <span>{value != null ? format.format(value) : "缺失"}</span>
          </div>;
        })}
      </figure>
      <div className="statistics-table" tabIndex={0} role="region" aria-label="每日明细，可横向滚动">
        <table><caption>每日明细</caption><thead><tr><th scope="col">日期</th>
          {visibleMeasures.map(({ key, label, unit }) => <th scope="col" key={key}>{label}（{unit}）</th>)}
        </tr></thead><tbody>{data.days.map(({ date, metrics }) => <tr key={date}>
          <th scope="row">{date}</th>{visibleMeasures.map(({ key }) => <td key={key}>{metrics?.[key] != null ? format.format(metrics[key]) : "缺失"}</td>)}
        </tr>)}</tbody></table>
      </div>
      {data.source === "MOCK" ? <p>区间内有 {reported} 天快照，共 {data.days.length} 天。下表仅汇总有快照日期的公开帖子与评论，评论包含回复。</p> : <p>区间内按日聚合，共 {data.days.length} 天。下表仅统计公开帖子和可见评论，评论包含回复。</p>}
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
