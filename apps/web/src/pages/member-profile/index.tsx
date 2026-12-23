import { useCallback, useRef, useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { ArrowLeft, FileText, Pencil, Pin, PinOff, Settings, UserRoundPlus } from "lucide-react";
import type { Post } from "@perfectly/contracts";
import { MemberProfileHero } from "@/components/MemberProfileHero";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { PostCard } from "@/components/PostCard";
import { PostResults } from "@/components/PostResults";
import { useAdminRead } from "@/components/management/AdminUi";
import { postsApi } from "@/services/api";
import { memberProfileApi } from "@/services/member-profile";
import { backOrHome, EDIT_PROFILE_PATH, openPublicProfile, PROFILE_PATH } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import "./index.css";

function openPost(post: Post) {
  void Taro.navigateTo({ url: "/pages/post-detail/index?id=" + post.id });
}

export default function MemberProfilePage() {
  const { params } = useRouter();
  const id = Number(params.userId);
  const valid = Number.isSafeInteger(id) && id > 0;
  return <PageFrame className="member-page"><main className="member-layout">
    <header className="member-topbar">
      <button type="button" className="icon-button secondary-button" onClick={backOrHome} aria-label="返回"><ArrowLeft size={19} aria-hidden="true" /></button>
      <span>个人主页</span>
    </header>
    {valid ? <MemberProfile key={id} id={id} /> : <PageState kind="error" title="个人主页不存在" />}
  </main></PageFrame>;
}

function MemberProfile({ id }: { id: number }) {
  const viewer = useAuthStore((state) => state.user);
  const own = viewer?.id === id;
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [pinMessage, setPinMessage] = useState("");
  const [pinError, setPinError] = useState("");
  const saving = useRef(false);
  useDidShow(() => setRevision((value) => value + 1));
  const profile = useAdminRead((signal) => memberProfileApi.get(id, signal), [id, revision]);
  const pinnedId = profile.data?.pinnedPostId ?? null;
  const pinned = useAdminRead((signal) => pinnedId === null ? Promise.resolve(null) : postsApi.get(pinnedId, signal), [pinnedId, revision]);
  const read = useCallback((page: number, pageSize: number) => postsApi.author(id, { page, pageSize }), [id]);

  const pin = async (postId: number | null) => {
    if (saving.current || useAuthStore.getState().user?.id !== id) return;
    saving.current = true;
    setPending(true);
    setPinError("");
    setPinMessage("");
    try {
      await memberProfileApi.pin(postId);
      setRevision((value) => value + 1);
      setPinMessage(postId === null ? "已取消置顶" : "已置顶到主页");
    } catch (error) {
      setPinError(error instanceof Error ? error.message : "置顶操作失败");
    } finally {
      saving.current = false;
      setPending(false);
    }
  };

  if (!profile.data) return profile.loading ? <PageState kind="loading" message="正在打开个人主页" />
    : <PageState kind="error" title="个人主页暂时无法打开" message={profile.error} retry={profile.retry} />;

  const pinnedPost = pinned.data?.id === pinnedId && pinned.data.status === "PUBLISHED" && pinned.data.author.id === id ? pinned.data : undefined;
  return <>
    <MemberProfileHero profile={profile.data} actions={own ? <>
      <button type="button" className="primary-button" onClick={() => void Taro.navigateTo({ url: EDIT_PROFILE_PATH })}>
        <Pencil size={15} aria-hidden="true" />编辑主页
      </button>
      <button type="button" className="secondary-button" aria-label="账号设置" title="账号设置" onClick={() => void Taro.navigateTo({ url: PROFILE_PATH })}>
        <Settings size={18} aria-hidden="true" /><span className="member-settings-label">账号设置</span>
      </button>
    </> : viewer && socialAvailable ? <button type="button" className="secondary-button" onClick={() => openPublicProfile(id)}>
      <UserRoundPlus size={16} aria-hidden="true" />好友操作
    </button> : undefined} />

    <section className="member-posts" aria-labelledby="member-posts-title">
      <div className="member-posts__heading"><FileText size={18} aria-hidden="true" /><h2 id="member-posts-title">公开帖子</h2></div>
      {pinError ? <p className="form-error" role="alert">{pinError}</p> : null}
      {pinMessage ? <p className="member-posts__notice" role="status">{pinMessage}</p> : null}
      {pinnedPost ? <div className="member-posts__pinned">
        <div className="member-posts__pin-label"><Pin size={15} aria-hidden="true" />置顶帖子</div>
        {own ? <button type="button" className="secondary-button member-posts__pin" disabled={pending}
          onClick={() => void pin(null)}><PinOff size={15} aria-hidden="true" />取消置顶</button> : null}
        <PostCard post={pinnedPost} onOpen={openPost} />
      </div> : null}
      <PostResults label="按时间浏览公开帖子" empty="还没有公开帖子" readPage={read} onOpen={openPost} excludedPostId={pinnedPost?.id}
        renderStatus={own ? (post) => <button type="button" className="secondary-button member-posts__pin" disabled={pending}
          onClick={() => void pin(post.id)} aria-label={"置顶到主页 " + (post.title || "无标题帖子")}>
          <Pin size={15} aria-hidden="true" /><span>置顶</span>
        </button> : undefined} />
    </section>
  </>;
}
