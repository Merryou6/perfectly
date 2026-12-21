import Taro from "@tarojs/taro";
import type { Post } from "@perfectly/contracts";
import { ArrowLeft } from "lucide-react";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { PostResults } from "@/components/PostResults";
import { SessionState } from "@/components/SessionState";
import { postExtensionsApi, ownPostsAvailable } from "@/services/api";
import { backOrHome, MY_POSTS_PATH, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { postRestriction } from "@/utils/posts";
import "./index.css";

function openPost(post: Post) {
  void Taro.navigateTo({ url: `/pages/post-detail/index?id=${post.id}&mine=1` });
}

function readPage(page: number, pageSize: number) {
  return postExtensionsApi.mine({ page, pageSize });
}

export default function MyPostsPage() {
  const signedIn = useSignedInRoute(MY_POSTS_PATH, undefined, !ownPostsAvailable);
  const userId = useAuthStore((state) => state.user?.id);
  return (
    <PageFrame className="my-posts-page">
      <main className="post-list-page">
        <header className="post-list-page__header">
          <button type="button" className="icon-button raised-surface my-posts-back" aria-label="返回" onClick={backOrHome}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h1>我的帖子</h1>
        </header>
        {!ownPostsAvailable ? <PageState kind="error" title="本人帖子服务尚未接入" />
          : signedIn ? <PostResults
            key={userId}
            label="本人帖子"
            empty="你还没有发布过帖子"
            readPage={readPage}
            onOpen={openPost}
            renderStatus={(post) => {
              const restriction = postRestriction(post);
              return restriction || post.moderation ? <p className="my-post-restriction">
                {[restriction, post.moderation?.reason].filter(Boolean).join(" ")}
              </p> : null;
            }}
          /> : <SessionState allowSwitch />}
      </main>
    </PageFrame>
  );
}
