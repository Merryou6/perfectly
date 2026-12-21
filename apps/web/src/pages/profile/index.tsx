import { useRef, useState, type FormEvent } from "react";
import Taro from "@tarojs/taro";
import type { UpdateProfileInput, User } from "@perfectly/contracts";
import { ArrowLeft, Bell, FileText, LogOut, MessageSquare } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { PageFrame } from "@/components/PageFrame";
import { PasswordField } from "@/components/PasswordField";
import { SessionState } from "@/components/SessionState";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { useUploads } from "@/components/media/useUploads";
import { authApi, ownPostsAvailable } from "@/services/api";
import { backOrHome, MY_COMMENTS_PATH, MY_POSTS_PATH, PROFILE_PATH, SOCIAL_PATH, useSignedInRoute } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import {
  AVATAR_URL_LIMIT, characterCount, DISPLAY_NAME_LIMIT, isAvatarUrl, isStrongPassword, PASSWORD_HINT, PASSWORD_LIMIT,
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
        <h1>个人中心</h1>
      </div>
      {signedIn && user
        ? <ProfileForms key={user.id} user={user} onLeaving={setLeaving} />
        : <SessionState allowSwitch />}
    </PageFrame>
  );
}

function ProfileForms({ user, onLeaving }: { user: User; onLeaving: (leaving: boolean) => void }) {
  const { signOut, setSession, changePassword: replacePassword } = useAuthStore();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? "");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordFieldsVersion, setPasswordFieldsVersion] = useState(0);
  const [pending, setPending] = useState<"profile" | "password" | "logout" | null>(null);
  const [profileError, setProfileError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const submitting = useRef(false);
  const uploads = useUploads("AVATAR", true);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const uploadedFileId = uploads.references[0]?.fileId;
  const nickname = displayName.trim();
  const avatar = avatarUrl.trim() || null;
  const profileChanged = nickname !== user.displayName || avatar !== user.avatarUrl ||
    removeAvatar || uploadedFileId !== undefined;

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || !profileChanged || uploads.uploading) return;
    if (!nickname || characterCount(nickname) > DISPLAY_NAME_LIMIT) {
      setProfileError("昵称长度需要在 1 到 32 个字符之间");
      return;
    }
    if (!uploadedFileId && avatar && avatar !== user.avatarUrl &&
        (characterCount(avatar) > AVATAR_URL_LIMIT || !isAvatarUrl(avatar))) {
      setProfileError("请输入 HTTP 或 HTTPS 图片地址，或以单个 / 开头的站内地址，最多 255 个字符");
      return;
    }

    const data: UpdateProfileInput = {};
    if (nickname !== user.displayName) data.displayName = nickname;
    if (uploadedFileId !== undefined) data.avatarFileId = uploadedFileId;
    else if (removeAvatar) data.avatarFileId = null;
    else if (avatar !== user.avatarUrl) data.avatarUrl = avatar;
    const { token } = useAuthStore.getState();
    submitting.current = true;
    setPending("profile");
    setProfileError("");
    try {
      const updated = await authApi.updateProfile(data);
      if (token === useAuthStore.getState().token) {
        setSession(token, updated);
        setDisplayName(updated.displayName);
        setAvatarUrl(updated.avatarUrl ?? "");
        setRemoveAvatar(false);
        uploads.initialize();
        void Taro.showToast({ title: "资料已保存", icon: "none" });
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "资料保存失败，请重试");
    } finally {
      submitting.current = false;
      setPending(null);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!oldPassword || characterCount(oldPassword) > PASSWORD_LIMIT) {
      setPasswordError("请输入原密码，最多 72 个字符");
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setPasswordError(`新密码需要 ${PASSWORD_HINT}`);
      return;
    }
    if (newPassword === oldPassword) {
      setPasswordError("新密码不能与原密码相同");
      return;
    }

    submitting.current = true;
    setPending("password");
    setPasswordError("");
    try {
      await replacePassword({ oldPassword, newPassword });
      void Taro.showToast({ title: "密码已修改", icon: "none" });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "密码修改失败，请重试");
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
      backOrHome();
    }
  };

  return (
    <main className="profile-layout">
      <section className="profile-panel profile-identity" aria-label="当前账号">
        <Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} active={uploads.visible} size="large" />
        <div className="profile-identity__name">
          <strong className="profile-display-name">{user.displayName}</strong>
          <span className="muted">@{user.username}</span>
        </div>
        <div className="profile-identity__actions">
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

      <section className="profile-panel" aria-labelledby="profile-heading">
        <h2 id="profile-heading">个人资料</h2>
        <form onSubmit={saveProfile} aria-busy={pending === "profile"}>
          <fieldset className="profile-form" disabled={Boolean(pending)}>
            <div>
              <label className="field-label" htmlFor="profile-nickname">昵称</label>
              <input id="profile-nickname" className="text-input" value={displayName}
                onChange={(event) => setDisplayName(event.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="profile-avatar">头像地址</label>
              <input id="profile-avatar" className="text-input" value={avatarUrl} inputMode="url"
                placeholder="https://example.com/avatar.png" aria-describedby="profile-avatar-hint"
                disabled={uploads.items.length > 0}
                onChange={(event) => { setRemoveAvatar(false); setAvatarUrl(event.target.value); }} />
              <p id="profile-avatar-hint" className="account-field-hint">留空并保存可移除头像。</p>
            </div>
            <AttachmentEditor uploads={uploads} single disabled={Boolean(pending)} />
            {user.avatarFileId && !uploads.items.length ? (
              <button type="button" className="secondary-button" onClick={() => { setRemoveAvatar(true); setAvatarUrl(""); }}>
                {removeAvatar ? "保存后移除头像" : "移除已上传头像"}
              </button>
            ) : null}
            {profileError ? <div className="form-error" role="alert">{profileError}</div> : null}
            <button type="submit" className="primary-button" disabled={!profileChanged || Boolean(pending) || uploads.uploading}>
              {pending === "profile" ? "正在保存" : "保存资料"}
            </button>
          </fieldset>
        </form>
      </section>

      <section className="profile-panel" aria-labelledby="password-heading">
        <h2 id="password-heading">修改密码</h2>
        <form onSubmit={changePassword} aria-busy={pending === "password"}>
          <fieldset key={passwordFieldsVersion} className="profile-form" disabled={Boolean(pending)}>
            <PasswordField id="profile-old-password" label="原密码" value={oldPassword}
              onChange={setOldPassword} autoComplete="current-password" />
            <PasswordField id="profile-new-password" label="新密码" value={newPassword}
              onChange={setNewPassword} autoComplete="new-password" hint={PASSWORD_HINT} />
            {passwordError ? <div className="form-error" role="alert">{passwordError}</div> : null}
            <button type="submit" className="primary-button" disabled={Boolean(pending)}>
              {pending === "password" ? "正在修改" : "更新密码"}
            </button>
          </fieldset>
        </form>
      </section>
    </main>
  );
}
