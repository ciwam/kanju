import { logInfo, logWarn, logError } from "./utils/logger";

export function createHlsConfig() {
  // 依据真实网络带宽给一个合理的 ABR 初始估计（仅作为起点，不硬性封顶码率，
  // 交由 hls.js 基于实测吞吐自适应，避免 navigator.connection 粗粒度误判）。
  let initialEstimate = 1000000; // 1 Mbps 起点
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      const downlink = conn.downlink || 0;
      if (downlink > 0) initialEstimate = Math.max(500000, Math.min(downlink * 1000000, 8000000));
      logInfo("[HLS] Network:", conn.effectiveType || "?", "downlink:", downlink + "Mbps", "initialEstimate:", initialEstimate);
    }
  } catch {}

  return {
    // ===== 关键：点播(VOD)模式，关闭低延迟直播模式 =====
    // 原先 lowLatencyMode:true + 极小缓冲是为直播调的，会导致点播时只缓冲几秒、
    // 播放头追上缓冲末尾即 stall→转圈→续播→再 stall 的循环。
    lowLatencyMode: false,
    enableWorker: true,
    enableSoftwareAES: false,

    // ===== 预缓冲：尽量多缓存后续片段，从根上减少中途反复加载 =====
    // 有效缓冲时长 = max(maxBufferLength 秒, 8*maxBufferSize/码率 秒)，
    // 因此想要"缓存数分钟"必须同时抬高秒数与字节上限。
    maxBufferLength: 120, // 常态向前预缓冲 120s（起播即预载 2 分钟）
    maxMaxBufferLength: 600, // 卡顿自适应时最多可放大到 600s（运行时按需再上调）
    // 字节上限：默认仅 60MB（≈96s@5Mbps），不足以缓存数分钟；抬到 300MB
    // 以支撑 ~5 分钟@≤8Mbps 的硬上限（高码率时按字节折算自动回收）。
    maxBufferSize: 300 * 1000 * 1000,
    backBufferLength: 30, // 保留 30s 后退缓冲，兼顾拖动且不浪费内存
    backBufferLengthMax: 40,

    // ===== ABR 自适应码率（基于实测带宽） =====
    startLevel: -1, // 自动起播
    capLevelToPlayerSize: false, // 不按播放器尺寸限制最高档
    abrEwmaDefaultEstimate: initialEstimate,
    abrBandwidthFactor: 0.95, // 选档时预留 5% 余量，降低过载概率
    abrBandwidthMinFactor: 0.7,
    abrEwmaSlowVoD: 3.0,
    abrEwmaFastVoD: 1.5,
    abrEwmaSlowLive: 3.0,
    abrEwmaFastLive: 1.5,
    abrMaxWithRealBitrate: true,
    abrDefaultStep: 0.5,
    // 卡顿时主动降一档（见 attachPlaybackEnhancements）
    maxStarvationDelay: 2, // 饥饿超过 2s 触发 ABR 降档更灵敏
    maxLoadingDelay: 4,

    // ===== 加载与重试策略 =====
    nudgeOffset: 0.1,
    nudgeMaxRetry: 6,

    fragLoadingTimeOut: 20000,
    fragLoadingMaxRetry: 10,
    fragLoadingRetryDelay: 500,
    fragLoadingLoopThreshold: 3,

    manifestLoadingTimeOut: 10000,
    manifestLoadingMaxRetry: 6,
    manifestLoadingRetryDelay: 500,

    levelLoadingTimeOut: 15000,
    levelLoadingMaxRetry: 6,
    levelLoadingRetryDelay: 500,

    stretchShortVideoTrack: true,
    appendErrorMaxRetry: 5,

    maxSeekHole: 2,

    testBandwidth: true,
  };
}

