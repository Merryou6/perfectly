import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { clearStoredSession } from "../services/session-storage";
import type { Transport } from "../services/transport";
import type { MockAccount, MockState } from "./fixtures";
import { hashMockPassword } from "./password-hash";
import { browserMedia } from "./media-storage";
import { createMockTransport, type MockScenario } from "./transport";

const stateKey = "perfectly_mock_data_v1";
const mediaScopeKey = "perfectly_mock_media_scope";
const mediaScope = sessionStorage.getItem(mediaScopeKey) ?? bytesToHex(randomBytes(16));
type StoredMockState = Omit<MockState, "accounts"> & {
  accounts: Array<MockAccount | { user: MockAccount["user"]; password: string }>;
};

async function readMockState(): Promise<MockState | undefined> {
  const stored = sessionStorage.getItem(stateKey);
  if (!stored) return;
  const state = JSON.parse(stored) as StoredMockState;
  let migrated = false;
  const accounts = await Promise.all(state.accounts.map(async (account) => {
    if (!("password" in account)) return account;
    migrated = true;
    const { user, password } = account;
    return { user, passwordHash: await hashMockPassword(password) };
  }));
  const currentState = { ...state, accounts };
  if (migrated) sessionStorage.setItem(stateKey, JSON.stringify(currentState));
  return currentState;
}

const ready = readMockState().then((initialState) => createMockTransport({
  initialState,
  media: browserMedia(mediaScope),
  onWrite: (state) => {
    sessionStorage.setItem(stateKey, JSON.stringify(state));
    if (state.files) sessionStorage.setItem(mediaScopeKey, mediaScope);
  },
  onUnhandled: (error) => console.error(error.message),
}));

export const sendMock: Transport = async (options) => (await ready).send(options);

export const mockControls = {
  async enqueue(scenario: MockScenario) {
    (await ready).enqueue(scenario);
  },
  async reset() {
    await (await ready).reset();
    sessionStorage.removeItem(stateKey);
    sessionStorage.removeItem(mediaScopeKey);
    clearStoredSession();
    window.location.replace("/");
  },
};

declare global {
  interface Window {
    perfectlyMock?: typeof mockControls;
  }
}

window.perfectlyMock = mockControls;
