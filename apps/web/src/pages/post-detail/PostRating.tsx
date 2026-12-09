import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PostRatingState } from "@perfectly/contracts";
import { Star } from "lucide-react";
import { interactionsApi } from "@/services/api";
import { openLogin } from "@/services/navigation";

interface Props {
  postId: number;
  initial: PostRatingState;
}

export function PostRating({ postId, initial }: Props) {
  const [rating, setRating] = useState(initial);
  const [score, setScore] = useState<number | "">(initial.myScore ?? "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rating.submit.allowed || pending.current || score === "" || rating.myScore === score) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const result = await interactionsApi.rate(postId, { score }, controller.signal);
      setRating(result);
      setFeedback("评分已保存");
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "评分暂时无法保存");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

  return (
    <section className="post-rating" aria-label="帖子评分">
      <h2><Star size={18} aria-hidden="true" />帖子评分</h2>
      <p className="rating-summary" aria-live="polite">
        {rating.average === null ? "暂无评分" : `${rating.average} 分 · ${rating.count} 人评分`}
      </p>
      <p className="muted">{`范围 ${rating.minScore}–${rating.maxScore} 整数分，${rating.allowUpdate ? "提交后可以修改。" : "提交后不可修改。"}`}</p>
      {rating.myScore !== null ? <p>我的评分 {rating.myScore} 分</p> : null}
      {rating.submit.allowed ? (
        <form className="interaction-actions" onSubmit={(event) => void submit(event)}>
          <label className="rating-select">选择分数
            <select className="text-input" value={score} disabled={saving}
              onChange={(event) => {
                setScore(event.target.value === "" ? "" : Number(event.target.value));
                setFeedback("");
                setError("");
              }}>
              <option value="">请选择</option>
              {Array.from({ length: rating.maxScore - rating.minScore + 1 }, (_, index) => rating.minScore + index)
                .map((value) => <option key={value} value={value}>{value} 分</option>)}
            </select>
          </label>
          <button className="primary-button" type="submit" disabled={saving || score === "" || rating.myScore === score}>
            {saving ? "正在保存" : rating.myScore === null ? "提交评分" : "修改评分"}
          </button>
        </form>
      ) : rating.submit.signInRequired
        ? <button type="button" className="secondary-button" onClick={openLogin}>登录后评分</button>
        : <p className="muted">{rating.submit.reason}</p>}
      {feedback ? <p role="status">{feedback}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
    </section>
  );
}