// proxyMediaURL 把上游媒体地址映射到同源路径式代理
// /api/proxy/m/<scheme>/<host>/<path>?<query>。
// 在线播放必须走代理：hls.js 用 XHR 跨域直连 CDN，而部分站源 CDN
// （如 vip.lzcdn2.com）不返回 Access-Control-Allow-Origin，浏览器直接
// 以 CORS 错误拒绝——「能搜到却播不了」。
// 用路径式（而非 ?url= 查询式）是关键：hls.js 对播放列表里的相对分片
// 引用按 new URL(rel, manifestUrl) 解析，路径式代理保持上游路径结构，
// 相对引用自然落回代理，无需改写播放列表内容。
export function proxyMediaURL(url) {
  // 已是同源代理地址（hls.js 把 m3u8 里的相对 KEY/分片引用按代理 URL
  // 解析成绝对地址后再交给 loader）：原样返回，绝不二次包装——二次包装
  // 会产生 /api/proxy/m/http/<本站>/api/proxy/m/... 的嵌套地址，后端解析
  // 出的目标是自己 → 404 → keyLoadError（AES key 加载失败，视频无法解密）。
  // 同源绝对 URL（http://host/api/proxy/m/...）与相对路径两种形态都要识别。
  if (url.startsWith("/api/proxy/m/")) return url;
  if (url.includes("/api/proxy/m/")) {
    try {
      const u = new URL(url);
      if (u.pathname.startsWith("/api/proxy/m/")) return u.pathname + u.search;
    } catch {
      /* 非 URL 形态，继续走常规包装 */
    }
  }
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return url;
  const path = `/api/proxy/m/${u.protocol.slice(0, -1)}/${u.host}${u.pathname}`;
  return u.search ? path + u.search : path;
}

/**
 * createProxyLoaderClass 返回包装了 hls.js 默认 XHR loader 的类：
 * 在 load() 入口把请求 URL 重写到同源代理，其余行为（重试/统计/abort）
 * 全部继承默认 loader。kanju:// 离线地址由 OfflinePlayer 的专用 loader
 * 处理，不经过这里。
 *
 * @param {class} DefaultLoader hls.js 的 Hls.DefaultConfig.loader
 */
export function createProxyLoaderClass(DefaultLoader) {
  return class ProxyLoader extends DefaultLoader {
    load(context, config, callbacks) {
      if (context && context.url && /^https?:\/\//i.test(context.url)) {
        context.url = proxyMediaURL(context.url);
      }
      super.load(context, config, callbacks);
    }
  };
}

// 注意：hls.js 是通过动态 import 加载的 ESM，不产生全局变量；此文件不可裸用
// `Hls.`，必须由调用方把 Hls 命名空间传进来（历史 bug：裸用导致
// ReferenceError: Hls is not defined，因 customType 曾未触发而长期未暴露）。
/**
 * @param {Function} onFatal 可选。重试耗尽/不可恢复错误、hls 即将 destroy 时
 *   回调 (reasonType: "network"|"media"|"other", details: string)。
 *   不传则维持旧行为（静默 destroy）。调用方必须借此结束转圈并提示用户，
 *   否则 video 停在无数据状态，缓冲遮罩永不解除（「一直在缓冲中」）。
 */
