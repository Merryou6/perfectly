import { useEffect, useRef, useState, type FormEvent } from "react";
import Taro from "@tarojs/taro";
import type { User } from "@perfectly/contracts";
import { ArrowLeft, Bell, FileText, LogOut, MessageSquare } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { PageFrame } from "@/components/PageFrame";
import { PasswordField } from "@/components/PasswordField";
import { SessionState } from "@/components/SessionState";
import { ownPostsAvailable } from "@/services/api";
import { backOrHome, HOME_PATH, MY_COMMENTS_PATH, MY_POSTS_PATH, openMemberProfile, PROFILE_PATH, SOCIAL_PATH, useSignedInRoute } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import {
  characterCount, isStrongPassword, PASSWORD_HINT, PASSWORD_LIMIT,
} from "@/utils/account";
import "./index.css";

export default function ProfilePage() {
  const { user, signingOut } = useAuthStore();
  const [leaving, setLeaving] = useState(false);
  const signedIn = useSignedInRoute(PROFILE_PATH, undefined, signingOut || leaving);

  return (
    <PageFrame className="profile-page">
      <div className="profile-topbar">
        <button type="button" className="icon-button raised-surface profile-back" onClick={backOrHome} disabled={signingOut} aria-label="返回">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1>账号设置</h1>
      </div>
      {signedIn && user
        ? <ProfileForms key={user.id} user={user} onLeaving={setLeaving} />
        : <SessionState allowSwitch />}
    </PageFrame>
  );
}

function ProfileForms({ user, onLeaving }: { user: User; onLeaving: (leaving: boolean) => void }) {
  const { signOut, changePassword: replacePassword } = useAuthStore();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordFieldsVersion, setPasswordFieldsVersion] = useState(0);
  const [pending, setPending] = useState<"password" | "logout" | null>(null);
  const [passwordError, setPasswordError] = useState<{ field: "old" | "new" | "form"; message: string }>();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (passwordError && !pending) form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
  }, [passwordError, pending]);
  const submitting = useRef(false);
  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!oldPassword || characterCount(oldPassword) > PASSWORD_LIMIT) {
      setPasswordError({ field: "old", message: "请输入原密码，最多 72 个字符" });
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setPasswordError({ field: "new", message: `新密码需要 ${PASSWORD_HINT}` });
      return;
    }
    if (newPassword === oldPassword) {
      setPasswordError({ field: "new", message: "新密码不能与原密码相同" });
      return;
    }

    submitting.current = true;
    setPending("password");
    setPasswordError(undefined);
    try {
      await replacePassword({ oldPassword, newPassword });
      void Taro.showToast({ title: "密码已修改", icon: "none" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "密码修改失败，请重试";
      setPasswordError({ field: message.includes("原密码") ? "old" : "form", message });
    } finally {
      setOldPassword("");
      setNewPassword("");
      setPasswordFieldsVersion((version) => version + 1);
      submitting.current = false;
      setPending(null);
    }
  };

  const logout = async () => {
    if (submitting.current) return;
    submitting.current = true;
    onLeaving(true);
    setPending("logout");
    try {
      await signOut();
      void Taro.showToast({ title: "已退出登录", icon: "none" });
    } catch {
      void Taro.showToast({ title: "本地已退出，服务器会话撤销未确认", icon: "none" });
    } finally {
      void Taro.reLaunch({ url: HOME_PATH });
    }
  };

  return (
    <main className="profile-layout">
      <section className="profile-panel profile-identity" aria-label="当前账号">
        <Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} size="large" />
        <div className="profile-identity__name">
          <strong className="profile-display-name">{user.displayName}</strong>
          <span className="muted">@{user.username}</span>
        </div>
        <div className="profile-identity__actions">
          <button type="button" className="secondary-button" disabled={Boolean(pending)} onClick={() => openMemberProfile(user.id)}>我的主页</button>
          {socialAvailable ? <button type="button" className="secondary-button" disabled={Boolean(pending)}
            onClick={() => void Taro.navigateTo({ url: SOCIAL_PATH })}><Bell size={15} aria-hidden="true" />好友与通知</button> : null}
          {ownPostsAvailable ? (
            <>
              <button type="button" className="secondary-button" disabled={Boolean(pending)}
                onClick={() => void Taro.navigateTo({ url: MY_POSTS_PATH })}><FileText size={15} aria-hidden="true" />我的帖子</button>
              <button type="button" className="secondary-button" disabled={Boolean(pending)}
                onClick={() => void Taro.navigateTo({ url: MY_COMMENTS_PATH })}><MessageSquare size={15} aria-hidden="true" />我的评论</button>
            </>
          ) : null}
          <button type="button" className="secondary-button profile-logout" onClick={logout} disabled={Boolean(pending)}>
            <LogOut size={15} aria-hidden="true" />
            {pending === "logout" ? "正在退出" : "退出登录"}
          </button>
        </div>
      </section>

      <section className="profile-panel" aria-labelledby="password-heading">
        <h2 id="password-heading">修改密码</h2>
        <form ref={form} onInput={() => setPasswordError(undefined)} onSubmit={changePassword} aria-busy={pending === "password"}>
          <fieldset key={passwordFieldsVersion} className="profile-form" disabled={Boolean(pending)}>
            <PasswordField id="profile-old-password" label="原密码" value={oldPassword}
              error={passwordError?.field === "old" ? passwordError.message : undefined}
              onChange={setOldPassword} autoComplete="current-password" />
            <PasswordField id="profile-new-password" label="新密码" value={newPassword}
              error={passwordError?.field === "new" ? passwordError.message : undefined}
              onChange={setNewPassword} autoComplete="new-password" hint={PASSWORD_HINT} />
            {passwordError?.field === "form" ? <div className="form-error" role="alert">{passwordError.message}</div> : null}
            <button type="submit" className="primary-button" disabled={Boolean(pending)}>
              {pending === "password" ? "正在修改" : "更新密码"}
            </button>
          </fieldset>
        </form>
      </section>
    </main>
  );
}
