import { useState } from "react";
import { Text, View } from "@tarojs/components";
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

export function Avatar({ name, src, fileId, active = true, size = "medium" }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState("");
  const file = useMediaResource(fileId ?? undefined, "original", active, 0, true);
  const image = fileId ? file?.url : src && isAvatarUrl(src) ? profileImageUrl(src) : undefined;
  const initial = Array.from(name.trim())[0]?.toUpperCase() || "P";
  return (
    <View className={`avatar avatar--${size}`} aria-hidden="true">
      {image && image !== failedSrc ? (
        <img className="avatar__image" src={image} alt="" referrerPolicy="no-referrer" onError={() => setFailedSrc(image)} />
      ) : <Text>{initial}</Text>}
    </View>
  );
}
