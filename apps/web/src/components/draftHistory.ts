// Register before Taro creates its hash router. Window-level listeners for
// popstate run in registration order even when capture is requested.
let guard: ((event: PopStateEvent) => void) | undefined;
const skippedHashes = new Set<string>();
if (typeof window !== "undefined" && !window.navigation) {
  window.addEventListener("popstate", (event) => guard?.(event), true);
  window.addEventListener("hashchange", (event) => {
    if (skippedHashes.delete(event.newURL)) event.stopImmediatePropagation();
  }, true);
}

export function guardHashHistory(leave: (proceed: () => void) => Promise<void>, leaving: { current: boolean }) {
  const origin = history.state?.idx;
  if (!Number.isSafeInteger(origin)) return;
  let pending = 0;
  const pop = (event: PopStateEvent) => {
    const index = event.state?.idx;
    if (leaving.current || !Number.isSafeInteger(index)) return;
    const delta = index - origin;
    if (!delta && !pending) return;
    event.stopImmediatePropagation();
    // Both hash changes can arrive after the return trip. Neither belongs to
    // the router or to the dialog's normal hashchange dismissal handler.
    skippedHashes.add(location.href);
    if (delta) {
      pending = delta;
      history.go(-delta);
      return;
    }
    const requested = pending;
    pending = 0;
    void leave(() => history.go(requested));
  };
  guard = pop;
  return () => {
    if (guard === pop) {
      guard = undefined;
      skippedHashes.clear();
    }
  };
}
