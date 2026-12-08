import { create } from "zustand";
import type { ChangePasswordInput, User } from "@perfectly/contracts";
import { authApi } from "../services/api";
import { ApiError } from "../services/transport";
import {
  clearStoredSession, getSessionToken, onSessionInvalidated, onSharedSessionChanged, writeSession,
} from "../services/session-storage";

interface AuthState {
  token: string;
  user: User | null;
  loading: boolean;
  restoreError: string;
  sessionNotice: string;
  signingOut: boolean;
  setSession: (token: string, user: User) => void;
  clearSession: () => void;
  restoreSession: () => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  signOut: () => Promise<void>;
}

let restoringToken: string | undefined;
let changingPasswordFor: { token: string; invalidated: boolean } | undefined;
const emptySession = { token: "", user: null, loading: false, restoreError: "", signingOut: false };
const initialToken = getSessionToken();

export const useAuthStore = create<AuthState>((set, get) => ({
  ...emptySession,
  token: initialToken,
  loading: Boolean(initialToken),
  sessionNotice: "",
  setSession: (token, user) => {
    writeSession(token, user);
    set({ ...emptySession, token, user, sessionNotice: "" });
  },
  clearSession: () => {
    clearStoredSession();
    set({ ...emptySession, sessionNotice: "" });
  },
  restoreSession: async () => {
    const { token } = get();
    if (!token || restoringToken === token) return;
    restoringToken = token;
    set({ loading: true, restoreError: "" });
    try {
      const user = await authApi.me();
      if (token === get().token) get().setSession(token, user);
    } catch (err) {
      if (token === get().token) {
        set({
          loading: false,
          restoreError: err instanceof Error ? err.message : "无法恢复登录状态，请重试",
        });
      }
    } finally {
      if (restoringToken === token) restoringToken = undefined;
    }
  },
  changePassword: async (input) => {
    const { token, signingOut } = get();
    if (!token || signingOut || changingPasswordFor?.token === token) return;
    const pending = { token, invalidated: false };
    changingPasswordFor = pending;
    try {
      const session = await authApi.changePassword(input);
      if (token === get().token) get().setSession(session.token, session.user);
    } finally {
      if (changingPasswordFor === pending) changingPasswordFor = undefined;
      if (pending.invalidated && token === get().token) expireCurrentSession(token);
    }
  },
  signOut: async () => {
    const { token, signingOut } = get();
    if (!token || signingOut) return;
    set({ signingOut: true });
    try {
      await authApi.logout();
    } catch (err) {
      if (!(err instanceof ApiError && err.statusCode === 401)) throw err;
    } finally {
      if (token === get().token) get().clearSession();
    }
  },
}));

function expireCurrentSession(token: string) {
  const session = useAuthStore.getState();
  if (token !== session.token || token !== getSessionToken()) return;
  clearStoredSession();
  useAuthStore.setState({
    ...emptySession,
    sessionNotice: session.signingOut ? "" : "登录已过期，请重新登录",
  });
}

onSessionInvalidated((token) => {
  // A password change can revoke this token before its replacement reaches the browser.
  if (changingPasswordFor?.token === token) {
    changingPasswordFor.invalidated = true;
    return;
  }
  expireCurrentSession(token);
});

onSharedSessionChanged((token) => {
  useAuthStore.setState({ ...emptySession, token, loading: Boolean(token), sessionNotice: "" });
  if (token) void useAuthStore.getState().restoreSession();
});
