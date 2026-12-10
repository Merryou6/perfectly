import type { PropsWithChildren } from "react";
import { View } from "@tarojs/components";

export function PageFrame({ className = "", children }: PropsWithChildren<{ className?: string }>) {
  return <View className={`page-frame ${className}`}>{children}</View>;
}
