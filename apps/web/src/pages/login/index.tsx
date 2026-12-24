import { useEffect, useRef, useState, type FormEvent } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { ArrowLeft, LoaderCircle, MessageSquare, UserRound } from "lucide-react";
import { PasswordField } from "@/components/PasswordField";
import { SessionState } from "@/components/SessionState";
import { authApi } from "@/services/api";
import { backOrHome, finishLogin } from "@/services/navigation";
import { readRememberedAccount, saveRememberedAccount } from "@/services/session-storage";
import { ApiError } from "@/services/transport";
import { useAuthStore } from "@/store/auth";
import { characterCount, isStrongPassword, PASSWORD_HINT, PASSWORD_LIMIT, USERNAME_LIMIT } from "@/utils/account";
import "./index.css";

export default function LoginPage() {
  const { params } = useRouter();
  const { token, user, setSession, sessionNotice } = useAuthStore();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [rememberedUsername] = useState(readRememberedAccount);
  const [username, setUsername] = useState(rememberedUsername);
  const [rememberAccount, setRememberAccount] = useState(Boolean(rememberedUsername));
  const [autoLogin, setAutoLogin] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordAttempt, setPasswordAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ field: "username" | "password" | "form"; message: string }>();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (error && !submitting) form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
  }, [error, submitting]);
  const submittingRef = useRef(false);
  const leavingRef = useRef(false);
  const registering = mode === "register";

  useEffect(() => {
    if (!user || leavingRef.current) return;
    leavingRef.current = true;
    finishLogin(params.returnTo);
  }, [user, params.returnTo]);

  const switchMode = (next: typeof mode) => {
    if (next === mode) return;
    setMode(next);
    setPassword("");
    setError(undefined);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current || useAuthStore.getState().token) return;
    const name = username.trim();
    const nameLength = characterCount(name);
    if (!name || !password) {
      setError(!name ? { field: "username", message: "请输入用户名" } : { field: "password", message: "请输入密码" });
      return;
    }
    if (nameLength > USERNAME_LIMIT || (registering && nameLength < 3)) {
      setError({ field: "username", message: registering ? "用户名长度需要在 3 到 32 个字符之间" : "用户名不能超过 32 个字符" });
      return;
    }
    if (registering && !isStrongPassword(password)) {
      setError({ field: "password", message: `密码需要 ${PASSWORD_HINT}` });
      return;
    }
    if (characterCount(password) > PASSWORD_LIMIT) {
      setError({ field: "password", message: "密码不能超过 72 个字符" });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(undefined);
    try {
      const credentials = { username: name, password };
      const result = await (registering
        ? authApi.register({ ...credentials, autoLogin: false })
        : authApi.login({ ...credentials, autoLogin }));
      if (!useAuthStore.getState().token) {
        if (!registering) saveRememberedAccount(rememberAccount ? result.user.username : "");
        setSession(result);
        void Taro.showToast({ title: registering ? "账号已创建" : "欢迎回来", icon: "none" });
      }
    } catch (err) {
      setError({
        field: err instanceof ApiError && err.statusCode === 409 && registering ? "username"
          : err instanceof ApiError && err.statusCode === 401 ? "password" : "form",
        message: err instanceof ApiError && err.statusCode === 429
          ? "操作过于频繁，请稍后重试"
          : err instanceof Error ? err.message : "提交失败，请稍后重试",
      });
    } finally {
      setPassword("");
      setPasswordAttempt((attempt) => attempt + 1);
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-topbar">
        <button type="button" className="icon-button raised-surface auth-back" onClick={backOrHome} disabled={submitting} aria-label="返回">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="auth-brand">
          <MessageSquare size={18} aria-hidden="true" />
          <span>Perfectly</span>
        </div>
      </div>

      <div className="auth-layout">
        <div className="auth-form-wrap">
          {token ? <SessionState allowSwitch /> : (
            <>
              <div className="auth-tabs" aria-label="账号操作">
                <button
                  type="button"
                  className={`auth-tab ${!registering ? "auth-tab--active" : ""}`}
                  aria-pressed={!registering}
                  disabled={submitting}
                  onClick={() => switchMode("login")}
                >
                  登录
                </button>
                <button
                  type="button"
                  className={`auth-tab ${registering ? "auth-tab--active" : ""}`}
                  aria-pressed={registering}
                  disabled={submitting}
                  onClick={() => switchMode("register")}
                >
                  注册
                </button>
              </div>

              <h1 className="auth-heading__title">{registering ? "创建账号" : "登录账号"}</h1>
              {sessionNotice ? <p className="muted auth-notice" role="status">{sessionNotice}</p> : null}
              <form ref={form} onSubmit={submit} onInput={() => setError(undefined)} aria-busy={submitting}>
                <fieldset className="auth-form" disabled={submitting}>
                  <div>
                    <label className="field-label" htmlFor="auth-username">用户名</label>
                    <div className="account-input-wrap">
                      <UserRound size={17} aria-hidden="true" />
                      <input
                        id="auth-username"
                        aria-invalid={error?.field === "username"}
                        aria-describedby={error?.field === "username" ? "auth-username-error" : undefined}
                        className="account-input"
                        value={username}
                        placeholder="输入用户名"
                        autoComplete="username"
                        onChange={(event) => setUsername(event.target.value)}
                      />
                    </div>
                    {error?.field === "username" ? <p className="form-error" id="auth-username-error" role="alert">{error.message}</p> : null}
                  </div>
                  <PasswordField
                    key={`${mode}-${passwordAttempt}`}
                    id="auth-password"
                    error={error?.field === "password" ? error.message : undefined}
                    label="密码"
                    value={password}
                    onChange={setPassword}
                    autoComplete={registering ? "new-password" : "current-password"}
                    placeholder={registering ? "设置密码" : "输入登录密码"}
                    hint={registering ? PASSWORD_HINT : undefined}
                  />
                  {!registering ? (
                    <div className="auth-session-options">
                      <label>
                        <input type="checkbox" checked={rememberAccount} onChange={(event) => {
                          setRememberAccount(event.target.checked);
                          if (!event.target.checked) setAutoLogin(false);
                        }} />
                        记住账号
                      </label>
                      <label>
                        <input type="checkbox" checked={autoLogin} onChange={(event) => {
                          setAutoLogin(event.target.checked);
                          if (event.target.checked) setRememberAccount(true);
                        }} />
                        自动登录
                      </label>
                    </div>
                  ) : null}
                  {error?.field === "form" ? <div className="form-error" role="alert">{error.message}</div> : null}
                  <button type="submit" className="primary-button auth-submit" disabled={submitting}>
                    {submitting ? <LoaderCircle className="spin" size={17} aria-hidden="true" /> : null}
                    {submitting ? "请稍候" : registering ? "创建账号" : "登录"}
                  </button>
                  {__MOCK_MODE__ && !registering ? (
                    <button
                      type="button"
                      className="text-button auth-demo"
                      onClick={() => { setUsername("demo"); setPassword("demo12345"); setError(undefined); }}
                    >
                      使用演示账号
                    </button>
                  ) : null}
                </fieldset>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
