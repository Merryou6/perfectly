import { create } from "zustand";
import type { User } from "@perfectly/contracts";
import { authApi } from "../services/api";
import {
  clearStoredSession, onSessionInvalidated, readSession, writeSession,
} from "../services/session-storage";

interface AuthState {
  token: string;
  user: User | null;
  loading: boolean;
  setSession: (token: string, user: User) => void;
  clearSession: () => void;
  restoreSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...readSession(),
  loading: false,
  setSession: (token, user) => {
    writeSession(token, user);
    set({ token, user, loading: false });
  },
  clearSession: () => {
    clearStoredSession();
    set({ token: "", user: null, loading: false });
  },
  restoreSession: async () => {
    const { token, loading } = get();
    if (!token || loading) return;
    set({ loading: true });
    try {
      const user = await authApi.me();
      if (token === get().token) get().setSession(token, user);
    } catch {
      if (token === get().token) get().clearSession();
    }
  },
}));

onSessionInvalidated(() => useAuthStore.setState({ token: "", user: null, loading: false }));
