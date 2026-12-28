import { useEffect, type PropsWithChildren } from "react";
import { LiquidGlassHost } from "./components/LiquidGlassHost";
import "./components/draftHistory";
import "./app.css";
import "./components/DropdownSelect.css";
import "./components/special-posts/PollDeadlinePicker.css";

function App({ children }: PropsWithChildren) {
  useEffect(() => {
    const restore = () => {
      void import("./store/auth").then(({ resumeSession }) => resumeSession());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") restore();
    };
    restore();
    window.addEventListener("online", restore);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", restore);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  if (__MOCK_MODE__) {
    return (
      <>
        <LiquidGlassHost />
        <div className="mock-mode-banner">模拟模式</div>
        {children}
      </>
    );
  }
  return (
    <>
      <LiquidGlassHost />
      {children}
    </>
  );
}

export default App;
