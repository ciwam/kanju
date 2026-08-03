import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./style.css";
import { logWarn } from "./utils/logger";

// 注册渐进式本地播放 Service Worker（边下边播所需的 HTTP Range 代理）。
// 仅在安全上下文（https 或 localhost）中生效；非安全上下文（如 http 局域网 IP）
// 下 SW 不可用，边下边播自动降级为"下完再播"，不影响其他功能。
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/kanju-sw.js")
      .catch((e) => logWarn("[SW] 注册失败，边下边播将降级为下完再播:", e));
  });
}

// Initialize theme
try {
  const saved = localStorage.getItem("theme");
  if (saved === "dark" || (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.dataset.theme = "dark";
  } else {
    document.documentElement.dataset.theme = "light";
  }
} catch {
  document.documentElement.dataset.theme = "light";
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
