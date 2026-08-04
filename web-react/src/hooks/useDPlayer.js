import { useRef, useCallback } from "react";
import { logInfo, logWarn, logError } from "../utils/logger";
import {
  createHlsConfig,
  setupHlsErrorRecovery,
  setupStallRecovery,
  attachPlaybackEnhancements,
  optimizeVideoElement,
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
export default function useDPlayer({ containerRef, onState }) {
  const dpRef = useRef(null);
  const cleanupRef = useRef(null);

  function teardown() {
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
    container.replaceChildren();

    import("dplayer")
      .then(({ default: DPlayer }) => {
        if (type === "m3u8" || url.includes(".m3u8")) {
          import("hls.js")
            .then(({ default: Hls }) => {
              const hlsConfig = createHlsConfig();
              const useNative = !Hls.isSupported();

              dpRef.current = new DPlayer({
                container,
                video: { url, type: "customHls" },
                customType: {
                  customHls: function (video, player) {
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
                    const watchdog = setTimeout(() => {
                      if (!manifestResolved) {
                        logWarn("[HLS] MANIFEST not parsed within 12s — trying native fallback");
                        try {
                          hls.destroy();
                          video.src = url;
                          if (video.load) video.load();
                        } catch (e) {}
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
                          video.src = url;
                          if (video.load) video.load();
                        } catch (e) {}
                      }
                    });

                    hls.on(Hls.Events.FRAG_BUFFERED, () => {
                      if (video.buffered.length > 0) {
                        const end = video.buffered.end(video.buffered.length - 1);
                        const current = video.currentTime;
                        if (end - current > 15) {
                          try {
                            video.buffered.start(0);
                          } catch {}
                        }
                      }
                    });

                    hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
                      logInfo("[HLS] Level switched:", data.level, data.auto);
                    });

                    setupHlsErrorRecovery(hls, player);
                    const stallCleanup = setupStallRecovery(video, hls);
                    const enhanceCleanup = attachPlaybackEnhancements({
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
                  },
                },
                autoplay: true,
              });
              if (startPos > 0 && dpRef.current.video) {
                dpRef.current.video.currentTime = startPos;
              }
              onReady?.(dpRef.current);
            })
            .catch((e) => logError("Failed to load hls.js:", e));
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
      .catch((e) => logError("Failed to load DPlayer:", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { init, destroy, dpRef };
}
