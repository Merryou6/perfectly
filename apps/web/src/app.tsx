import { useEffect, type PropsWithChildren } from "react";
import "./app.css";

function App({ children }: PropsWithChildren) {
  useEffect(() => {
    void import("./store/auth").then(({ useAuthStore }) => useAuthStore.getState().restoreSession());
  }, []);
  if (__MOCK_MODE__) {
    return (
      <>
        <div className="mock-mode-banner">模拟模式</div>
        {children}
      </>
    );
  }
  return children;
}

export default App;
