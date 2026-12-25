import { useEffect, useRef, useState } from "react";
import { SquarePen, Star } from "lucide-react";
import type { CommentWriteResult, ScorePreview, ScoreState, ScoreValue } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { CommentEditor, type AttachedCommentContext } from "@/pages/post-detail/CommentEditor";
import "./ScoreCards.css";

const starScores = [2, 4, 6, 8, 10];

export function ScorePreviewRows({ preview }: { preview: ScorePreview }) {
  return <div className="score-preview" aria-label="打分预览">
    <ul className="score-preview__items">
      {preview.targets.slice(0, 6).map(({ id, label, average }) => <li key={id}>
        <span className="score-preview__label">{label}</span>
        <StarMeter value={average} />
        <strong data-empty={average === null}>{average?.toFixed(1) ?? "暂无"}</strong>
      </li>)}
    </ul>
    <p className="score-preview__foot">
      <span>{preview.participants} 人参与打分</span>
      {preview.targets.length > 6 && <span className="score-preview__more">另有 {preview.targets.length - 6} 项</span>}
    </p>
  </div>;
}

/** Read-only five-star meter on the 2–10 scale; partial stars fill by width. */
function StarMeter({ value }: { value: number | null }) {
  const ratio = value === null ? 0 : Math.max(0, Math.min(1, value / 10));
  return <span className="score-meter" aria-hidden="true">
    <span className="score-meter__base">{starScores.map((score) => <Star key={score} size={13} />)}</span>
    <span className="score-meter__fill" style={{ width: `${ratio * 100}%` }}>
      {starScores.map((score) => <Star key={score} size={13} />)}
    </span>
  </span>;
}

interface ScoreCardsProps {
  postId: number;
  preview: ScorePreview;
  myScores: ScoreValue[];
  commentedScores?: ScoreValue[];
  distributions?: ScoreState["summary"]["targets"];
  allowChange: boolean;
  canRate: boolean;
  busy: boolean;
  context: AttachedCommentContext;
  onRate: (rating: ScoreValue) => void;
  onComment: (result: CommentWriteResult) => void;
}

export function ScoreCards({ postId, preview, myScores, commentedScores, distributions, allowChange,
  canRate, busy, context, onRate, onComment }: ScoreCardsProps) {
  const [savedComments, setSavedComments] = useState<ReadonlyMap<number, number>>(() => new Map());
  return <>
    <div className="score-cards__heading"><h3>全部打分项（{preview.targets.length}）</h3><span>{preview.participants} 人参与打分</span></div>
    <div className="score-cards">
      {preview.targets.map(({ id, label, average, count }) => {
        const mine = myScores.find(({ targetId }) => targetId === id)?.score;
        const commented = savedComments.get(id) ?? commentedScores?.find(({ targetId }) => targetId === id)?.score;
        const distribution = distributions?.find(({ targetId }) => targetId === id)?.distribution;
        const canEdit = canRate && (allowChange || mine === undefined);
        return <article className="score-card" aria-label={label} key={id}>
          <Avatar name={label} size="small" />
          <div className="score-card__head">
            <h4>{label}</h4>
            <div className="score-card__summary">
              <strong data-empty={average === null}>{average?.toFixed(1) ?? "暂无评分"}</strong>
              <span>{count} 人打分</span>
            </div>
          </div>
          <div className="score-card__controls">
            <div className="score-stars" role="group" aria-label={`给 ${label} 打分`}>
              {starScores.map((score) => <button key={score} type="button" aria-label={`${score} 分`} aria-pressed={mine === score}
                data-filled={mine !== undefined && mine >= score} title={`${score} 分`} disabled={!canEdit || busy}
                onClick={() => { if (mine !== score) onRate({ targetId: id, score }); }}>
                <Star size={21} aria-hidden="true" />
              </button>)}
            </div>
            <span className="score-card__mine">{mine === undefined ? canEdit ? "点击星星打分" : "未打分" : `已打 ${mine} 分`}</span>
          </div>
          {mine !== undefined && mine !== commented && context.permission.allowed && <ScoreComment
            postId={postId} label={label} rating={{ targetId: id, score: mine }} context={context} onSaved={(result) => {
              const saved = result.comment?.score?.score;
              if (saved !== undefined && (result.comment?.status === "PUBLISHED" || result.comment?.status === "PENDING")) {
                setSavedComments((comments) => new Map(comments).set(id, saved));
              }
              onComment(result);
            }} />}
          {Boolean(distribution?.length) && <details className="score-card__distribution">
            <summary>评分分布</summary>
            <ul className="special-distribution" aria-label={`${label}评分分布`}>
              {distribution?.map(({ score, count }) => <li key={score}>{score} 分 · {count} 人</li>)}
            </ul>
          </details>}
        </article>;
      })}
    </div>
  </>;
}

function ScoreComment({ postId, label, rating, context, onSaved }: {
  postId: number; label: string; rating: ScoreValue; context: AttachedCommentContext; onSaved: (result: CommentWriteResult) => void;
}) {
  const [editing, setEditing] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  return <div className="score-comment">
    {editing ? <CommentEditor postId={postId} communityId={context.communityId} maxLength={context.maxLength}
      target={{ kind: "score", label, score: rating }} disabled={!context.permission.allowed} onCancel={() => setEditing(false)}
      signal={(controller) => { request.current = controller; }} onSaved={onSaved} /> : <button type="button" className="score-comment__trigger" onClick={() => setEditing(true)}>
        <SquarePen size={15} aria-hidden="true" /> 写一条附带 {rating.score} 分的评论
      </button>}
  </div>;
}
