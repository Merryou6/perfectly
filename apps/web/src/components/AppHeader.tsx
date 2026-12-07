import Taro from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import { LogIn, LogOut, MessageSquare, PenLine, Search, Shield } from "lucide-react";
import { HOME_PATH, openLogin, PLATFORM_MANAGEMENT_PATH, PROFILE_PATH, SEARCH_PATH } from "@/services/navigation";
import { postExtensionsAvailable } from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { Avatar } from "./Avatar";
import "./AppHeader.css";

export function AppHeader({ onPublish, active = true }: { onPublish: () => void; active?: boolean }) {
  const { user, loading, signingOut, signOut } = useAuthStore();

  const openHome = () => {
    Taro.reLaunch({ url: HOME_PATH });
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
      <View className="app-header__inner">
        <View className="brand" onClick={openHome}>
          <View className="brand__mark">
            <MessageSquare size={19} strokeWidth={2.2} />
          </View>
          <View className="brand__copy">
            <Text className="brand__name">Perfectly</Text>
            <Text className="brand__label">COMMUNITY</Text>
          </View>
        </View>

        <View className="app-header__actions">
          {postExtensionsAvailable && user?.role === "ADMIN" ? (
            <button type="button" className="icon-button" aria-label="平台管理" title="平台管理"
              onClick={() => void Taro.navigateTo({ url: PLATFORM_MANAGEMENT_PATH })}><Shield size={17} /></button>
          ) : null}
          {postExtensionsAvailable ? (
            <button type="button" className="icon-button" aria-label="检索帖子" title="检索帖子"
              onClick={() => void Taro.navigateTo({ url: SEARCH_PATH })}>
              <Search size={17} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="primary-button app-header__publish"
            onClick={onPublish}
          >
            <PenLine size={16} />
            发布帖子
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
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => void logout()}
                disabled={signingOut}
                aria-label="退出登录"
              >
                <LogOut size={17} />
              </button>
            </View>
          ) : (
            <button
              type="button"
              className="secondary-button"
              disabled={loading}
              onClick={openLogin}
            >
              <LogIn size={16} />
              {loading ? "恢复中" : "登录"}
            </button>
          )}
        </View>
      </View>
    </View>
  );
}
