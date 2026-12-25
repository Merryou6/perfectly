import { useMemo, useState } from "react";
import { View } from "@tarojs/components";
import { isAvatarUrl } from "@/utils/account";
import { profileImageUrl } from "@/utils/member-profile";
import { useMediaResource } from "./media/useMediaResource";
import "./Avatar.css";

interface AvatarProps {
  name: string;
  src?: string | null;
  fileId?: number | null;
  active?: boolean;
  size?: "small" | "medium" | "large";
}

// Curated GitHub-style Identicon foreground hues (vivid, readable, balanced on light & dark glass).
const IDENTICON_PALETTE = [
  "#2f6fed",
  "#1b8a78",
  "#7c4dff",
  "#d9534f",
  "#e07b24",
  "#2b9348",
  "#c23b7c",
  "#0f84b4",
  "#5a67d8",
  "#b85d19",
  "#0e9aa7",
  "#9b4dca",
];

function fnv1a(input: string, seed = 2166136261) {
  let hash = seed;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function buildIdenticon(seed: string) {
  const key = seed.trim().toLowerCase() || "perfectly";
  const h1 = fnv1a(key, 2166136261);
  const h2 = fnv1a(key + "#identicon", 0x9e3779b9);
  const color = IDENTICON_PALETTE[h1 % IDENTICON_PALETTE.length];

  // 5x5 horizontally symmetric matrix (columns 0, 1, 2 mirrored to 4, 3).
  const half: boolean[] = [];
  for (let i = 0; i < 15; i++) {
    const bit = ((i < 8 ? h1 >>> (i + 4) : h2 >>> (i - 8)) & 1) === 1;
    half.push(bit);
  }
  // Ensure visually balanced density (not empty, not a solid square).
  let filled = half.filter(Boolean).length;
  for (let i = 0; filled < 6 && i < 15; i++) {
    const idx = (h2 + i * 7) % 15;
    if (!half[idx]) {
      half[idx] = true;
      filled++;
    }
  }
  for (let i = 0; filled > 11 && i < 15; i++) {
    const idx = (h1 + i * 5) % 15;
    if (half[idx]) {
      half[idx] = false;
      filled--;
    }
  }

  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (!half[y * 3 + x]) continue;
      cells.push({ x: x + 1, y: y + 1 });
      if (x < 2) cells.push({ x: 5 - x, y: y + 1 });
    }
  }
  return { color, cells };
}

function Identicon({ seed }: { seed: string }) {
  const { color, cells } = useMemo(() => buildIdenticon(seed), [seed]);
  return (
    <svg
      className="avatar__identicon"
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect width="7" height="7" fill="#f2f4f8" />
      <g fill={color}>
        {cells.map(({ x, y }) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
        ))}
      </g>
    </svg>
  );
}

export function Avatar({ name, src, fileId, active = true, size = "medium" }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState("");
  const file = useMediaResource(fileId ?? undefined, "original", active, 0, true);
  const image = fileId ? file?.url : src && isAvatarUrl(src) ? profileImageUrl(src) : undefined;
  return (
    <View className={`avatar avatar--${size}`} aria-hidden="true">
      {image && image !== failedSrc ? (
        <img className="avatar__image" src={image} alt="" referrerPolicy="no-referrer" onError={() => setFailedSrc(image)} />
      ) : (
        <Identicon seed={name} />
      )}
    </View>
  );
}
