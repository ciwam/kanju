// Dev-only logger for the search → click → play chain.
//
// Logs are gated by the build-time env var VITE_KANJU_DEBUG, which is set to "1"
// only by `build.sh run` (development mode). In release builds (`./build.sh build`
// / `./build.sh deploy`) the variable is absent, so every call here is a no-op and
// the code is effectively dead — i.e. release prints no logs.
const DEBUG = import.meta.env.VITE_KANJU_DEBUG === "1";

export function isDebug() {
  return DEBUG;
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

export function logError(...args) {
  if (!DEBUG) return;
  console.error(`[${ts()}]`, ...args);
}

// High-resolution timestamp in ms for measuring durations in the browser.
export function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function fmtDur(ms) {
  return `${Math.round(ms)}ms`;
}
