import { useRef, useCallback } from "react";
import { logInfo, logWarn, logError } from "../utils/logger";
import { installMobileTapGesture } from "../utils/playerGesture";
import { installFullscreenFallback } from "../utils/fullscreenFallback";
import { useOrientationFullscreen } from "./useOrientationFullscreen";
import {
  createHlsConfig,
  setupHlsErrorRecovery,
  setupStallRecovery,
  attachPlaybackEnhancements,
  optimizeVideoElement,
  createProxyLoaderClass,
} from "../hlsConfig";

/**
 * useDPlayer 封装 DPlayer + hls.js 的完整生命周期：
 * 动态 import、container 绑定、customType 定制（原生 HLS 回退、hls.js 接管、
 * 12s manifest watchdog）、错误恢复、stall 恢复、播放增强（缓冲/码率自适应/
 * 缓冲状态上报），以及统一的 teardown（hls + dplayer + 各 cleanup）。
 *
 * 用法：
 *   const { init, destroy, dpRef } = useDPlayer({ containerRef, onState });
 *   init(url, type, { startPos, onReady });   // onReady(dp) 在实例创建后同步回调
 *   destroy();                                 // 卸载/切换时调用
 *
 * 页面专属接线（进度保存、全屏事件、iframe 降级等）通过 onReady 回调挂接，
 * 由调用方持有 dp 实例完成，保持与重构前一致的行为。
 */
