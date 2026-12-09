import { Text, View } from "@tarojs/components";
import { LoaderCircle, RotateCcw } from "lucide-react";
import "./PageState.css";

type PageStateProps =
  | { kind: "loading"; message: string }
  | {
      kind: "empty" | "error";
      title: string;
      message?: string;
      retry?: () => void;
      action?: { label: string; run: () => void };
    };

export function PageState(props: PageStateProps) {
  if (props.kind === "loading") {
    return (
      <View className="page-state page-state--loading" role="status" aria-busy="true">
        <LoaderCircle className="spin" size={24} aria-hidden="true" />
        <Text className="page-state__copy">{props.message}</Text>
      </View>
    );
  }
  return (
    <View className="page-state" role={props.kind === "error" ? "alert" : "status"}>
      <Text className="page-state__title">{props.title}</Text>
      {props.message ? <Text className="page-state__copy">{props.message}</Text> : null}
      {props.retry ? (
        <button type="button" className="secondary-button" onClick={props.retry}>
          <RotateCcw size={16} aria-hidden="true" />
          重试
        </button>
      ) : null}
      {props.action ? (
        <button type="button" className="primary-button" onClick={props.action.run}>
          {props.action.label}
        </button>
      ) : null}
    </View>
  );
}
