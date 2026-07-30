export function createHlsConfig() {
  let maxLevel = -1;
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      const downlink = conn.downlink || 10;
      const effectiveType = conn.effectiveType || "4g";
      if (effectiveType === "slow-2g" || effectiveType === "2g" || downlink < 0.5) {
        maxLevel = 0;
      } else if (effectiveType === "3g" || downlink < 2) {
        maxLevel = 2;
      }
      console.log(
        "[HLS] Network:",
        effectiveType,
        "downlink:",
        downlink + "Mbps",
        "maxLevel:",
        maxLevel
      );
    }
  } catch {}

  return {
    maxBufferLength: 5,
    maxMaxBufferLength: 10,
    backBufferLength: 15,
    backBufferLengthMax: 20,
    lowLatencyMode: true,
    enableWorker: true,
    enableSoftwareAES: false,
    startLevel: -1,
    maxAutoLevel: maxLevel,
    minAutoLevel: 0,

    nudgeOffset: 0.05,
    nudgeMaxRetry: 10,

    fragLoadingTimeOut: 15000,
    fragLoadingMaxRetry: 8,
    fragLoadingRetryDelay: 500,
    fragLoadingLoopThreshold: 3,

    manifestLoadingTimeOut: 8000,
    manifestLoadingMaxRetry: 5,
    manifestLoadingRetryDelay: 500,

    levelLoadingTimeOut: 12000,
    levelLoadingMaxRetry: 5,
    levelLoadingRetryDelay: 500,

    abrBandwidthEstimate: 500000,
    abrEwmaSlowLive: 5.0,
    abrEwmaFastLive: 2.0,
    abrEwmaSlowVoD: 5.0,
    abrEwmaFastVoD: 2.0,
    abrEwmaDefaultEstimate: 500000,
    abrDefaultStep: 0.5,
    abrMaxWithRealBitrate: true,

    stretchShortVideoTrack: true,
    appendErrorMaxRetry: 5,

    maxSeekHole: 2,
    liveSyncDurationCount: 3,
    liveMaxLatencyDurationCount: 6,

    testBandwidth: true,
  };
}

export function setupHlsErrorRecovery(hls, player) {
  let mediaErrorRetryCount = 0;
  let networkErrorRetryCount = 0;
  const MAX_MEDIA_RETRIES = 3;
  const MAX_NETWORK_RETRIES = 5;

  hls.on(Hls.Events.ERROR, (event, data) => {
    if (!data.fatal) return;

    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      networkErrorRetryCount++;
      if (networkErrorRetryCount <= MAX_NETWORK_RETRIES) {
        console.warn(
          `[HLS] Network error (${networkErrorRetryCount}/${MAX_NETWORK_RETRIES}), retrying...`
        );
        setTimeout(
          () => {
            if (hls.url) hls.startLoad();
          },
          Math.min(1000 * networkErrorRetryCount, 8000)
        );
      } else {
        console.error("[HLS] Max network retries reached, switching to iframe fallback");
        if (player?.video?.src) {
          hls.destroy();
        }
      }
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      mediaErrorRetryCount++;
      if (mediaErrorRetryCount <= MAX_MEDIA_RETRIES) {
        console.warn(
          `[HLS] Media error (${mediaErrorRetryCount}/${MAX_MEDIA_RETRIES}), recovering...`
        );
        try {
          hls.recoverMediaError();
        } catch (e) {
          console.warn("[HLS] recoverMediaError failed, trying swap codec");
          try {
            hls.swapAudioCodec();
            hls.recoverMediaError();
          } catch {
            mediaErrorRetryCount = MAX_MEDIA_RETRIES;
          }
        }
      } else {
        console.error("[HLS] Max media retries reached");
        hls.destroy();
      }
    } else {
      console.error("[HLS] Unrecoverable error:", data);
      hls.destroy();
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
  let lastStallTime = 0;

  const checkStall = () => {
    if (!video || video.paused || video.ended || video.readyState >= 4) {
      if (video && video.readyState >= 4) stallCount = 0;
      return;
    }

    const now = Date.now();
    if (video.currentTime === lastStallTime && video.readyState < 4) {
      if (now - lastStallTime > 3000) {
        stallCount++;
        console.warn(`[HLS] Stall detected (#${stallCount}), attempting recovery...`);
        if (stallCount <= 3) {
          try {
            video.currentTime += 0.1;
          } catch {}
        }
        if (stallCount > 2 && hls) {
          try {
            hls.recoverMediaError();
          } catch {}
        }
        lastStallTime = now;
      }
    } else {
      lastStallTime = now;
      stallCount = 0;
    }
  };

  const interval = setInterval(checkStall, 1000);
  return () => clearInterval(interval);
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
