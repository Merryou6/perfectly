import { PageState } from "./PageState";
import { useAuthStore } from "@/store/auth";

export function SessionState({ allowSwitch = false }: { allowSwitch?: boolean }) {
  const { loading, restoreError, restoreSession, clearSession } = useAuthStore();
  if (loading) return <PageState kind="loading" message="正在恢复登录状态" />;
  if (!restoreError) return null;

  return (
    <PageState
      kind="error"
      title="暂时无法恢复登录状态"
      message={restoreError}
      retry={restoreSession}
      action={allowSwitch ? { label: "重新登录", run: clearSession } : undefined}
    />
  );
}
