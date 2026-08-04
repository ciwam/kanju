import { createContext, useContext, useState, useCallback, useRef } from "react";

const ToastContext = createContext(null);

export function useToast() {
  return useContext(ToastContext);
}

// 全局轻提示：顶部右侧滑入，3 秒自动消失（复用 Settings 页既有的 .toast 样式）。
// 用法：const toast = useToast(); toast("已收藏");
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState("");
  const timerRef = useRef(null);

  const show = useCallback((message) => {
    setMsg(message);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setMsg(""), 3000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {msg && (
        <div className="toast" role="status">
          <span>{msg}</span>
        </div>
      )}
    </ToastContext.Provider>
  );
}
