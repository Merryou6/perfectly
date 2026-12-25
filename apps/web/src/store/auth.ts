import { create } from "zustand";
import type { AuthSession, ChangePasswordInput, User } from "@perfectly/contracts";
import { authApi } from "../services/api";
import { getBrowserSession, rememberAccess } from "../services/request";
import { ApiError } from "../services/transport";
import {
  clearStoredSession, getBrowserSessionId, getSessionKey, onSessionInvalidated, onSharedSessionChanged, writeSession,
} from "../services/session-storage";

interface AuthState {
  token: string;
  user: User | null;
  loading: boolean;
  restoreError: string;
  sessionNotice: string;
  signingOut: boolean;
  setSession: (session: AuthSession) => void;
  setUser: (user: User) => void;
  clearSession: () => void;
  restoreSession: () => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  signOut: () => Promise<void>;
}

let restoringToken: string | undefined;
let changingPasswordFor: { token: string; invalidated: boolean } | undefined;
const emptySession = { token: "", user: null, loading: false, restoreError: "", signingOut: false };
const initialToken = getSessionKey();

export const useAuthStore = create<AuthState>((set, get) => ({
  ...emptySession,
  token: initialToken,
  loading: Boolean(initialToken),
  sessionNotice: "",
  setSession: (session) => {
    rememberAccess(session);
    writeSession(session);
    set({ ...emptySession, token: getSessionKey(), user: session.user, sessionNotice: "" });
  },
  setUser: (user) => {
    set({ user });
  },
  clearSession: () => {
    clearStoredSession();
    rememberAccess();
    set({ ...emptySession, sessionNotice: "" });
  },
  restoreSession: async () => {
    const { token, user } = get();
    if (!token || user || restoringToken === token) return;
    restoringToken = token;
    set({ loading: true, restoreError: "" });
    try {
      const sessionId = getBrowserSessionId();
      const restoredUser = sessionId ? (await getBrowserSession(sessionId)).user : await authApi.me();
      if (token === get().token) set({ user: restoredUser, loading: false, restoreError: "" });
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
      if (token === get().token) get().setSession(session);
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
      const sessionId = getBrowserSessionId();
      await authApi.logout(sessionId ? { sessionId } : undefined);
    } catch (err) {
      if (!(err instanceof ApiError && err.statusCode === 401)) throw err;
    } finally {
      if (token === get().token) get().clearSession();
    }
  },
}));

export async function resumeSession() {
  const state = useAuthStore.getState();
  if (!state.user) {
    await state.restoreSession();
    return;
  }
  const sessionId = getBrowserSessionId();
  if (!sessionId || state.signingOut) return;
  try {
    await getBrowserSession(sessionId);
  } catch {
    // Unauthorized responses invalidate the session; transient failures can retry on the next request.
  }
}

function expireCurrentSession(token: string) {
  const session = useAuthStore.getState();
  if (token !== session.token || token !== getSessionKey()) return;
  clearStoredSession();
  rememberAccess();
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
  rememberAccess();
  useAuthStore.setState({ ...emptySession, token, loading: Boolean(token), sessionNotice: "" });
  if (token) void useAuthStore.getState().restoreSession();
});
