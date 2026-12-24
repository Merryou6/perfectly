import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { clearStoredSession } from "../services/session-storage";
import type { Transport } from "../services/transport";
import { createFixtures, type MockAccount, type MockState } from "./fixtures";
import { makeDefaultMockChannels } from "./channel-defaults";
import { hashMockPassword } from "./password-hash";
import { browserMedia } from "./media-storage";
import { resetVoiceRemovals } from "./voice-signaling";
import { createMockTransport, type MockScenario } from "./transport";
import { createRequest } from "../services/transport";
import type { AuthSession, ChannelMessageAck, CustomField } from "@perfectly/contracts";

const stateKey = "perfectly_mock_data_v1";
const mediaScopeKey = "perfectly_mock_media_scope";
const mediaScope = sessionStorage.getItem(mediaScopeKey) ?? bytesToHex(randomBytes(16));
type LegacyField = Omit<CustomField, "editPermissions"> & { editableBy: "USER" | "ADMIN" };
type StoredInteractionRule = NonNullable<MockState["interactionRules"]>[number] & { rating?: unknown };
type StoredMockState = Omit<MockState, "accounts" | "customFields" | "interactionRules"> & {
  accounts: Array<MockAccount | { user: MockAccount["user"]; password: string }>;
  customFields?: Array<CustomField | LegacyField>;
  ratings?: unknown;
  interactionRules?: Record<number, StoredInteractionRule>;
};

async function readMockState(): Promise<MockState | undefined> {
  const stored = sessionStorage.getItem(stateKey);
  if (!stored) return;
  const state = JSON.parse(stored) as StoredMockState;
  let migrated = false;
  for (const key of ["pages", "cardGenerations"]) {
    if (Object.prototype.hasOwnProperty.call(state, key)) {
      Reflect.deleteProperty(state, key);
      migrated = true;
    }
  }
  if ("ratings" in state) {
    delete state.ratings;
    migrated = true;
  }
  for (const rule of Object.values(state.interactionRules ?? {})) {
    if ("rating" in rule) {
      delete rule.rating;
      migrated = true;
    }
  }
  const accounts = await Promise.all(state.accounts.map(async (account) => {
    if (!("password" in account)) return account;
    migrated = true;
    const { user, password } = account;
    return { user, passwordHash: await hashMockPassword(password) };
  }));
  const fallback = createFixtures();
  if (!state.channelGroups) {
    const defaults = state.communities.map(({ id }) => makeDefaultMockChannels(id, () => state.nextId++));
    state.channelGroups = defaults.flatMap(({ groups }) => groups);
    state.channels = defaults.flatMap(({ channels }) => channels);
    state.channelMessages = [];
    state.channelEvents = [];
    migrated = true;
  }
  const currentState = {
    ...state, accounts,
    channels: state.channels ?? fallback.channels,
    channelMessages: state.channelMessages ?? fallback.channelMessages,
    customFields: state.customFields?.map((field): CustomField => {
      if ("editPermissions" in field) return field;
      migrated = true;
      const { editableBy, ...definition } = field;
      const self = editableBy === "USER";
      return { ...definition, editPermissions: { self, admin: true, hook: self && definition.type === "NUMBER" } };
    }) ?? fallback.customFields,
    customFieldValues: state.customFieldValues ?? fallback.customFieldValues,
    leaderboards: state.leaderboards ?? fallback.leaderboards,
  };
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
    resetVoiceRemovals();
    clearStoredSession();
    window.location.replace("/");
  },
  async channelPeerMessage(channelId: number, username: "demo" | "momo", body: string) {
    const mock = await ready;
    let token = "";
    const call = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
    token = (await call<AuthSession>({
      path: "/auth/login", method: "POST", data: { username, password: "demo12345" },
    })).token;
    try {
      return await call<ChannelMessageAck>({
        path: `/channels/${channelId}/messages`, method: "POST", auth: true,
        data: { clientRequestId: bytesToHex(randomBytes(16)), body, attachments: [] },
      });
    } finally {
      await call({ path: "/auth/logout", method: "POST", auth: true });
    }
  },
};

declare global {
  interface Window {
    perfectlyMock?: typeof mockControls;
  }
}

window.perfectlyMock = mockControls;
