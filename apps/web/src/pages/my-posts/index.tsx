import { useEffect, useState } from "react";
import Taro from "@tarojs/taro";
import { View, Text } from "@tarojs/components";
import { LoaderCircle, ArrowLeft } from "lucide-react";
import { request } from "@/services/request";
import { useAuthStore } from "@/store/auth";
import type { PageResult, Post } from "@/types";
import "./index.css";

export default function MyPostsPage() {
  const { user } = useAuthStore();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

  // 1. 获取我的帖子列表
  const fetchMyPosts = async () => {
    setLoading(true);
    try {
      // ⚠️ 这里的接口路径 /posts/mine 需要找张博汉确认！如果后端叫 /users/me/posts 就改一下
      const res = await request<PageResult<Post>>({
        path: "/posts/mine", 
        auth: true,
      });
      setPosts(res.items);
    } catch (err) {
      Taro.showToast({ title: "加载我的帖子失败", icon: "none" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyPosts();
  }, []);

  // 2. 点击编辑，跳转到发帖页
  const handleEdit = (postId: number) => {
    Taro.navigateTo({ url: `/pages/publish/index?id=${postId}` });
  };

  // 3. 点击删除
  const handleDelete = async (postId: number) => {
    const res = await Taro.showModal({
      title: "确认删除",
      content: "确定要删除这条帖子吗？删除后不可恢复。",
      confirmColor: "#e53935",
    });

    if (res.confirm) {
      try {
        Taro.showLoading({ title: "删除中..." });
        // ⚠️ 这里的删除接口找后端确认是不是 DELETE /posts/:id
        await request({
          path: `/posts/${postId}`,
          method: "DELETE",
          auth: true,
        });
        Taro.hideLoading();
        Taro.showToast({ title: "删除成功", icon: "success" });
        // 删除成功后重新拉取列表
        fetchMyPosts();
      } catch (err) {
        Taro.hideLoading();
        Taro.showToast({ title: "删除失败", icon: "none" });
      }
    }
  };

  return (
    <View className="my-posts-page">
      <View className="my-posts-header">
        <button type="button" className="icon-button" onClick={() => Taro.navigateBack()}>
          <ArrowLeft size={18} />
        </button>
        <Text className="my-posts-title">我的动态</Text>
        <View style={{ width: "18px" }} /> {/* 占位，保持标题居中 */}
      </View>

      {loading ? (
        <View className="my-posts-loading">
          <LoaderCircle className="spin" size={24} />
        </View>
      ) : (
        <View className="my-posts-list">
          {posts.length === 0 ? (
            <Text className="my-posts-empty">你还没有发布过帖子哦~</Text>
          ) : (
            posts.map((post) => (
              <View key={post.id} className="my-post-card">
                <View className="my-post-content">
                  <Text className="my-post-title">{post.title || "无标题"}</Text>
                  <Text className="my-post-body">{post.body}</Text>
                </View>

                {/* 👇 核心：只有当前用户是作者本人，才显示按钮 */}
                {post.author.id === user?.id && (
                  <View className="my-post-actions">
                    <button
                      type="button"
                      className="action-btn edit-btn"
                      onClick={() => handleEdit(post.id)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="action-btn delete-btn"
                      onClick={() => handleDelete(post.id)}
                    >
                      删除
                    </button>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}
