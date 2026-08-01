// 调试日志门控：仅 ./build.sh run（VITE_KANJU_DEBUG=1）开启，release 构建被 DCE 抹除、无任何输出。
const DEBUG = import.meta.env.VITE_KANJU_DEBUG === "1";

export function isDebug() {
  return DEBUG;
}

// genTraceID 生成请求级 trace id（部分调试日志用于串联前后端）。仅调试期使用。
export function genTraceID() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function ts() {
  // ISO timestamp with millis, e.g. 2026-07-30T17:44:07.123Z
  return new Date().toISOString();
}

export function logInfo(...args) {
  if (!DEBUG) return;
  console.log(`[${ts()}]`, ...args);
}

export function logWarn(...args) {
  if (!DEBUG) return;
  console.warn(`[${ts()}]`, ...args);
}

// logError 始终输出，用于捕获真实的错误/异常（封面/接口加载失败等）。
export function logError(...args) {
  console.error(...args);
}

// High-resolution timestamp in ms for measuring durations in the browser.
export function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function fmtDur(ms) {
  return `${Math.round(ms)}ms`;
}
