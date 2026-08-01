function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function qualityLabel(lvl) {
  if (!lvl) return "自动";
  if (lvl.height) return `${lvl.height}p`;
  if (lvl.bitrate) return `${Math.round(lvl.bitrate / 1000)}k`;
  return `档位${lvl.index + 1}`;
}

/**
 * 播放增强遮罩：平滑转圈 + 播放/缓冲进度可视化 + 码率切换。
 * 仅作信息展示与交互，pointer-events 默认穿透，避免遮挡 DPlayer 原生控件；
 * 仅码率选择器可交互。
 */
export default function BufferingOverlay({ state }) {
  if (!state) return null;
  const {
    buffering,
    currentTime,
    duration,
    bufferedAhead,
    level,
    levels = [],
    autoLevel,
    bandwidth = 0,
    setQuality,
  } = state;

  const bufferedPct = duration > 0 ? Math.min(100, (bufferedAhead / duration) * 100) : 0;
  const currentLvl = level >= 0 && levels[level] ? levels[level] : null;
  const hasMulti = levels.length > 1;

  return (
    <div className={"play-enhance" + (buffering ? " is-buffering" : "")}>
      {/* 缓冲进度条（展示已向前缓存多少） */}
      <div className="play-enhance-bufferbar" title="已缓冲进度">
        <div className="play-enhance-bufferfill" style={{ width: bufferedPct + "%" }} />
      </div>

      {/* 平滑转圈（停滞 600ms 以上才出现） */}
      {buffering && (
        <div className="play-enhance-spinner">
          <div className="spinner-ring" />
          <div className="play-enhance-text">缓冲中…</div>
        </div>
      )}

      {/* 底部信息条：播放进度 / 已缓冲 / 带宽 / 码率切换 */}
      <div className="play-enhance-stats">
        <span className="enh-stat">
          {fmtTime(currentTime)} / {fmtTime(duration)}
        </span>
        <span className="enh-stat">已缓冲 {fmtTime(bufferedAhead)}</span>
        {bandwidth > 0 && <span className="enh-stat">{bandwidth} kbps</span>}
        {hasMulti && (
          <label className="enh-quality">
            画质
            <select
              value={autoLevel === false && currentLvl ? String(level) : "auto"}
              onChange={(e) => {
                const v = e.target.value;
                if (setQuality) setQuality(v === "auto" ? -1 : Number(v));
              }}
            >
              <option value="auto">自动{autoLevel ? "" : `（${qualityLabel(currentLvl)}）`}</option>
              {levels.map((l) => (
                <option key={l.index} value={String(l.index)}>
                  {qualityLabel(l)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
