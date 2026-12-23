import { DropdownSelect } from "@/components/DropdownSelect";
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

  const values = Array.from(
    { length: rating.maxScore - rating.minScore + 1 },
    (_, index) => rating.minScore + index,
  );
  const showStars = values.length <= 10;
  const compactStars = values.length > 5;
  const activeStar = score === "" ? 0 : score;
  const averageStar = rating.average === null ? 0 : Math.round(rating.average);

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
      <div className="rating-head">
        <div className="rating-big" aria-hidden="true">
          <strong>{rating.average === null ? "—" : rating.average}</strong>
          {rating.average !== null ? <span>分</span> : null}
        </div>
        <div className="rating-meta">
          <h2><Star size={17} aria-hidden="true" />帖子评分</h2>
          <p className="rating-summary" aria-live="polite">
            {rating.average === null ? "暂无评分" : `${rating.average} 分 · ${rating.count} 人评分`}
          </p>
          <p className="rating-range muted">{`范围 ${rating.minScore}–${rating.maxScore} 整数分，${rating.allowUpdate ? "提交后可以修改。" : "提交后不可修改。"}`}</p>
          {rating.myScore !== null ? <p className="rating-mine">我的评分 {rating.myScore} 分</p> : null}
        </div>
        {!rating.submit.allowed && showStars && rating.average !== null ? (
          <div className={`rating-stars-readonly${compactStars ? " rating-stars--compact" : ""}`} aria-hidden="true">
            {values.map((value) => (
              <span key={value} className={value <= averageStar ? "is-active" : undefined}>
                <Star size={compactStars ? 16 : 20} />
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {rating.submit.allowed ? (
        <form className="rating-form" onSubmit={(event) => void submit(event)}>
          <div className="rating-controls">
            <label className="rating-select">
              <span className="rating-select__label">选择分数</span>
              <DropdownSelect
                label="选择分数"
                className="rating-select__control"
                align="right"
                value={score}
                disabled={saving}
                options={[
                  { value: "", label: "请选择" },
                  ...values.map((value) => ({ value, label: `${value} 分` })),
                ]}
                onChange={(value) => {
                  setScore(value);
                  setFeedback("");
                  setError("");
                }}
              />
            </label>
            {showStars ? (
              <div className={`rating-stars${compactStars ? " rating-stars--compact" : ""}`} aria-hidden="true">
                {[...values].reverse().map((value) => (
                  <button
                    key={value}
                    type="button"
                    tabIndex={-1}
                    disabled={saving}
                    className={`rating-stars__btn${value <= activeStar ? " is-active" : ""}`}
                    onClick={() => {
                      setScore(value);
                      setFeedback("");
                      setError("");
                    }}
                  >
                    <Star size={compactStars ? 18 : 22} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button className="primary-button rating-submit" type="submit" disabled={saving || score === "" || rating.myScore === score}>
            {saving ? "正在保存" : rating.myScore === null ? "提交评分" : "修改评分"}
          </button>
        </form>
      ) : rating.submit.signInRequired ? (
        <div className="rating-form">
          <button type="button" className="secondary-button" onClick={openLogin}>登录后评分</button>
        </div>
      ) : <p className="muted rating-locked">{rating.submit.reason}</p>}
      {feedback ? <p className="interaction-feedback" role="status">{feedback}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
    </section>
  );
}
