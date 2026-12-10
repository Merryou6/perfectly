import { createHmac } from "node:crypto";

export interface VoiceIceConfig {
  servers: Array<{ urls: string; username?: string; credential?: string }>;
  expiresAt?: number;
}

/**
 * coturn TURN REST authentication. The shared secret stays server-side.
 * See https://github.com/coturn/coturn/blob/master/README.turnserver.
 */
export function issueVoiceIce(
  urls: string, secret: string | undefined, ttl: string | number | undefined,
  { userId, roomId }: { userId: number; roomId: number }, now = Date.now(),
): VoiceIceConfig {
  const timeout = Number(ttl);
  const lifetime = Number.isInteger(timeout) && timeout >= 60 && timeout <= 3600 ? timeout : 900;
  const expires = Math.floor(now / 1000) + lifetime;
  const uniqueUrls = [...new Set(urls.split(",").map((value) => value.trim()).filter(Boolean))];
  const servers: VoiceIceConfig["servers"] = [];
  let usesRelay = false;
  for (const url of uniqueUrls) {
    if (/^stuns?:/i.test(url)) servers.push({ urls: url });
    else if (/^turns?:/i.test(url) && secret?.trim() && Buffer.byteLength(secret) >= 32) {
      const username = `${expires}:${userId}.${roomId}`;
      const credential = createHmac("sha1", secret).update(username).digest("base64");
      servers.push({ urls: url, username, credential });
      usesRelay = true;
    }
  }
  return usesRelay ? { servers, expiresAt: expires * 1000 } : { servers };
}
