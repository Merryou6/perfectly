import { useState } from "react";
import { Text, View } from "@tarojs/components";
import { isAvatarUrl } from "@/utils/account";
import "./Avatar.css";

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: "small" | "medium" | "large";
}

export function Avatar({ name, src, size = "medium" }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState("");
  const initial = Array.from(name.trim())[0]?.toUpperCase() || "P";
  return (
    <View className={`avatar avatar--${size}`} aria-hidden="true">
      {src && src !== failedSrc && isAvatarUrl(src) ? (
        <img className="avatar__image" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
      ) : <Text>{initial}</Text>}
    </View>
  );
}