export function setupHlsErrorRecovery(Hls, hls, player, onFatal) {
  let mediaErrorRetryCount = 0;
  let networkErrorRetryCount = 0;
  let lastMediaRecoverAt = 0;
  const MAX_MEDIA_RETRIES = 3;
  const MAX_NETWORK_RETRIES = 5;

  const die = (reasonType, details) => {
    logError("[HLS] fatal:", reasonType, details);
    try {
      hls.destroy();
    } catch (e) {}
    onFatal?.(reasonType, details);
  };

  hls.on(Hls.Events.ERROR, (event, data) => {
    if (!data.fatal) return;

    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      networkErrorRetryCount++;
      if (networkErrorRetryCount <= MAX_NETWORK_RETRIES) {
        logWarn(
          `[HLS] Network error (${networkErrorRetryCount}/${MAX_NETWORK_RETRIES}), retrying...`
        );
        setTimeout(
          () => {
            if (hls.url) hls.startLoad();
          },
          Math.min(1000 * networkErrorRetryCount, 8000)
        );
      } else {
        die("network", data.details);
      }
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      mediaErrorRetryCount++;
      // 恢复节流（≥5s）：recoverMediaError 会重建 MSE SourceBuffer，
      // Android Chrome 在重建时对全屏 video 重新加载 = 自动退出全屏。
      // 网络差导致的 append 失败会连续报 MEDIA_ERROR，密集恢复只会
      // 制造「全屏→横屏」循环；间隔足够长才给 hls.js 时间自行恢复。
      const now = Date.now();
      if (mediaErrorRetryCount <= MAX_MEDIA_RETRIES && now - lastMediaRecoverAt >= 5000) {
        lastMediaRecoverAt = now;
        logWarn(
          `[HLS] Media error (${mediaErrorRetryCount}/${MAX_MEDIA_RETRIES}), recovering...`
        );
        try {
          hls.recoverMediaError();
        } catch (e) {
          logWarn("[HLS] recoverMediaError failed, trying swap codec");
          try {
            hls.swapAudioCodec();
            hls.recoverMediaError();
          } catch {
            mediaErrorRetryCount = MAX_MEDIA_RETRIES;
          }
        }
      } else if (mediaErrorRetryCount > MAX_MEDIA_RETRIES) {
        die("media", data.details);
      }
    } else {
      die("other", data.details);
    }
  });

  hls.on(Hls.Events.FRAG_LOADED, () => {
    networkErrorRetryCount = 0;
  });

  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    networkErrorRetryCount = 0;
    mediaErrorRetryCount = 0;
  });
}

export function setupStallRecovery(video, hls) {
  let stallCount = 0;
  // 上次采样到的播放头（秒）与采样时刻（ms）——两个时钟不可混用：若把
  // Date.now() 存进「播放头」槽位再与 video.currentTime（秒）比较，等值
  // 判定恒 false，整个停滞恢复状态机成为死代码（历史 bug）。
  let lastPosition = -1;
  let lastPositionAt = 0;
  let wasPaused = true;

  const checkStall = () => {
    if (!video || video.paused || video.ended || video.readyState >= 4) {
      if (video && video.readyState >= 4) stallCount = 0;
      // 暂停/就绪期间标记：恢复播放后不把暂停前的采样当作卡顿起点
      // （否则恢复瞬间缓冲未就绪会被误判为停滞 3 秒触发 seek，造成画面闪动）
      if (video && video.paused) {
        wasPaused = true;
        lastPosition = -1;
      }
      return;
    }

    const now = Date.now();
    const pos = video.currentTime;
    // 刚恢复播放：重置计时基准，给缓冲留出正常时间（不立即进入卡顿判定）
    if (wasPaused) {
      wasPaused = false;
      lastPosition = pos;
      lastPositionAt = now;
      stallCount = 0;
      return;
    }
    if (pos === lastPosition && video.readyState < 4) {
      if (now - lastPositionAt > 3000) {
        stallCount++;
        logWarn(`[HLS] Stall detected (#${stallCount}), attempting recovery...`);
        // 仅做轻量 seek 微调。绝不调 hls.recoverMediaError()——它重建
        // MSE SourceBuffer，网络差的长缓冲会反复触发，而 Android Chrome
        // 在 SourceBuffer 重建时会对全屏 video 重新加载 = 自动退出原生
        // 全屏，形成「全屏播放→横屏缓冲→全屏播放」循环。MSE 恢复只应
        // 由真实的 MEDIA_ERROR fatal 事件（setupHlsErrorRecovery）触发。
        if (stallCount <= 3) {
          try {
            video.currentTime += 0.1;
          } catch {}
        }
        lastPosition = video.currentTime;
        lastPositionAt = now;
      }
    } else {
      lastPosition = pos;
      lastPositionAt = now;
      stallCount = 0;
    }
  };

  const interval = setInterval(checkStall, 1000);
  return () => clearInterval(interval);
}

