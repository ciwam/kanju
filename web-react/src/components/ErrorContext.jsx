import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { setOnErrorCallback } from "../api";

const ErrorContext = createContext(null);

export function useError() {
  return useContext(ErrorContext);
}

// 服务器连接失败时的顶部横幅。与旧版"整页错误页"不同：页面内容保留，
// 一次偶发的接口超时（如慢站源、豆瓣风控）不再打黑整个页面。
// 横幅可手动关闭（clearError），也可重试（重新加载页面）。
function ServerErrorBanner({ onRetry, onDismiss }) {
  return (
    <div className="server-banner" role="alert">
      <span className="server-banner-text">无法连接到服务器，请检查后端服务是否启动</span>
      <button type="button" className="server-banner-btn" onClick={onRetry}>
        重试
      </button>
      <button
        type="button"
        className="server-banner-close"
        onClick={onDismiss}
        aria-label="关闭提示"
      >
        ×
      </button>
    </div>
  );
}

export function ErrorProvider({ children }) {
  const [serverError, setServerError] = useState(false);

  const triggerError = useCallback(() => {
    setServerError(true);
  }, []);

  const clearError = useCallback(() => {
    setServerError(false);
  }, []);

  const retry = useCallback(() => {
    setServerError(false);
    window.location.reload();
  }, []);

  useEffect(() => {
    setOnErrorCallback(triggerError);
    return () => setOnErrorCallback(null);
  }, [triggerError]);

  return (
    <ErrorContext.Provider value={{ triggerError, clearError }}>
      {serverError && <ServerErrorBanner onRetry={retry} onDismiss={clearError} />}
      {children}
    </ErrorContext.Provider>
  );
}