export default function useDPlayer({ containerRef, onState, onFatal }) {
  const dpRef = useRef(null);
  const cleanupRef = useRef(null);
  const gestureCleanupRef = useRef(null);
  const fsFallbackCleanupRef = useRef(null);
  // init 序号：动态 import 的 .then 可能晚于 teardown/下一次 init resolve，
  // 旧 promise 在已卸载容器上创建播放器会覆盖 dpRef.current 且旧实例永不被
  // destroy（慢网首载/快速切集窗口内的实例泄漏）。序号不匹配即丢弃。
  const initSeqRef = useRef(0);

  function teardown() {
    // 序号同步递增：在飞的动态 import .then 若晚于本次 teardown resolve，
    // stale() 必须判真——否则组件卸载（destroy 而非再次 init）后，旧 promise
    // 仍在已脱离 DOM 的容器上构建播放器，实例永久泄漏并后台持续拉流。
    initSeqRef.current++;
    // 移除移动端双击手势的捕获监听
    if (gestureCleanupRef.current) {
      try {
        gestureCleanupRef.current();
      } catch (e) {}
      gestureCleanupRef.current = null;
    }
    // 移除全屏按钮回退监听
    if (fsFallbackCleanupRef.current) {
      try {
        fsFallbackCleanupRef.current();
      } catch (e) {}
      fsFallbackCleanupRef.current = null;
    }
    if (cleanupRef.current) {
      try {
        cleanupRef.current();
      } catch (e) {}
      cleanupRef.current = null;
    }
    if (dpRef.current) {
      try {
        dpRef.current.destroy();
      } catch (e) {}
      dpRef.current = null;
    }
    // 复位缓冲状态（切换选集/卸载后不再显示旧转圈状态）
    try {
      onState?.(null);
    } catch (e) {}
  }

  // useCallback 稳定引用：init/destroy 可安全进入调用方 useEffect 依赖，
  // 且不会因每次渲染重建导致播放器被反复销毁重建。
  const destroy = useCallback(() => {
    teardown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // init(url, type) 异步创建播放器（动态 import）。onReady 在实例创建后
  // 同步回调（此时 dpRef.current 已就绪），供调用方挂接页面专属事件。
  const init = useCallback((url, type, { startPos = 0, onReady } = {}) => {
    const container = containerRef.current;
    if (!container) return;
    teardown();
    const seq = ++initSeqRef.current;
    const stale = () => seq !== initSeqRef.current;
    container.replaceChildren();

    // 移动端统一手势（见 utils/playerGesture.js）：双击任意处=播放/暂停，
    // 单击=控制栏显隐。覆盖 DPlayer 的原生单击行为（其画面中底部 50x50
    // 透明按钮点击即播放切换，无配置可关闭）。
    gestureCleanupRef.current = installMobileTapGesture(container, () => dpRef.current);
    // 全屏按钮回退：原生 requestFullscreen 被拒（iPhone Safari / 受限环境）
    // 时回退 CSS web 全屏，避免「点全屏没反应」。
    fsFallbackCleanupRef.current = installFullscreenFallback(container, () => dpRef.current);

    import("dplayer")
      .then(({ default: DPlayer }) => {
        if (stale()) return; // 已 teardown/重新 init：丢弃旧 promise
        if (type === "m3u8" || url.includes(".m3u8")) {
          import("hls.js")
            .then(({ default: Hls }) => {
              if (stale()) return; // 同上，内层 import 也要复查
              const hlsConfig = createHlsConfig();
              // 播放流量走同源代理：部分站源 CDN 不返回 CORS 头，浏览器
              // XHR 跨域直连直接被拒（manifestLoadError「能搜到却播不了」）。
              hlsConfig.loader = createProxyLoaderClass(Hls.DefaultConfig.loader);
              const useNative = !Hls.isSupported();

              // setup 被两处调用：DPlayer 的 video.customType 回调（标准路径）、
              // 以及构造后的手动兜底（部分 DPlayer 版本不触发该回调，见 OfflinePlayer
              // 的历史处理）。attached 守卫保证只接管一次。
              let attached = false;
              const setup = function (video, player) {
                    if (attached) return;
                    attached = true;
                    optimizeVideoElement(video);

                    if (useNative) {
                      // Safari / iOS can play HLS natively.
                      video.src = url;
                      video.play().catch(() => {});
                      return;
                    }

                    // DPlayer pre-sets <video src="...m3u8">; clear it so hls.js
                    // fully owns the element via MSE (Chrome can't play HLS
                    // natively and would otherwise error/stall on the native load).
                    try {
                      video.removeAttribute("src");
                    } catch (e) {}
                    if (video.load) {
                      try {
                        video.load();
                      } catch (e) {}
                    }

                    const hls = new Hls(hlsConfig);
                    hls.loadSource(url);
                    hls.attachMedia(video);

                    let manifestResolved = false;
                    // 本实例的 onFatal 包装：watchdog/错误上抛前检查 stale——
                    // 用户已切下一集时旧实例的错误会写入新集的 fatalMsg，
                    // 错误遮罩盖住刚起播的播放器（「明明在播却提示换源」）。
                    const fatalIfCurrent = (reasonType, details) => {
                      if (stale()) return;
                      onFatal?.(reasonType, details);
                    };
                    const watchdog = setTimeout(() => {
                      if (!manifestResolved && !stale()) {
                        // 12s 内 manifest 未解析完成。不能回退 video.src=url：
                        // 本路径仅在 !useNative（Chrome/Android 不能原生播
                        // HLS）下存在，m3u8 直接喂 video 必然黑屏且无错误
                        // 上抛。按不可恢复错误处理，交给页面层提示换源。
                        logWarn("[HLS] MANIFEST not parsed within 12s — giving up");
                        try {
                          hls.destroy();
                        } catch (e) {}
                        fatalIfCurrent("network", "manifest timeout");
                      }
                    }, 12000);

                    hls.on(Hls.Events.MANIFEST_PARSED, () => {
                      manifestResolved = true;
                      clearTimeout(watchdog);
                      logInfo("[HLS] MANIFEST_PARSED");
                      video.play().catch(() => {});
                    });

                    hls.on(Hls.Events.ERROR, (event, data) => {
                      logError("[HLS] ERROR:", data?.type, data?.details, data?.fatal);
                      if (data?.fatal && data?.type !== Hls.ErrorTypes.NETWORK_ERROR && data?.type !== Hls.ErrorTypes.MEDIA_ERROR) {
                        try {
                          hls.destroy();
                        } catch (e) {}
                        // 不可恢复（其它类型 fatal）：destroy 后 video 停在无数据
                        // 状态，转圈永不解除，必须上抛让页面层提示。
                        fatalIfCurrent("other", data?.details);
                      }
                    });

                    hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
                      logInfo("[HLS] Level switched:", data.level, data.auto);
                    });

                    setupHlsErrorRecovery(Hls, hls, player, fatalIfCurrent);
                    const stallCleanup = setupStallRecovery(video, hls);
                    const enhanceCleanup = attachPlaybackEnhancements({
                      Hls,
                      hls,
                      video,
                      onChange: onState,
                    });
                    cleanupRef.current = () => {
                      clearTimeout(watchdog);
                      try {
                        stallCleanup();
                      } catch (e) {}
                      try {
                        enhanceCleanup();
                      } catch (e) {}
                      try {
                        hls.destroy();
                      } catch (e) {}
                    };
              };

              dpRef.current = new DPlayer({
                container,
                // customType 必须挂在 video 下（DPlayer 内部读 options.video.customType）；
                // 放在顶层会导致回调静默不触发 —— 表现为 video.src 直接指向 m3u8，
                // Chrome 不支持原生 HLS，立即以 MEDIA_ERR_SRC_NOT_SUPPORTED(4) 失败
                // （即「视频加载失败」）。url 传空避免 DPlayer 抢先写入 m3u8。
                video: {
                  url: useNative ? url : "",
                  type: "customHls",
                  customType: { customHls: setup },
                },
                autoplay: true,
              });
              // 兜底：若 DPlayer 未调用 video.customType（历史踩坑），手动接管。
              if (!attached && dpRef.current.video) {
                logWarn("[HLS] video.customType 未触发，改为手动 attachMedia 接管");
                setup(dpRef.current.video, dpRef.current);
              }
              if (startPos > 0 && dpRef.current.video) {
                dpRef.current.video.currentTime = startPos;
              }
              onReady?.(dpRef.current);
            })
            .catch((e) => {
              if (stale()) return;
              logError("Failed to load hls.js:", e);
              // 静默失败会让播放区域永久空白且无提示——直接在容器里
              // 给出可见错误（动态 import 失败多为网络/构建问题）。
              container.replaceChildren(
                Object.assign(document.createElement("div"), {
                  className: "player-empty",
                  textContent: "播放器资源加载失败，请刷新重试",
                })
              );
            });
          return;
        }

        dpRef.current = new DPlayer({
          container,
          video: { url, type: "auto" },
          autoplay: true,
        });
        if (startPos > 0 && dpRef.current.video) {
          dpRef.current.video.currentTime = startPos;
        }
        onReady?.(dpRef.current);
      })
      .catch((e) => {
        if (stale()) return;
        logError("Failed to load DPlayer:", e);
        container.replaceChildren(
          Object.assign(document.createElement("div"), {
            className: "player-empty",
            textContent: "播放器资源加载失败，请刷新重试",
          })
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 移动端横屏自动 CSS 全屏（iPhone 无原生 container 全屏，系统播放器
  // 会接管导致自建控制栏/手势/锁失效）
  useOrientationFullscreen(dpRef);

  return { init, destroy, dpRef };
}
