export function activityRemaining(until: string | null, now: number) {
  if (!until) return null;
  const seconds = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  if (!Number.isFinite(seconds)) return null;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return { seconds, label: `${days ? `${days} 天 ` : ""}${[hours, minutes, rest].map((part) => String(part).padStart(2, "0")).join(":")}` };
}


function waitForRetry(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export async function refreshAtBoundary<T>(
  refresh: () => Promise<T | null>,
  signal: AbortSignal,
  delays = [250, 1000, 2000],
): Promise<T | null> {
  for (const delay of delays) {
    await waitForRetry(delay, signal);
    if (signal.aborted) return null;
    try {
      const result = await refresh();
      if (signal.aborted) return null;
      if (result !== null) return result;
    } catch {
      // A brief loss of connectivity should not strand the countdown at zero.
    }
  }
  return null;
}