/**
 * 播放增强：自适应缓冲/码率 + 平滑的缓冲状态上报。
 *
 * 解决点播"播放几十秒/一两分钟后转圈→续播→再转圈"的循环：
 *  1) 频繁卡顿时动态放大缓冲阈值（多预缓存后续片段）并降一档码率减轻带宽压力；
 *  2) 连续流畅后不再强行收缩（高缓冲有益），ABR 自动回升画质；
 *  3) 转圈做防抖：仅当真实停滞超过阈值才标记为 buffering，避免轻微重缓冲闪转圈；
 *  4) 通过 onChange 周期性上报播放进度、缓冲进度、当前码率、实测带宽，供 UI 可视化。
 *
 * @returns 清理函数（移除全部监听）。
 */
export function attachPlaybackEnhancements({ Hls, hls, video, onChange }) {
  if (!hls || !video || typeof onChange !== "function") return () => {};

  const cleanupFns = [];
  const baseMaxBuf = hls.config.maxBufferLength || 30;
  const baseMaxMaxBuf = hls.config.maxMaxBufferLength || 60;

  // ---- 1. 自适应：卡顿→放大缓冲；流畅→放行 ABR 升档 ----
  // 移动端浏览器在 video 暂停/恢复时常发 stalled/waiting（非真实卡顿），
  // 一律忽略暂停态事件，否则：暂停时黑罩+转圈误现、恢复播放瞬间消失
  // （表现为「闪一下」）。
  //
  // 注意：这里**不做事件驱动的降码率**。换档会 flush 部分缓冲，网络差
  // 缓冲期换档 = 主动制造缓冲清空，Android Chrome 对缓冲完全清空的
  // 全屏 video 会自动退出原生全屏——「全屏播放→横屏缓冲」反复切换的
  // 直接来源。降码率交给 hls.js 的 ABR：它基于实测分片速率估计带宽，
  // 缓冲时自动降档且不洗已缓冲数据。
  const onStallAdaptive = () => {
    if (video.paused) return;
    // 放大预缓冲阈值，宁可多占内存也要缓存更多后续片段，切断反复加载循环
    // 目标上限抬到 300s / 600s，配合 maxBufferSize(300MB) 实际可缓存约 3~5 分钟
    hls.config.maxBufferLength = Math.min((hls.config.maxBufferLength || baseMaxBuf) + 10, 300);
    hls.config.maxMaxBufferLength = Math.min((hls.config.maxMaxBufferLength || baseMaxMaxBuf) + 20, 600);
  };
  const onSmoothAdaptive = () => {};
  video.addEventListener("waiting", onStallAdaptive);
  video.addEventListener("playing", onSmoothAdaptive);
  cleanupFns.push(() => {
    video.removeEventListener("waiting", onStallAdaptive);
    video.removeEventListener("playing", onSmoothAdaptive);
  });

  // ---- 2. 实测带宽（基于分片加载耗时与大小） ----
  let bwAvg = 0; // Mbps
  const onFragLoaded = (_e, data) => {
    const s = data?.frag?.stats;
    if (s && s.loading?.duration && s.total) {
      const mbps = (s.total * 8) / (s.loading.duration / 1000) / 1e6;
      if (mbps > 0 && isFinite(mbps)) bwAvg = bwAvg ? bwAvg * 0.7 + mbps * 0.3 : mbps;
    }
  };
  hls.on(Hls.Events.FRAG_LOADED, onFragLoaded);
  cleanupFns.push(() => hls.off(Hls.Events.FRAG_LOADED, onFragLoaded));

  // ---- 3. 平滑缓冲状态（防抖转圈）+ 进度/缓冲/码率上报 ----
  let buffering = false;
  let stallTimer = null;
  let lastEmit = 0;
  let rafId = null;

  const getBufferedEnd = () => {
    if (!video.buffered || video.buffered.length === 0) return 0;
    const ct = video.currentTime || 0;
    for (let i = 0; i < video.buffered.length; i++) {
      if (ct >= video.buffered.start(i) && ct <= video.buffered.end(i)) {
        return video.buffered.end(i);
      }
    }
    return video.buffered.end(video.buffered.length - 1);
  };

  const emit = (force) => {
    const now = Date.now();
    if (!force && now - lastEmit < 150) return;
    lastEmit = now;
    const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const bufferedEnd = getBufferedEnd();
    const ct = video.currentTime || 0;
    onChange({
      buffering,
      currentTime: ct,
      duration: dur,
      bufferedEnd,
      bufferedAhead: Math.max(0, bufferedEnd - ct),
      level: hls.currentLevel,
      autoLevel: hls.autoLevelEnabled,
      levels: (hls.levels || []).map((l, i) => ({
        index: i,
        height: l.height || 0,
        bitrate: l.bitrate || 0,
      })),
      bandwidth: Math.round(bwAvg * 1000), // kbps
      // 供 UI 调用以手动覆盖/恢复自动码率（level=-1 为自动）
      setQuality: (lvl) => {
        try {
          hls.currentLevel = lvl; // -1 恢复自动
        } catch {}
      },
    });
  };

  const showBuffering = () => {
    if (buffering) return;
    buffering = true;
    emit(true);
  };
  const hideBuffering = () => {
    buffering = false;
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    emit(true);
  };
  // 停滞达 600ms 才显示转圈，过滤掉几十毫秒的瞬时重缓冲，避免闪转圈。
  // 暂停态的 waiting/stalled 直接忽略：移动端暂停/恢复时常误发这些事件，
  // 否则黑罩会盖上整个暂停期间、恢复播放瞬间消失（「闪一下」）。
  const onWait = () => {
    if (video.paused) return;
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(showBuffering, 600);
  };
  const onPlay = () => hideBuffering();
  const onCanPlay = () => {
    if (!video.paused) hideBuffering();
  };
  const onStalled = () => onWait();

  video.addEventListener("waiting", onWait);
  video.addEventListener("playing", onPlay);
  video.addEventListener("canplay", onCanPlay);
  video.addEventListener("stalled", onStalled);
  // timeupdate 的监听器必须是具名函数——原实现用匿名箭头函数注册，
  // cleanup 却试图移除 emit（不同引用），监听器永远移不掉（泄漏累积，
  // 每次重建播放器都多挂一个）。
  const onTimeUpdate = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      emit(false);
    });
  };
  video.addEventListener("timeupdate", onTimeUpdate);
  // 匿名箭头注册、清理却移除 emit（不同引用）→ removeEventListener 永不
  // 生效，每次重建播放器泄漏一个监听器。必须具名注册、同名移除。
  const onProgress = () => emit(false);
  video.addEventListener("progress", onProgress);
  cleanupFns.push(() => {
    video.removeEventListener("waiting", onWait);
    video.removeEventListener("playing", onPlay);
    video.removeEventListener("canplay", onCanPlay);
    video.removeEventListener("stalled", onStalled);
    video.removeEventListener("timeupdate", onTimeUpdate);
    video.removeEventListener("progress", onProgress);
    if (stallTimer) clearTimeout(stallTimer);
    if (rafId) cancelAnimationFrame(rafId);
  });

  emit(true);
  return () => cleanupFns.forEach((fn) => fn());
}

export function optimizeVideoElement(video) {
  if (!video) return;
  video.preload = "metadata";
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.setAttribute("x5-video-player-type", "h5");
  video.setAttribute("x5-video-player-fullscreen", "true");
  video.setAttribute("x5-video-orientation", "portraint");
  try {
    video.setPointerCapture = video.setPointerCapture || (() => {});
  } catch {}
}
