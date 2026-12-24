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

// 禁止双指缩放（pinch zoom）：与 style.css 的 touch-action: pan-x pan-y 互为双保险。
// iOS 与 Android Chrome 均忽略 viewport 的 user-scalable=no / maximum-scale，
// 因此需要两套手段：
//   1) touch-action: pan-x pan-y（标准方案，Safari 13+ / Android Chrome 生效）
//   2) gesturestart / gesturechange preventDefault（Safari 专有非标准事件，
//      覆盖对 touch-action 支持不完整的旧版 Safari）
// 注意必须 passive: false，否则 preventDefault 会被忽略。
for (const evt of ["gesturestart", "gesturechange"]) {
  document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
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

// 液态玻璃主题开关（与亮/暗主题正交，可叠加）：设置页可切换，持久化在
// localStorage("glass")；无记录时默认开启（用户显式关闭过才关闭）。
try {
  const savedGlass = localStorage.getItem("glass");
  if (savedGlass === "on" || savedGlass === null) {
    document.documentElement.dataset.glass = "on";
  }
} catch {
  document.documentElement.dataset.glass = "on";
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
