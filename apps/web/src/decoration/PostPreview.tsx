import { useEffect, useState } from "react";
import { ArrowLeft, Paperclip } from "lucide-react";
import type { DecorationDocument, Post } from "@perfectly/contracts";
import { PostTags } from "@/components/PostTags";
import { SpecialPreview } from "@/components/special-posts/SpecialPreview";
import { decorationApi } from "@/services/decoration";
import { fromLivePost, type LivePost } from "@/services/live-post-contract";
import { ApiError } from "@/services/transport";
import { fullDate } from "@/utils/date";
import { postTemplateProps } from "./CommunitySurface";
import "@/pages/post-detail/index.css";

interface Props {
  communityId: number;
  doc: DecorationDocument;
  pageKey: string;
  postId: number;
  back: () => void;
}

export function PostPreview({ communityId, doc, pageKey, postId, back }: Props) {
  const [post, setPost] = useState<Post>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setPost(undefined);
    setError("");
    void decorationApi(communityId).preview({ document: doc, perspective: "member", pageKey, postId }, abort.signal)
      .then(result => {
        if (abort.signal.aborted) return;
        if (!result.view) throw new Error("当前账号没有社区内容查看权限，无法预览帖子详情");
        if (!result.post || result.post.id !== postId) throw new Error("帖子不可用");
        setPost(__MOCK_MODE__ ? result.post as unknown as Post : fromLivePost(result.post as unknown as LivePost));
      }).catch(reason => {
        if (abort.signal.aborted) return;
        if (reason instanceof ApiError && reason.statusCode === 403) {
          setError(reason.message.includes("阅读规则") ? "此帖需要执行阅读规则。装修预览不会触发阅读回调，请返回列表查看摘要。" : "当前账号没有社区内容查看权限，无法预览帖子详情。");
        } else setError(reason instanceof Error ? reason.message : "帖子预览加载失败");
      });
    return () => abort.abort();
  }, [communityId, doc, pageKey, postId, attempt]);

  const files = post?.liveAttachments ?? post?.attachments?.map(a => a.file) ?? [];
  return <section className="dc-route dc-post-preview" aria-label="帖子详情预览">
    <div className="dc-preview-top">
      <button type="button" className="secondary-button" autoFocus onClick={back}><ArrowLeft size={16}/>返回列表</button>
      <span>只读预览</span>
    </div>
    {error ? <div className="dc-preview-error" role="alert">{error}<button className="secondary-button" onClick={() => retry(n => n+1)}>重试</button></div>
      : !post ? <p role="status">正在读取帖子预览</p>
      : <div {...postTemplateProps(doc, post.section.id)}>
        <div className="detail-layout">
          <article className="detail-article">
            <header className="detail-author">
              <span className="dc-floor">1楼</span>
              <div className="detail-author__copy">
                <strong className="detail-author__name">{post.author.displayName}</strong>
                <span className="detail-author__meta"><time dateTime={post.createdAt}>{fullDate(post.createdAt)}</time> · {post.community.name} / {post.section.name}</span>
              </div>
            </header>
            {post.title && <h1 className="detail-title">{post.title}</h1>}
            {post.tags?.length ? <div className="detail-tags"><PostTags tags={post.tags}/></div> : null}
            {post.body && <p className="detail-content">{post.body}</p>}
            {!!files.length && <section className="detail-attachments" aria-label="帖子附件">
              {files.map(file => <div className="dc-preview-file" key={file.id}><Paperclip size={16}/>{file.name}</div>)}
            </section>}
            <SpecialPreview post={post}/>
          </article>
          <p className="dc-preview-summary">{post.interactionSummary?.commentCount ?? 0} 条评论 · 预览中不加载评论和互动</p>
        </div>
      </div>}
  </section>;
}
