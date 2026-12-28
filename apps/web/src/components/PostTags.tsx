import type { ReactNode } from "react";
import type { PostTag } from "@perfectly/contracts";
import "./PostTags.css";

export function PostTags({ tags }: { tags: PostTag[] }) {
  if (!tags.length) return null;
  return (
    <span className="post-tags" role="list" aria-label="帖子标签">
      {tags.map(({ id, name, status }) => (
        <span className="post-tag" key={id} role="listitem">
          {name}{status === "DISABLED" ? "（已停用）" : ""}
        </span>
      ))}
    </span>
  );
}

export function TagChoices({ options, selected, limit, onChange, footer }: {
  options: PostTag[];
  selected: number[];
  limit?: number;
  onChange: (ids: number[]) => void;
  footer?: ReactNode;
}) {
  if (!options.length && !footer) return <p className="post-tags-hint">这个社区暂无可选标签。</p>;
  return (
    <div className="post-tags">
      {options.map(({ id, name, status }) => {
        const checked = selected.includes(id);
        return (
          <button type="button" className="post-tag post-tag--choice" key={id} aria-pressed={checked}
            disabled={!checked && (status === "DISABLED" || (limit !== undefined && selected.length >= limit))}
            onClick={() => onChange(checked ? selected.filter((tagId) => tagId !== id) : [...selected, id])}>
            {name}{status === "DISABLED" ? "（已停用）" : ""}
          </button>
        );
      })}
      {footer}
    </div>
  );
}
