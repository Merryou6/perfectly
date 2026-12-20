import { useEffect, useState, type FormEvent } from "react";
import Taro from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import { Bell, LogIn, LogOut, PenLine, Plus, Search, Shield } from "lucide-react";
import { HOME_PATH, openLogin, PLATFORM_MANAGEMENT_PATH, PROFILE_PATH, SEARCH_PATH, SOCIAL_PATH } from "@/services/navigation";
import { managementAvailable } from "@/services/management";
import { socialApi, socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import { Avatar } from "./Avatar";
import "./AppHeader.css";

export function AppHeader({ onPublish, active = true }: { onPublish: () => void; active?: boolean }) {
  const { user, loading, signingOut, signOut, token } = useAuthStore();
  const [noticeCount, setNoticeCount] = useState<{ token: string; count: number }>();
  const [keyword, setKeyword] = useState("");
  const unread = noticeCount?.token === token ? noticeCount?.count ?? 0 : 0;

  useEffect(() => {
    if (!socialAvailable || !active || !user || !token) return;
    const controller = new AbortController();
    void socialApi.unread(controller.signal).then(({ unreadCount }) => {
      if (!controller.signal.aborted) setNoticeCount({ token, count: unreadCount });
    }, () => {});
    return () => controller.abort();
  }, [active, token, user?.id]);

  const openHome = () => {
    Taro.reLaunch({ url: HOME_PATH });
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = keyword.trim();
    void Taro.navigateTo({
      url: trimmed ? `${SEARCH_PATH}?keyword=${encodeURIComponent(trimmed)}` : SEARCH_PATH,
    });
  };

  const logout = async () => {
    try {
      await signOut();
      void Taro.showToast({ title: "已退出登录", icon: "none" });
    } catch {
      void Taro.showToast({ title: "本地已退出，服务器会话撤销未确认", icon: "none" });
    }
  };

  return (
    <View className="app-header">
      <View className="app-header__mob-dock lg-glass" aria-hidden="true" />
      <View className="app-header__topbar">
        <View className="app-header__topbar-inner">
          <View className="brand" onClick={openHome}>
            <Text className="brand__name">Perfectly</Text>
          </View>

          <form role="search" className="app-header__search-form" onSubmit={submitSearch}>
            <input
              type="search"
              className="app-header__search-input"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索社区、帖子或标签"
              aria-label="搜索关键词"
            />
            <button
              type="submit"
              className="app-header__search"
              aria-label="检索帖子"
              title="检索帖子"
            >
              <Search size={15} aria-hidden="true" />
              <span className="app-header__search-label" aria-hidden="true">搜索</span>
              <span className="app-header__tab-label" aria-hidden="true">检索</span>
            </button>
          </form>

          <View className="app-header__top-float">
            {user && socialAvailable ? (
              <button
                type="button"
                className="icon-button app-header__notices"
                aria-label={unread ? `通知中心，${unread} 条未读` : "通知中心"}
                onClick={() => void Taro.navigateTo({ url: `${SOCIAL_PATH}?tab=notifications` })}
              >
                <Bell size={17} aria-hidden="true" />
                {unread ? <span className="app-header__unread" aria-hidden="true">{unread > 99 ? "99+" : unread}</span> : null}
                <span className="app-header__tab-label" aria-hidden="true">通知</span>
              </button>
            ) : null}
            {managementAvailable && user?.role === "ADMIN" ? (
              <button
                type="button"
                className="icon-button app-header__admin"
                aria-label="平台管理"
                title="平台管理"
                onClick={() => void Taro.navigateTo({ url: PLATFORM_MANAGEMENT_PATH })}
              >
                <Shield size={17} aria-hidden="true" />
                <span className="app-header__row-label" aria-hidden="true">平台管理</span>
              </button>
            ) : null}
            <button
              type="button"
              className={`primary-button app-header__publish${!user ? " app-header__publish--guest" : ""}`}
              onClick={onPublish}
            >
              <PenLine className="app-header__publish-icon--desk" size={15} aria-hidden="true" />
              <Plus className="app-header__publish-icon--mob" size={26} aria-hidden="true" />
              <span className="app-header__publish-label">发布帖子</span>
            </button>
            {user ? (
              <View className="app-header__user">
                <button
                  type="button"
                  className="app-header__profile"
                  onClick={() => void Taro.navigateTo({ url: PROFILE_PATH })}
                  disabled={signingOut}
                  aria-label={`个人中心，${user.displayName}`}
                >
                  <Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} active={active} size="small" />
                  <Text className="app-header__username">{user.displayName}</Text>
                  <span className="app-header__tab-label" aria-hidden="true">我的</span>
                </button>
                <button
                  type="button"
                  className="icon-button app-header__logout"
                  onClick={() => void logout()}
                  disabled={signingOut}
                  aria-label="退出登录"
                  title="退出登录"
                >
                  <LogOut size={16} aria-hidden="true" />
                </button>
              </View>
            ) : (
              <button
                type="button"
                className="secondary-button app-header__login"
                disabled={loading}
                onClick={openLogin}
              >
                <LogIn size={15} aria-hidden="true" />
                {loading ? "恢复中" : "登录"}
              </button>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
