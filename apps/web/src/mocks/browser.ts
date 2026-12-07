import { clearStoredSession } from "../services/session-storage";
import type { Transport } from "../services/transport";
import type { MockState } from "./fixtures";
import { createMockTransport } from "./transport";

const stateKey = "perfectly_mock_data_v1";
const stored = sessionStorage.getItem(stateKey);
const transport = createMockTransport({
  initialState: stored ? JSON.parse(stored) as MockState : undefined,
  onWrite: (state) => sessionStorage.setItem(stateKey, JSON.stringify(state)),
  onUnhandled: (error) => console.error(error.message),
});

export const sendMock: Transport = transport.send;

export const mockControls = {
  enqueue: transport.enqueue,
  reset() {
    transport.reset();
    sessionStorage.removeItem(stateKey);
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
