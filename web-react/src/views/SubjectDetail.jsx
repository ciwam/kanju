import { useState, useEffect, useRef, useMemo } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { logInfo, logWarn, logError } from "../utils/logger";
import { VideoIcon, ErrorIcon, PlayIcon, HeartIcon, DownloadIcon } from "../components/icons";
import { coverURL } from "../utils/cover";
import { downloadEpisodes, downloadEpisode, resumeDownload } from "../utils/downloadManager";
import { getDownload, deleteDownload } from "../utils/offlineDb";
import { useToast } from "../components/ToastContext";
import OfflinePlayer from "../components/OfflinePlayer";
import BufferingOverlay from "../components/BufferingOverlay";
import MobileFullscreenLock from "../components/MobileFullscreenLock";
import useDPlayer from "../hooks/useDPlayer";
import { useNetworkGuard } from "../components/NetworkGuard";
import { mainTitleOf } from "../utils/mainTitle";

/**
 * 解码 HTML 实体（如 &amp; &nbsp; &mdash;）为对应字符。
 * 使用 DOMParser 而非正则表达式，避免删除实体而非解码导致内容缺失。
 */
function decodeHtmlEntities(str) {
  if (!str) return "";
  try {
    const doc = new DOMParser().parseFromString(str, "text/html");
    return doc.documentElement.textContent || "";
  } catch {
    return str;
  }
}

// 按线路名(渠道名)合并频道：同名渠道合并其选集(按 URL 去重)。
// 用于消除一次搜索返回多个模糊匹配时，同名线路被重复堆叠进同一站源盒子的问题。
function mergeEpisodesByUrl(episodes) {
  const seen = new Set();
  const out = [];
  for (const ep of episodes || []) {
    if (ep && ep.url && !seen.has(ep.url)) {
      seen.add(ep.url);
      out.push(ep);
    }
  }
  return out;
}

function mergeChannelsByName(channels) {
  const byName = new Map();
  for (const ch of channels || []) {
    const key = (ch.name || "").trim() || "__unnamed__";
    const existing = byName.get(key);
    if (!existing) {
      // 复制一份，避免直接改动上游返回的频道对象
      byName.set(key, {
        name: ch.name || "",
        episodes: mergeEpisodesByUrl(ch.episodes || []),
        _sourceName: ch._sourceName,
      });
    } else {
      // 同名渠道：按 URL 合并选集，保留原有顺序与首个 _sourceName
      const seen = new Set(existing.episodes.map((e) => e.url));
      for (const ep of ch.episodes || []) {
        if (ep && ep.url && !seen.has(ep.url)) {
          existing.episodes.push(ep);
          seen.add(ep.url);
        }
      }
    }
  }
  return Array.from(byName.values());
}

// playQualityScore 是「智能排序」的排序依据 —— 越能保证「播放不卡顿」的
// 站源得分越高：
//   1) 首选「速度余量」= 实测吞吐(Kbps) / 媒体声明码率(Kbps)。余量 > 1 表示
//      带宽足以跟上码率，不会持续缓冲；这是最贴近「卡不卡」的判据。
//   2) 拿不到码率时退化为绝对吞吐（按 Kbps 归一化到同一量级）。
//   3) 无任何指标的源（iframe 类型或探测失败）返回 -1，排在所有有指标者之后。
function playQualityScore(entry) {
  const speedKbps = entry.speedKbps || 0;
  const bitrateKbps = entry.bitrateKbps || 0;
  if (speedKbps <= 0) return -1;
  const throughputKbps = speedKbps * 8;
  if (bitrateKbps > 0) return throughputKbps / bitrateKbps;
  return throughputKbps / 2000; // 无码率信息：以 2Mbps 为基准折算
}

// formatSpeed 把实测吞吐格式化成便于阅读的标签。
function formatSpeed(speedKbps) {
  if (!speedKbps || speedKbps <= 0) return "";
  return speedKbps >= 1024
    ? `${(speedKbps / 1024).toFixed(1)} MB/s`
    : `${Math.round(speedKbps)} KB/s`;
}

export default function SubjectDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [data, setData] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isFavorited, setIsFavorited] = useState(false);
  const [coverSrc, setCoverSrc] = useState("");
  const [sourceEntries, setSourceEntries] = useState([]); // 渐进展示：按到达顺序的站源盒子
  const [streamStarted, setStreamStarted] = useState(false);
  // 本次搜索的站源总数（meta 事件）：用于流结束后判断是否有源结果丢失。
  const [totalSourceCount, setTotalSourceCount] = useState(0);
  const [streamDone, setStreamDone] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  // 搜索成功但播放/下载链接失效、已被后端自动过滤的站源计数
  const [filteredCount, setFilteredCount] = useState(0);
  const [playerUrl, setPlayerUrl] = useState("");
  const [playerLoading, setPlayerLoading] = useState(false);
  const [isIframe, setIsIframe] = useState(false);
  // isIframe 的镜像 ref：loadPlayer（非 hook 闭包）里判断上一播放形态用，
  // state 读到的是本渲染的旧值。
  const isIframeRef = useRef(false);
  useEffect(() => { isIframeRef.current = isIframe; }, [isIframe]);
  const [activeEp, setActiveEp] = useState(null);
  const [showPlayer, setShowPlayer] = useState(false);
  const [pendingPlayerInit, setPendingPlayerInit] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // 站源排序：default = 与设置页站源配置顺序(serial_number)一致；smart = 当前到达顺序(智能排序)
  const [sortMode, setSortMode] = useState("default");
  const [sourceOrder, setSourceOrder] = useState([]); // 站源名称按配置顺序排列

  const cover = searchParams.get("cover") || "";
  const pendingEpUrl = searchParams.get("epUrl") || "";
  // 历史页深链续播位置（History.jsx play() 传 position=<秒>）。此前该参数
  // 无人读取——续播永远从 0 开始（跨文件断链：生产端与消费端未对齐）。
  const pendingPosition = parseFloat(searchParams.get("position")) || 0;
  // 历史深链的精准定位参数：上次播放的站源/线路/集名/集序号。epUrl 是上游
  // 临时地址可能失效，按「站源+线路+集名」匹配才是稳定键（epUrl 仅兜底）。
  const pendingSourceName = searchParams.get("srcName") || "";
  const pendingChannelName = searchParams.get("chanName") || "";
  const pendingEpisodeTitle = searchParams.get("epTitle") || "";
  const pendingEpisodeIndex = parseInt(searchParams.get("epIdx")) || 0;
  // 深链续播一次性守卫：SSE 流式搜索期间每次新站源到达都会派生新的
  // detailData 对象，effect 随之重跑；无守卫时起播逻辑反复执行——播放器
  // 被反复 destroy/重建、重复 seek 回历史位置、用户手动切换的模式被重置，
  // 且 loadPlayer 每次写入 position:0 的脏历史记录。
  const deepLinkResumeDoneRef = useRef(false);
  // 离线播放器的实时进度镜像：边下边播→在线切换时作为起播位置（原实现
  // 只同步在线播放器的进度，切回在线永远从 0 或深链旧起点开始）。
  const offlinePosRef = useRef(0);
  // 站源模式（豆瓣风控降级搜索）：无豆瓣 id，直接按站源详情 URL 渲染选集
  const isSourceMode = id === "source";
  const sourceUrl = searchParams.get("sourceUrl") || "";
  const sourceName = searchParams.get("sourceName") || "";
  const sourceTitle = searchParams.get("sourceTitle") || "";
  const firstEpisodeRef = useRef(null); // 锁定首次有效的首集，防止 SSE 流到达时持续漂移
  const fsCleanupRef = useRef(null);
  const containerRef = useRef(null);
  const esRef = useRef(null);
  // 本次搜索已收到结果的站源名集合：EventSource 断线自动重连后后端会
  // 重放整个流，该集合保证同一源不被重复处理（幂等）。
  const seenSourcesRef = useRef(new Set());
  const [playState, setPlayState] = useState(null);
  const [fatalMsg, setFatalMsg] = useState("");
  const { ensurePlayable } = useNetworkGuard();
  const { init: initDPlayer, destroy: destroyDPlayer, dpRef: detailDpRef } = useDPlayer({
    containerRef,
    onState: setPlayState,
    // hls 重试耗尽/不可恢复错误：结束缓冲转圈，显示明确提示（历史续播的
    // 旧选集 URL 失效时，旧实现静默 destroy，表现为「一直在缓冲中」）。
    onFatal: (reasonType, details) => {
      setFatalMsg(
        reasonType === "network"
          ? "播放源连接失败（该集链接可能已失效），请换一集或其他播放源"
          : `播放出错：${details || "未知错误"}，请换一集或其他播放源`
      );
    },
  });
  const detailAbortRef = useRef(null);
  // 选集切换序号：getPlayUrl 响应乱序防护——快速连点两个选集时，慢的
  // 旧响应可能在新响应之后到达并覆盖播放器状态，导致播放的是上一个选集。
  const loadPlayerSeqRef = useRef(0);
  const currentEpRef = useRef(null); // 当前正在播放的选集（供进度保存使用）
  const progressTimerRef = useRef(null); // 内联播放器周期保存进度的定时器
  // 播放模式：online（默认，实时拉上游）/ progressive（边下边播，播放本地缓存）
  const [playMode, setPlayMode] = useState("online");
  // progressive 渲染代数：playEpisode 在 progressive 下切集时 currentLocRef
  // （ref）与 setPlayMode（同值）都不触发 OfflinePlayer 更新，用递增 seq 作
  // key 强制卸载重建，旧集画面才不会继续播。
  const [locSeq, setLocSeq] = useState(0);
  // playMode 镜像 ref：switchToProgressive 等非 hook 闭包里读最新值（state
  // 在闭包里是旧渲染快照）。必须声明在 playMode state 之后——此前放在
  // state 声明之前导致 minified 后 TDZ（Cannot access before initialization），
  // 详情页一渲染即崩（白屏报错）。
  const playModeRef = useRef("online");
  useEffect(() => { playModeRef.current = playMode; }, [playMode]);
  const [defaultMode, setDefaultMode] = useState("online"); // 后台配置的默认播放方式
  const [defaultModeLoaded, setDefaultModeLoaded] = useState(false); // defaultMode 是否已从后端取回
  const defaultModeRef = useRef("online"); // 始终反映最新 defaultMode，避免 playEpisode 读到初始值
  const defaultModeLoadedRef = useRef(false); // 同步标记，供 playEpisode 等待取回
  useEffect(() => { defaultModeRef.current = defaultMode; }, [defaultMode]);
  // [调试] 跟踪 playMode 状态变化，确认最终落在 online 还是 progressive
  useEffect(() => {
    logInfo("[PlayMode] playMode 状态变为", playMode, "（showPlayer=", showPlayer, "isIframe=", isIframe, "）");
  }, [playMode]);
  const currentLocRef = useRef(null); // { ep, sourceName, channelName, did }
  const currentStartPosRef = useRef(0); // 切换模式时续播位置
  // 播放完成后自动删除已下载选集（仅边下边播生效），默认关闭。
  const autoDeleteRef = useRef(false);
  useEffect(() => {
    (async () => {
      try {
        const r = await api.getAutoDeletePlayed();
        if (r && r.isSuccess && typeof r.data.enabled === "boolean") {
          autoDeleteRef.current = r.data.enabled;
        }
      } catch (e) {}
    })();
  }, []);
  // 选集播放完毕：若开启自动删除且为边下边播，仅清理该选集的本地下载。
  async function handleEpisodeEnded(downloadId) {
    if (playMode !== "progressive" || !downloadId) return;
    if (!autoDeleteRef.current) return;
    try {
      await deleteDownload(downloadId);
      logInfo("[auto-delete] 播放完成，已删除本地边下边播选集:", downloadId);
    } catch (e) {
      logError("[auto-delete] 删除本地选集失败:", e);
    }
  }

  const firstEpisode = firstEpisodeRef.current;
  // displayIntro: 使用 DOMParser 解码 HTML 实体（而非删除），避免破折号等内容丢失
  const displayIntro = decodeHtmlEntities(data?.intro || detailData?.intro || "").trim();
  // 展示标题：豆瓣详情接口的 title 常为「中文名 + 空格 + 外文原名」拼接
  // （韩/日/英剧），详情页只展示中文主名（见 utils/mainTitle.js）。
  const displayTitle = mainTitleOf(data?.title || "");

  // 站源展示顺序：
  //   default —— 按设置页配置顺序(serial_number)重排；
  //   smart   —— 按播放网络质量从好到坏：质量评分（速度余量）降序，评分
  //              相同时按 TTFB（起播延迟）升序；无指标者排在最后并保持
  //              到达顺序（稳定性排序，避免每次重排抖动）。
  const orderedEntries = useMemo(() => {
    if (sortMode === "default" && sourceOrder.length > 0) {
      const idx = new Map();
      sourceOrder.forEach((n, i) => idx.set(n, i));
      const miss = Number.MAX_SAFE_INTEGER;
      return [...sourceEntries].sort((a, b) => {
        const ia = idx.has(a.sourceName) ? idx.get(a.sourceName) : miss;
        const ib = idx.has(b.sourceName) ? idx.get(b.sourceName) : miss;
        return ia - ib;
      });
    }
    if (sortMode === "smart") {
      return sourceEntries
        .map((entry, i) => ({ entry, i, score: playQualityScore(entry) }))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          const ta = a.entry.ttfbMs || Number.MAX_SAFE_INTEGER;
          const tb = b.entry.ttfbMs || Number.MAX_SAFE_INTEGER;
          if (ta !== tb) return ta - tb;
          return a.i - b.i;
        })
        .map((x) => x.entry);
    }
    return sourceEntries;
  }, [sourceEntries, sortMode, sourceOrder]);

  useEffect(() => {
    if (!id) {
      setError("参数错误");
      setLoading(false);
      return;
    }
    if (cover) setCoverSrc(coverURL(cover));
    setSortMode("default");
    loadSourceOrder();
    if (isSourceMode) {
      loadSourceDetail();
    } else {
      loadSubject();
    }
  }, [id]);

  // 站源模式加载：直接调 /api/detail 解析该站源详情，渲染选集。
  // sourceName 为空（旧版收藏未存站源名）时后端按全部站源合并返回。
  async function loadSourceDetail() {
    if (!sourceUrl) {
      setError("缺少站源参数");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getDetail(sourceUrl, sourceName, sourceTitle);
      if (res.isSuccess && res.channels?.length) {
        // sourceName 为空时后端合并了多个源：每路 channel 自带 _sourceName
        const channels = res.channels.map((c) => ({
          ...c,
          _sourceName: c._sourceName || sourceName,
        }));
        // 展示名：有站源名用站源名，否则用第一个 channel 的源名
        const displaySource = sourceName || channels[0]?._sourceName || "";
        setData({ title: sourceTitle, cover: res.cover || "", url: sourceUrl });
        if (res.cover && !cover) setCoverSrc(coverURL(res.cover));
        setStreamStarted(true);
        setSourceEntries([{ id: "source-" + Date.now(), sourceName: displaySource, status: "ready", channels, cover: res.cover || "", intro: res.intro || "" }]);
        setStreamDone(true);
      } else {
        setError("该站源暂无可用选集");
      }
    } catch (e) {
      logError("[Detail] loadSourceDetail error:", e);
      setError("加载站源详情失败");
    }
    setLoading(false);
  }

  // 拉取后台配置的默认播放方式（online / progressive）。
  useEffect(() => {
    let cancelled = false;
    logInfo("[PlayMode] 开始拉取默认播放方式 GET /api/settings/defaultPlayMode");
    api
      .getDefaultPlayMode()
      .then((res) => {
        logInfo("[PlayMode] GET 响应:", JSON.stringify(res));
        if (cancelled) return;
        if (res.isSuccess && (res.data.mode === "progressive" || res.data.mode === "online")) {
          defaultModeRef.current = res.data.mode; // 同步写 ref，确保 playEpisode 立即可用最新值
          setDefaultMode(res.data.mode);
          logInfo("[PlayMode] 已写入 defaultModeRef.current=", res.data.mode);
        } else {
          logWarn("[PlayMode] GET 未返回有效 mode（isSuccess/非法值），ref 保持原值=", defaultModeRef.current);
        }
      })
      .catch((e) => {
        logError("[PlayMode] GET 异常:", e && e.message, e);
      })
      .finally(() => {
        if (cancelled) return;
        defaultModeLoadedRef.current = true;
        setDefaultModeLoaded(true);
        logInfo("[PlayMode] defaultModeLoadedRef=true（无论成功失败都已置位）");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // 必须等 defaultMode 取回后再自动起播，否则会误用初始值 "online"
    if (!defaultModeLoaded) return;
    if (!detailData?.channels?.length) return;
    if (deepLinkResumeDoneRef.current) return; // 只起播一次
    // 必须携带任一历史定位参数才进入深链续播（普通从首页点进来无参数，
    // 不应自动起播）
    if (!pendingEpUrl && !pendingEpisodeTitle) return;
    // 历史深链精准定位：站源+线路+集名优先，epUrl 兜底
    const loc = findResumeLocation();
    if (loc) {
      deepLinkResumeDoneRef.current = true;
      setShowPlayer(true);
      // 历史深链续播：把 History 传来的 position 作为起播位置
      playEpisode(loc.ep, loc.sourceName, loc.channelName, pendingPosition);
    }
    // pending* 是 URL 参数（页面生命周期内不变），无需进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailData, defaultModeLoaded]);

  // 由已就绪的站源盒子派生统一的 detailData，供海报首集 / 简介 / 待播集复用
  useEffect(() => {
    const ready = sourceEntries.filter((e) => e.status === "ready");
    const allChannels = [];
    let cover = "";
    let intro = "";
    for (const e of ready) {
      for (const ch of e.channels) allChannels.push(ch);
      if (!cover && e.cover) cover = e.cover;
      if (!intro && e.intro) intro = e.intro;
    }
    if (allChannels.length) {
      logInfo(
        "[Detail][EPISODES-AGG] totalChannels=",
        allChannels.length,
        "byChannel=",
        allChannels.map((c) => `${c.name || "?"}:${(c.episodes || []).length}`).join(", ")
      );
    }
    // 首集锁定：仅当 firstEpisodeRef 尚未设置时更新，防止 SSE 到达时持续漂移
    if (!firstEpisodeRef.current && allChannels[0]?.episodes?.[0]) {
      firstEpisodeRef.current = allChannels[0].episodes[0];
    }
    setDetailData({ isSuccess: allChannels.length > 0, channels: allChannels, cover, intro });
  }, [sourceEntries]);

  // 可用性检查汇总日志：流结束后统计真正展示的可用站源数与被过滤的失效站源数。
  useEffect(() => {
    if (!streamDone) return;
    const shown = sourceEntries.filter((e) => e.status === "ready").length;
    const errored = sourceEntries.filter((e) => e.status === "error").length;
    const empty = sourceEntries.filter((e) => e.status === "empty").length;
    logInfo(
      "[Detail][AVAIL] 可用性检查完成: 展示可用站源=",
      shown,
      "过滤失效站源=",
      filteredCount,
      "源错误=",
      errored,
      "无结果=",
      empty
    );
  }, [streamDone, sourceEntries, filteredCount]);

  // 卸载 / 切换影片时关闭 SSE 并取消未完成的详情请求
  useEffect(() => {
    return () => {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      if (detailAbortRef.current) detailAbortRef.current.abort();
    };
  }, []);

  async function loadSubject() {
    setLoading(true);
    logInfo("[Detail] loadSubject id=", id, "cover=", cover);
    try {
      const res = await api.getDoubanSubject(id, cover);
      logInfo("[Detail] getDoubanSubject response:", res);
      if (res.isSuccess && res.data) {
        logInfo("[Detail] subject title=", res.data.title, "url=", res.data.url);
        setData(res.data);
        if (res.data.cover && !cover) {
          setCoverSrc(coverURL(res.data.cover));
        }
        setLoading(false);
        checkFavorite(res.data.url);
        searchSources(res.data.title);
      } else {
        logWarn("[Detail] getDoubanSubject failed:", res.errorMsg);
        setError(res.errorMsg || "获取详情失败");
        setLoading(false);
        return;
      }
    } catch (e) {
      logError("[Detail] getDoubanSubject error:", e);
      setError("网络错误");
      setLoading(false);
      return;
    }
  }

  async function checkFavorite(detailUrl) {
    logInfo("[Detail] checkFavorite detailUrl=", detailUrl);
    try {
      const favRes = await api.getFavorites();
      logInfo("[Detail] getFavorites response:", favRes);
      if (favRes.isSuccess && favRes.data) {
        const matched = favRes.data.some((f) => f.detailUrl === detailUrl);
        logInfo("[Detail] isFavorited=", matched);
        setIsFavorited(matched);
      }
    } catch (e) {
      logError("[Detail] checkFavorite error:", e);
    }
  }

  // 读取设置页中的站源配置顺序(serial_number)，供「默认排序」使用
  async function loadSourceOrder() {
    try {
      const res = await api.getSources();
      if (res && res.isSuccess && Array.isArray(res.data)) {
        setSourceOrder(res.data.map((s) => s.name).filter(Boolean));
      }
    } catch (e) {
      logWarn("[Detail] loadSourceOrder error:", e);
    }
  }

  async function searchSources(title) {
    if (!title) return;
    const cleanTitle = title.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, "").trim();
    const cjkTitle = cleanTitle.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || cleanTitle;
    logInfo(
      "[Detail] searchSources raw title=",
      JSON.stringify(title),
      "cleanTitle=",
      JSON.stringify(cleanTitle),
      "cjkTitle=",
      JSON.stringify(cjkTitle)
    );

    // 重置渐进展示状态；关闭上一次的 SSE 与未完成的详情请求
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    if (detailAbortRef.current) detailAbortRef.current.abort();
    const ac = new AbortController();
    detailAbortRef.current = ac;

    setSourceEntries([]);
    setStreamStarted(true);
    setStreamDone(false);
    setPendingCount(0);
    setFilteredCount(0);
    seenSourcesRef.current = new Set();

    const url = `/api/search/stream?keyword=${encodeURIComponent(cjkTitle)}&fallback=${encodeURIComponent(cleanTitle)}`;
    logInfo("[Detail] opening EventSource:", url);
    const es = new EventSource(url);
    esRef.current = es;

    es.addEventListener("meta", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        logInfo("[Detail] stream meta total=", d.total);
        setPendingCount(d.total || 0);
        setTotalSourceCount(d.total || 0);
      } catch (e) {
        logError("[Detail] stream meta parse error:", e);
      }
    });

    es.addEventListener("search", (ev) => {
      let d;
      try {
        d = JSON.parse(ev.data);
      } catch (e) {
        logError("[Detail] stream search parse error:", e);
        return;
      }
      logInfo(
        "[Detail] stream search source=",
        d.sourceName,
        "dur=",
        d.dur,
        "items=",
        d.items?.length,
        d.error ? "error=" + d.error : ""
      );
      setPendingCount((c) => Math.max(0, c - 1));

      // 幂等防护：EventSource 断线自动重连后，后端会从头重放整个流，
      // 同一站源的 search 事件会再次到达。已出现过的源直接跳过，
      // 避免重放产生重复站源盒子/重复详情请求。
      if (seenSourcesRef.current.has(d.sourceName)) {
        logInfo("[Detail] stream search replay (reconnect), skip source=", d.sourceName);
        return;
      }
      seenSourcesRef.current.add(d.sourceName);

      // 后端已校验：该站源能搜索到但播放/下载链接全部失效，已被自动过滤。
      // 不渲染该站源盒子，仅计入已过滤计数（在流结束后统一提示）。
      if (d.unavailable) {
        logWarn(
          "[Detail][AVAIL] 站源被过滤 source=",
          d.sourceName,
          "playable=",
          d.playable,
          "downloadable=",
          d.downloadable,
          "reason=",
          d.reason || ""
        );
        setFilteredCount((c) => c + 1);
        return;
      }

      // 网络质量指标（后端可用性探测实测），供「智能排序」与速度标签使用
      const metrics = {
        speedKbps: d.speedKbps || 0,
        ttfbMs: d.ttfbMs || 0,
        bitrateKbps: d.bitrateKbps || 0,
      };

      if (d.error || !d.items || d.items.length === 0) {
        setSourceEntries((prev) => [
          ...prev,
          { sourceName: d.sourceName, status: d.error ? "error" : "empty", dur: d.dur, error: d.error || "", ...metrics },
        ]);
        return;
      }

      // 该源有结果：先放一个“加载详情中”盒子，再并发取详情，就绪后填充
      const entryId = `${d.sourceName}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setSourceEntries((prev) => [
        ...prev,
        { id: entryId, sourceName: d.sourceName, status: "loading-detail", dur: d.dur, channels: [], cover: "", intro: "", ...metrics },
      ]);

      // 方案 B2：每源只取最相关（第 1 个）匹配的详情，不再对全部模糊匹配并集。
      // 避免把其余匹配（电影版/解说版/全集版，常仅 1 集且标题如 HD中字/电影解说）的选集混进来。
      const topItem = d.items[0];
      Promise.allSettled(
        [topItem].map(async (item) => {
          logInfo("[Detail] api.getDetail url=", item.url, "sourceName=", item.sourceName || d.sourceName);
          const detailRes = await api.getDetail(item.url, item.sourceName || d.sourceName, cleanTitle, ac.signal);
          return { item, detailRes };
        })
      ).then((results) => {
        if (ac.signal.aborted) {
          logInfo("[Detail] detail batch aborted for", d.sourceName);
          return;
        }
        const allChannels = [];
        let cover = "";
        let intro = "";
        for (const r of results) {
          if (r.status === "rejected") continue;
          const { item, detailRes } = r.value;
          logInfo(
            "[Detail] getDetail response for",
            item.sourceName || d.sourceName,
            ":",
            detailRes.isSuccess,
            "channels=",
            detailRes.channels?.length
          );
          if (detailRes.isSuccess && detailRes.channels?.length) {
            for (const ch of detailRes.channels) {
              ch._sourceName = ch._sourceName || item.sourceName || d.sourceName;
              allChannels.push(ch);
            }
            if (!cover && detailRes.cover) cover = detailRes.cover;
            if (!intro && detailRes.intro) intro = detailRes.intro;
          }
        }
        // 方案 B：按线路名聚合，消除模糊匹配导致的同名线路重复堆叠
        const rawChannels = allChannels.length;
        const mergedChannels = mergeChannelsByName(allChannels);
        logInfo(
          "[Detail][EPISODES] source=",
          d.sourceName,
          "rawChannels=",
          rawChannels,
          "mergedChannels=",
          mergedChannels.length
        );
        for (const ch of mergedChannels) {
          const eps = ch.episodes || [];
          const sample = eps.slice(0, 3).map((e) => (e.title || "(空标题)").slice(0, 40));
          const emptyTitle = eps.filter((e) => !e.title).length;
          const nonHttp = eps.filter((e) => !e.url || !String(e.url).startsWith("http")).length;
          logInfo(
            "[Detail][EPISODES]   channel=",
            JSON.stringify(ch.name),
            "episodes=",
            eps.length,
            "emptyTitle=",
            emptyTitle,
            "nonHttpUrl=",
            nonHttp,
            "sample=",
            JSON.stringify(sample)
          );
        }
        setSourceEntries((prev) =>
          prev.map((e) => (e.id === entryId ? { ...e, status: "ready", channels: mergedChannels, cover, intro } : e))
        );
      });
    });

    es.addEventListener("done", () => {
      logInfo("[Detail] stream done");
      setStreamDone(true);
      setPendingCount(0);
      es.close();
      esRef.current = null;
    });

    es.onerror = () => {
      // 连接中断（代理空闲超时/网络抖动）：不立即 close。EventSource 自带
      // 自动重连（默认 ~3s），后端流会从头重放 meta/search/done —— search
      // 按源名幂等合并（重复结果覆盖同源条目），不会产生重复站源。
      // 仅当浏览器放弃重连（readyState=CLOSED，通常因鉴权失效/服务重启）
      // 才收尾，避免剩余站源被静默标记为「已完成」而永远不出现。
      logWarn("[Detail] stream error (EventSource), readyState=", es.readyState);
      if (es.readyState === EventSource.CLOSED) {
        setStreamDone(true);
        setPendingCount(0);
        es.close();
        esRef.current = null;
      }
      // readyState=CONNECTING：保持流开启等自动重连，不置 streamDone
    };
  }

  // 保存内联播放器的观看进度到历史（播放/暂停/周期/卸载时调用）。
  function saveDetailProgress() {
    const dp = detailDpRef.current;
    const video = dp?.video;
    const ep = currentEpRef.current;
    if (!video || !ep) return;
    const position = Math.floor(video.currentTime || 0);
    const duration = Math.floor(video.duration || 0);
    // 标识回退：深链续播时 data 可能尚未就绪，优先用 data，再回退到路由参数，
    // 避免写入"空 title / 空 sourceUrl"的异常记录（与正确记录无法去重）。
    // 历史页直接展示该 title，存中文主名（剥离外文原名）。
    const histTitle = displayTitle || searchParams.get("title") || "";
    const histUrl = data?.url || searchParams.get("sourceUrl") || "";
    const histCover = data?.cover || coverSrc || searchParams.get("cover") || "";
    const playLoc = currentPlayLoc();
    api
      .saveHistory({
        title: histTitle,
        cover: histCover,
        sourceName: playLoc.sourceName,
        sourceUrl: histUrl,
        channelName: playLoc.channelName,
        episodeTitle: ep.title || "",
        episodeIndex: playLoc.episodeIndex,
        playUrl: ep.url,
        position,
        duration,
      })
      .catch((e) => logError("[Player] saveDetailProgress error:", e));
  }

  // 为内联 DPlayer 挂载进度保存：暂停即存、每 15s 周期存。
  function setupDetailProgressSave(dp) {
    if (!dp) return;
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    dp.on("pause", () => saveDetailProgress());
    progressTimerRef.current = setInterval(() => {
      if (detailDpRef.current?.video) saveDetailProgress();
    }, 15000);
  }

  async function loadPlayer(ep, sourceName, channelName, opts = {}) {
    currentEpRef.current = ep; // 记录当前选集，供进度保存使用
    currentLocRef.current = {
      ep,
      sourceName: sourceName || "",
      channelName: channelName || "",
      did: dlId(sourceName || "", channelName || "", ep.title || ""),
    };
    // 起播位置：显式传入（边下边播→在线切换取离线实时进度）时覆盖；
    // playEpisode 已把 resumePos 写进 currentStartPosRef，未传时沿用。
    if (opts.startPos != null) {
      currentStartPosRef.current = opts.startPos;
    }
    logInfo("[PlayMode] loadPlayer: setPlayMode(online)（切换选集回到在线）");
    setPlayMode("online"); // 切换选集时回到默认在线模式
    // 上一次播放是非内联形态（iframe）时其 DOM 不受 destroyDPlayer 管理，
    // 不清掉的话切到内联/下一集后旧 iframe 仍脱离容器继续出声。
    if (isIframeRef.current) {
      setIsIframe(false);
    }
    logInfo("[Player] ========== loadPlayer START ==========");
    logInfo("[Player] episode title=", ep.title);
    logInfo("[Player] episode url=", ep.url);
    // 播放前出口网络守卫：海外出口直接中止（弹窗由 NetworkGuard 提供），
    // 避免走到 getPlayUrl/DPlayer 后才以「视频加载失败」这种模糊方式失败。
    if (!(await ensurePlayable())) {
      logWarn("[Player] 网络出口不可达资源站，已中止播放");
      return;
    }
    setActiveEp(ep);
    setPlayerLoading(true);
    setPlayerUrl("");
    setFatalMsg("");
    // 乱序防护：登记本次请求序号，响应回来时若序号已过期（用户又点了
    // 别的选集）则丢弃本次响应，防止慢的旧响应覆盖新选集的播放器状态。
    const seq = ++loadPlayerSeqRef.current;
    try {
      logInfo("[Player] calling api.getPlayUrl...");
      const res = await api.getPlayUrl(ep.url);
      if (seq !== loadPlayerSeqRef.current) {
        logWarn("[Player] getPlayUrl 响应乱序丢弃（已切换选集）: seq=", seq);
        return;
      }
      logInfo(
        "[Player] getPlayUrl response: isSuccess=",
        res.isSuccess,
        "url=",
        res.url,
        "type=",
        res.type
      );
      if (res.isSuccess) {
        setPlayerUrl(res.url);
        setIsIframe(res.type === "iframe");
        logInfo("[Player] isIframe=", res.type === "iframe");
        if (res.type !== "iframe") {
          logInfo(
            "[Player] non-iframe, setting pendingPlayerInit with url=",
            res.url,
            "type=",
            res.type
          );
          setPlayerLoading(false);
          setPendingPlayerInit({ url: res.url, type: res.type });
          return;
        } else {
          logInfo("[Player] iframe type, playerUrl=", res.url);
          logInfo(
            "[Player] iframe proxy URL=",
            `/api/proxy/page?url=${encodeURIComponent(res.url)}`
          );
        }
      } else {
        logWarn("[Detail] getPlayUrl failed, fallback to ep.url as iframe");
        // 媒体地址（.m3u8/.mp4）塞进 /api/proxy/page 的 iframe 只会黑屏：
        // 失败时给出可读错误而非降级 iframe。
        if (/\.(m3u8|mp4|flv|mpd)(\?|$)/i.test(ep.url)) {
          setFatalMsg("该集播放地址解析失败（媒体直链），请换一集或其他播放源");
          setPlayerLoading(false);
          return;
        }
        setPlayerUrl(ep.url);
        setIsIframe(true);
      }
    } catch (e) {
      logError("[Player] loadPlayer error:", e.message, e);
      if (/\.(m3u8|mp4|flv|mpd)(\?|$)/i.test(ep.url)) {
        setFatalMsg("该集播放地址解析失败（媒体直链），请换一集或其他播放源");
        setPlayerLoading(false);
        return;
      }
      setPlayerUrl(ep.url);
      setIsIframe(true);
    }
    setPlayerLoading(false);
    logInfo("[Player] ========== loadPlayer END ==========");

    const playLoc = currentPlayLoc();
    api
      .saveHistory({
        title: displayTitle || searchParams.get("title") || "",
        cover: data?.cover || coverSrc || searchParams.get("cover") || "",
        sourceName: playLoc.sourceName,
        sourceUrl: data?.url || searchParams.get("sourceUrl") || "",
        channelName: playLoc.channelName,
        episodeTitle: ep.title || "",
        episodeIndex: playLoc.episodeIndex,
        playUrl: ep.url,
        // 固定写 0 会把历史深链续播位置/上一会话进度立即清零：起播时刻
        // 保留已有起点（深链 resumePos），后续由周期进度保存覆盖为真实进度。
        position: Math.floor(opts.startPos || 0),
        duration: 0,
      })
      .then(() => logInfo("[Player] saveHistory success"))
      .catch((e) => logError("[Player] saveHistory error:", e));
  }

  // ---- 边下边播：模式切换与下载联动 ----

  function destroyInlinePlayer() {
    try {
      if (fsCleanupRef.current) fsCleanupRef.current();
    } catch (e) {}
    fsCleanupRef.current = null;
    destroyDPlayer();
  }

  async function switchToProgressive() {
    logInfo("[PlayMode] switchToProgressive 入口, loc=", currentLocRef.current?.did);
    const loc = currentLocRef.current;
    if (!loc) {
      logWarn("[PlayMode] switchToProgressive: loc 为空，直接 return（未设置 playMode）");
      return;
    }
    // 已在 progressive 且是同一集的重复点击：直接忽略——重复切换会销毁并
    // 重建 OfflinePlayer，并把历史位置回写为进入时的旧起点（进度回退）。
    if (playModeRef.current === "progressive") {
      logInfo("[PlayMode] switchToProgressive: 已在 progressive，忽略重复点击");
      return;
    }
    const did = loc.did;
    // 先立即切到 progressive：UI 马上显示「边下边播」，OfflinePlayer 挂载后会自行轮询等待
    // 下载记录就绪（waitReady 对尚未建立的记录会持续轮询）。这避免先停在 online 造成
    // “默认还是在线”的错觉，也防止用户误以为没生效而重复手动点击。
    // 起点：优先取在线播放器的实际进度；为 0 且 playEpisode 已写入续播起点
    // （历史深链 resumePos）时保留 ref 现值——覆盖会把续播位置抹成 0。
    const onlinePos = detailDpRef.current?.video?.currentTime || 0;
    if (onlinePos > 0 || currentStartPosRef.current <= 0) {
      currentStartPosRef.current = onlinePos;
    }
    destroyInlinePlayer();
    logInfo("[PlayMode] switchToProgressive: 立即 setPlayMode(progressive)");
    setPlayMode("progressive");
    // 边下边播同样需要写入历史（此前只有在线播放会写；离线播放器持有 video，
    // 进度由 onProgress 回调周期上报）。起点先写一条 0 进度记录，保证历史页可见。
    const playLoc = currentPlayLoc();
    api
      .saveHistory({
        title: displayTitle || searchParams.get("title") || "",
        cover: data?.cover || coverSrc || searchParams.get("cover") || "",
        sourceName: playLoc.sourceName || loc.sourceName,
        sourceUrl: data?.url || searchParams.get("sourceUrl") || "",
        channelName: playLoc.channelName,
        episodeTitle: loc.ep.title || "",
        episodeIndex: playLoc.episodeIndex,
        playUrl: loc.ep.url,
        position: Math.floor(currentStartPosRef.current || 0),
        duration: 0,
      })
      .then(() => logInfo("[Player] saveHistory(progressive) success"))
      .catch((e) => logError("[Player] saveHistory(progressive) error:", e));
    // 后台启动 / 续传下载，不阻塞 UI 切换
    try {
      const existing = await getDownload(did);
      const s = existing?.status;
      logInfo("[PlayMode] switchToProgressive: getDownload status=", s);
      if (!existing || s === "queued" || s === "error") {
        await downloadEpisode({
          id: did,
          subjectId: id,
          title: displayTitle,
          episodeTitle: loc.ep.title || "",
          cover: coverSrc || detailData?.cover || "",
          sourceName: loc.sourceName,
          epUrl: loc.ep.url,
        });
      } else if (s === "paused") {
        await resumeDownload(did);
      }
    } catch (e) {
      logError("[progressive] 启动下载失败", e);
    }
  }

  // 边下边播的周期进度上报：写入与在线播放一致的历史记录。
  // 卸载/暂停时最终保存由 OfflinePlayer 的 onProgress 周期 + 父组件卸载兜底完成。
  function handleOfflineProgress({ currentTime, duration }) {
    // 镜像实时位置：switchToOnline 需要以此作为在线起播位置（currentStartPosRef
    // 只在选集切换时重置，切回在线时仍指向进入 progressive 前的旧起点）。
    offlinePosRef.current = currentTime || 0;
    const loc = currentLocRef.current;
    if (!loc?.ep) return;
    const playLoc = currentPlayLoc();
    api
      .saveHistory({
        title: displayTitle || searchParams.get("title") || "",
        cover: data?.cover || coverSrc || searchParams.get("cover") || "",
        sourceName: playLoc.sourceName || loc.sourceName,
        sourceUrl: data?.url || searchParams.get("sourceUrl") || "",
        channelName: playLoc.channelName,
        episodeTitle: loc.ep.title || "",
        episodeIndex: playLoc.episodeIndex,
        playUrl: loc.ep.url,
        position: Math.floor(currentTime || 0),
        duration: Math.floor(duration || 0),
      })
      .catch((e) => logError("[Player] saveDetailProgress(progressive) error:", e));
  }

  function switchToOnline() {
    logInfo("[PlayMode] switchToOnline: 即将 setPlayMode(online)");
    setPlayMode("online");
    const loc = currentLocRef.current;
    if (loc) loadPlayer(loc.ep, loc.sourceName, loc.channelName, { startPos: offlinePosRef.current });
  }

  // 等待默认播放方式取回（若已取回立即 resolve），避免 playEpisode 误用初始值 "online"。
  function whenDefaultModeReady() {
    if (defaultModeLoadedRef.current) {
      logInfo("[PlayMode] whenDefaultModeReady: 已就绪，立即 resolve（defaultModeRef=", defaultModeRef.current, "）");
      return Promise.resolve();
    }
    logInfo("[PlayMode] whenDefaultModeReady: 未就绪，开始轮询（当前 defaultModeRef=", defaultModeRef.current, "）");
    return new Promise((resolve) => {
      const iv = setInterval(() => {
        if (defaultModeLoadedRef.current) {
          clearInterval(iv);
          logInfo("[PlayMode] whenDefaultModeReady: 轮询到就绪，resolve（defaultModeRef=", defaultModeRef.current, "）");
          resolve();
        }
      }, 20);
    });
  }

  // 选集入口：按后台配置的默认播放方式起播（online 直连 / progressive 边下边播）。
  // resumePos：历史深链续播起点（秒）。0/缺省 = 从头播。
  async function playEpisode(ep, sourceName, channelName, resumePos = 0) {
    logInfo("[PlayMode] playEpisode 入口: ep=", ep?.title, "loadedRef=", defaultModeLoadedRef.current, "defaultModeRef=", defaultModeRef.current);
    await whenDefaultModeReady(); // 确保已读取用户设置，彻底消除竞态
    logInfo("[PlayMode] playEpisode 取回后: defaultModeRef=", defaultModeRef.current, "=> 走", defaultModeRef.current === "progressive" ? "progressive" : "online", "分支");
    const did = dlId(sourceName || "", channelName || "", ep.title || "");
    currentLocRef.current = {
      ep,
      sourceName: sourceName || "",
      channelName: channelName || "",
      did,
    };
    // 起点语义：每次显式选集都重置续播起点——resumePos>0 用之（历史深链），
    // 否则归零（防止上一集的残留起点被带到新选集）。切换在线→边下边播
    // （switchToProgressive 按钮）不经过这里，实际播放进度由它自己读 video。
    currentStartPosRef.current = resumePos > 0 ? resumePos : 0;
    if (defaultModeRef.current === "progressive") {
      // progressive 下切集：currentLocRef 是 ref、setPlayMode 同值不触发
      // 重渲染——OfflinePlayer 只在挂载时读 downloadId/startPos，旧集
      // 画面继续播。用 locSeq 强制 OfflinePlayer 的 key 变化 → 卸载重建。
      setPlayMode("progressive");
      setLocSeq((s) => s + 1);
    } else {
      setPlayMode("online");
      loadPlayer(ep, sourceName, channelName);
    }
  }

  function setupFullscreenEvents(dp) {
    if (!dp || !containerRef.current) return;
    const playerEl = containerRef.current.closest(".detail-player");
    if (!playerEl) return;

    // 全屏视觉完全交给 CSS（.detail-dplayer:fullscreen 规则）。不要在此
    // 同步修改父容器的 zIndex/overflow/borderRadius：这些改动发生在浏览器
    // 原生全屏过渡动画期间，会造成布局跳动——移动端「缓冲中进/出全屏闪
    // 一下」的直接来源；且全屏态下元素本就是顶层 viewport，这些属性无意义。
    // 仅保留事件监听供调试与未来扩展。
    const noop = () => {};

    // DPlayer events (DPlayer emits 'fullscreen' and 'fullscreen_cancel')
    dp.on("fullscreen", noop);
    dp.on("fullscreen_cancel", noop);

    // Also listen on document for Escape key or other browser fullscreen exits
    const onFsChange = () => {};
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);

    // Store cleanup ref
    const prevCleanup = fsCleanupRef.current;
    fsCleanupRef.current = () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      if (prevCleanup) prevCleanup();
    };
  }

  function initDetailPlayer(url, type) {
    logInfo("[Player] ========== initDetailPlayer START ==========");
    logInfo("[Player] url=", url, "type=", type);
    const container = containerRef.current;
    logInfo("[Player] container=", container);
    if (!container) {
      logError("[Player] containerRef.current is NULL, aborting");
      return;
    }
    // 切换选集时清掉上一个内联播放器的进度保存定时器
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    logInfo("[Player] container cleared, importing DPlayer...");

    initDPlayer(url, type, {
      // 历史深链续播：把起点传给 useDPlayer（MANIFEST_PARSED/构造后设
      // currentTime）。currentStartPosRef 在 loadPlayer 里已写入，这里
      // 读 ref 即可（切换选集时 playEpisode→loadPlayer 会先刷新它）。
      startPos: currentStartPosRef.current || 0,
      onReady: (dp) => {
        setupFullscreenEvents(dp);
        setupDetailProgressSave(dp);
      },
    });
  }

  useEffect(() => {
    return () => {
      if (fsCleanupRef.current) {
        fsCleanupRef.current();
        fsCleanupRef.current = null;
      }
      if (detailDpRef.current) {
        // 卸载前保存一次进度，确保离开详情页时历史记录最新
        saveDetailProgress();
        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
          progressTimerRef.current = null;
        }
      }
      destroyDPlayer();
    };
  }, []);

  useEffect(() => {
    if (pendingPlayerInit && containerRef.current) {
      logInfo("[Player] useEffect: container ready, calling initDetailPlayer");
      initDetailPlayer(pendingPlayerInit.url, pendingPlayerInit.type);
      setPendingPlayerInit(null);
    }
  }, [pendingPlayerInit]);

  async function toggleFavorite() {
    logInfo("[Detail] toggleFavorite current isFavorited=", isFavorited);
    try {
      if (isFavorited) {
        await api.removeFavorite(data?.url || "");
        logInfo("[Detail] removeFavorite done");
      } else {
        await api.saveFavorite({
          // 收藏页直接展示该 title，存中文主名
          title: displayTitle,
          cover: data?.cover || "",
          detailUrl: data?.url || "",
          // 站源模式（豆瓣降级搜索）收藏时带上站源名，收藏页点击可回详情
          sourceName: isSourceMode ? sourceName : "",
        });
        logInfo("[Detail] saveFavorite done");
      }
      setIsFavorited(!isFavorited);
      toast(isFavorited ? "已取消收藏" : "已收藏");
    } catch (e) {
      logError("[Detail] toggleFavorite error:", e);
      toast("操作失败，请稍后重试");
    }
  }

  function dlId(sourceName, channelName, epTitle) {
    return `${id}::${sourceName}::${channelName || ""}::${epTitle || ""}`;
  }

  // 在已就绪的站源/线路里按播放地址反查选集及其所属站源、线路名、集序号，
  // 供海报首集 / 待播链接等非显式携带 sourceName 的入口补齐下载 id 所需信息。
  function findEpLocation(epUrl) {
    for (const entry of sourceEntries) {
      if (entry.status !== "ready") continue;
      for (const ch of entry.channels) {
        const eps = ch.episodes || [];
        const idx = eps.findIndex((e) => e.url === epUrl);
        if (idx >= 0) return { ep: eps[idx], sourceName: entry.sourceName, channelName: ch.name, episodeIndex: idx };
      }
    }
    return null;
  }

  // 历史深链精准定位：按「站源名 + 线路名 + 集名」匹配（稳定键），epUrl
  // 仅作兜底。匹配优先级：
  //   1. sourceName+channelName+episodeTitle 全命中（最精准）
  //   2. sourceName+episodeTitle 命中（线路改名/合并后仍可用）
  //   3. epUrl 命中（旧行为，上游地址未变时可用）
  //   4. sourceName+episodeIndex 命中（集名变更时按序号兜底）
  function findResumeLocation() {
    // 1) 全键匹配
    if (pendingSourceName && pendingEpisodeTitle) {
      for (const entry of sourceEntries) {
        if (entry.status !== "ready" || entry.sourceName !== pendingSourceName) continue;
        for (const ch of entry.channels) {
          if (pendingChannelName && (ch.name || "") !== pendingChannelName) continue;
          const eps = ch.episodes || [];
          const idx = eps.findIndex((e) => e.title === pendingEpisodeTitle);
          if (idx >= 0) return { ep: eps[idx], sourceName: entry.sourceName, channelName: ch.name, episodeIndex: idx };
        }
      }
    }
    // 2) 站源+集名（忽略线路）
    if (pendingSourceName && pendingEpisodeTitle) {
      for (const entry of sourceEntries) {
        if (entry.status !== "ready" || entry.sourceName !== pendingSourceName) continue;
        for (const ch of entry.channels) {
          const eps = ch.episodes || [];
          const idx = eps.findIndex((e) => e.title === pendingEpisodeTitle);
          if (idx >= 0) return { ep: eps[idx], sourceName: entry.sourceName, channelName: ch.name, episodeIndex: idx };
        }
      }
    }
    // 3) epUrl 兜底（旧行为）
    if (pendingEpUrl) {
      const loc = findEpLocation(pendingEpUrl);
      if (loc) return loc;
    }
    // 4) 站源+序号兜底（集名变更时）
    if (pendingSourceName && pendingEpisodeIndex > 0) {
      for (const entry of sourceEntries) {
        if (entry.status !== "ready" || entry.sourceName !== pendingSourceName) continue;
        for (const ch of entry.channels) {
          const eps = ch.episodes || [];
          if (pendingEpisodeIndex < eps.length) {
            return { ep: eps[pendingEpisodeIndex], sourceName: entry.sourceName, channelName: ch.name, episodeIndex: pendingEpisodeIndex };
          }
        }
      }
    }
    return null;
  }

  // 当前播放位置（sourceName/channelName/episodeIndex）的统一读取：
  // currentLocRef 优先（用户显式点选时有完整信息），缺 channel 时在线路内反查。
  function currentPlayLoc() {
    const loc = currentLocRef.current;
    if (!loc?.ep) return { sourceName: "", channelName: "", episodeIndex: 0 };
    let channelName = loc.channelName || "";
    let episodeIndex = 0;
    for (const entry of sourceEntries) {
      if (entry.sourceName !== loc.sourceName || entry.status !== "ready") continue;
      for (const ch of entry.channels) {
        const eps = ch.episodes || [];
        const idx = eps.findIndex((e) => e.url === loc.ep.url);
        if (idx >= 0) {
          if (!channelName) channelName = ch.name;
          episodeIndex = idx;
          break;
        }
      }
      if (episodeIndex > 0 || channelName) break;
    }
    return { sourceName: loc.sourceName || "", channelName, episodeIndex };
  }

  function collectSelectedEpisodes() {
    const list = [];
    for (const entry of sourceEntries) {
      if (entry.status !== "ready") continue;
      for (const ch of entry.channels) {
        for (const ep of ch.episodes || []) {
          const did = dlId(entry.sourceName, ch.name, ep.title);
          if (selectedIds.has(did)) {
            list.push({
              id: did,
              subjectId: id,
              title: displayTitle,
              episodeTitle: ep.title || "",
              // 优先用豆瓣封面；豆瓣 OG 抓取失败（服务端被风控/超时）时，
              // 退回站源自带封面（MacCMS vod_pic），避免下载记录封面为空。
              cover: coverSrc || detailData?.cover || "",
              sourceName: entry.sourceName,
              epUrl: ep.url,
            });
          }
        }
      }
    }
    return list;
  }

  function handleBatchDownload() {
    const list = collectSelectedEpisodes();
    if (list.length === 0) return;
    setSelectMode(false);
    setSelectedIds(new Set());
    downloadEpisodes(list);
    toast(`已加入下载队列 ${list.length} 集`);
  }

  // 信息卡「下载」按钮：进入选择模式并滚动到选集区（多选后批量下载）。
  function startDownloadFlow() {
    setSelectMode(true);
    document.querySelector(".detail-episodes")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function toggleSelect(did) {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(did)) n.delete(did);
      else n.add(did);
      return n;
    });
  }

  function renderEp(ep, ei, sourceName, channelName) {
    const did = dlId(sourceName, channelName, ep.title);
    if (selectMode) {
      const sel = selectedIds.has(did);
      return (
        <button
          key={ei}
          className={`ep-btn selectable ${sel ? "selected" : ""}`}
          onClick={() => toggleSelect(did)}
        >
          <span className="ep-label">{ep.title || `第${ei + 1}集`}</span>
        </button>
      );
    }
    return (
      <button
        key={ei}
        className={`ep-btn ${activeEp && ep.url === activeEp.url ? "active" : ""}`}
      onClick={() => {
        setShowPlayer(true);
        playEpisode(ep, sourceName, channelName);
      }}
      >
        {ep.title || `第${ei + 1}集`}
      </button>
    );
  }

  if (loading) {
    return (
      <div className="page">
        <div className="sk-layout">
          <div className="sk-player skeleton" />
          <div className="sk-info">
            <div className="skeleton" style={{ width: "70%", height: 24, marginBottom: 12 }} />
            <div className="skeleton" style={{ width: "50%", height: 14, marginBottom: 8 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page error-box">
        <ErrorIcon size={48} color="var(--text3)" strokeWidth={1.5} />
        <p>{error}</p>
        <button className="back-btn" onClick={() => navigate(-1)}>
          返回
        </button>
      </div>
    );
  }

  logInfo(
    "[Player] RENDER: showPlayer=",
    showPlayer,
    "playerLoading=",
    playerLoading,
    "playerUrl=",
    playerUrl,
    "isIframe=",
    isIframe,
    "playMode=",
    playMode
  );

  return (
    <div className="page new-detail">
      <div className="detail-top">
        <div className="detail-player" style={{ position: "relative" }}>
          {playMode === "progressive" && currentLocRef.current?.did ? (
            <div className="detail-player-wrap" key={`${currentLocRef.current.did}#${locSeq}`}>
              <OfflinePlayer
                downloadId={currentLocRef.current.did}
                startPos={currentStartPosRef.current}
                onEnded={() => handleEpisodeEnded(currentLocRef.current?.did)}
                onProgress={handleOfflineProgress}
              />
            </div>
          ) : !showPlayer && firstEpisode ? (
            <div
              className="player-poster"
              onClick={() => {
                const loc = findEpLocation(firstEpisode.url);
                setShowPlayer(true);
                playEpisode(firstEpisode, loc?.sourceName, loc?.channelName);
              }}
            >
              {coverSrc ? (
                <img src={coverSrc} className="poster-img" alt={data?.title || ""} />
              ) : (
                <div className="poster-placeholder">
                  <VideoIcon size={48} color="var(--text3)" strokeWidth={1.5} />
                </div>
              )}
              <div className="play-overlay">
                <div className="play-btn-circle">
                  <PlayIcon size={24} />
                </div>
                <span className="play-hint">点击播放 {firstEpisode.title || "第1集"}</span>
              </div>
            </div>
          ) : playerLoading ? (
            <div className="player-loading">加载播放源...</div>
          ) : playerUrl && !isIframe ? (
            <div className="detail-player-wrap">
              <div ref={containerRef} className="detail-dplayer" />
              <BufferingOverlay state={fatalMsg ? null : playState} />
              {fatalMsg && (
                <div className="player-empty" style={{ position: "absolute", inset: 0, zIndex: 5 }}>
                  <p>{fatalMsg}</p>
                </div>
              )}
            </div>
          ) : playerUrl ? (
            <iframe
              src={`/api/proxy/page?url=${encodeURIComponent(playerUrl)}`}
              className="player-iframe"
              sandbox="allow-scripts allow-forms allow-popups allow-presentation"
              allowFullScreen
              allow="autoplay; fullscreen; picture-in-picture"
              title="视频播放器"
              onLoad={() => logInfo("[Player] iframe loaded OK, src=", playerUrl)}
              onError={() => logWarn("[Player] iframe load ERROR, src=", playerUrl)}
            />
          ) : (
            <div className="player-empty">
              <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
              <p>暂无播放源</p>
            </div>
          )}

          {showPlayer && !isIframe && (
            <div
              className="player-mode-switch"
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                zIndex: 6,
                display: "flex",
                gap: 6,
                background: "rgba(0,0,0,0.5)",
                borderRadius: 6,
                padding: 4,
              }}
            >
              <button
                type="button"
                onClick={switchToOnline}
                style={{
                  border: "none",
                  borderRadius: 4,
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  color: playMode === "online" ? "#fff" : "rgba(255,255,255,0.7)",
                  background: playMode === "online" ? "#378ADD" : "transparent",
                }}
              >
                在线
              </button>
              <button
                type="button"
                onClick={switchToProgressive}
                style={{
                  border: "none",
                  borderRadius: 4,
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  color: playMode === "progressive" ? "#fff" : "rgba(255,255,255,0.7)",
                  background: playMode === "progressive" ? "#378ADD" : "transparent",
                }}
              >
                边下边播
              </button>
            </div>
          )}
        </div>
        <div className="detail-info">
          <h1 className="di-title">{displayTitle}</h1>
          <p className="di-subtitle">
            {data?.year && <>{data.year}</>}
            {data?.region && <> · {data.region}</>}
            {data?.episodes && <> · {data.episodes} 集</>}
          </p>
          {data?.rating && (
            <div className="di-rating">
              <span className="star">★</span>
              <span className="rating-num">{data.rating}</span>
            </div>
          )}
          <div className="di-meta">
            {data?.directors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">导演</span>
                <span className="meta-value">{data.directors.join(" / ")}</span>
              </div>
            )}
            {data?.actors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">演员</span>
                <span className="meta-value">{data.actors.slice(0, 6).join(" / ")}</span>
              </div>
            )}
            {data?.genres?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">类型</span>
                <span className="meta-tags">
                  {data.genres.map((g) => (
                    <span key={g} className="tag">
                      {g}
                    </span>
                  ))}
                </span>
              </div>
            )}
          </div>
          <div className="di-actions">
            <button
              className={`action-btn ${isFavorited ? "favorited" : "primary"}`}
              onClick={toggleFavorite}
            >
              <HeartIcon size={16} filled />
              {isFavorited ? "已收藏" : "收藏"}
            </button>
            <button className="action-btn download" onClick={startDownloadFlow}>
              <DownloadIcon size={16} />
              下载
            </button>
          </div>
          <div className="di-intro">
            {displayIntro ? (
              <p className="di-intro-text">{displayIntro}</p>
            ) : (
              <p className="di-intro-pending">
                <span className="intro-sk-line" style={{ width: "90%" }} />
                <span className="intro-sk-line" style={{ width: "75%" }} />
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="detail-episodes">
        <div className="ep-head">
          <h3 className="section-title">选集</h3>
          <div className="ep-tools">
            {!selectMode ? (
              <button className="ep-tool-btn" onClick={() => setSelectMode(true)}>
                选择
              </button>
            ) : (
              <>
                <button
                  className="ep-tool-btn"
                  onClick={() => {
                    setSelectMode(false);
                    setSelectedIds(new Set());
                  }}
                >
                  取消
                </button>
                <button
                  className="ep-tool-btn"
                  onClick={() => {
                    const all = new Set();
                    for (const entry of sourceEntries) {
                      if (entry.status !== "ready") continue;
                      for (const ch of entry.channels) {
                        for (const ep of ch.episodes || []) {
                          all.add(dlId(entry.sourceName, ch.name, ep.title));
                        }
                      }
                    }
                    setSelectedIds(all);
                  }}
                >
                  全选
                </button>
                <button
                  className="ep-tool-btn primary"
                  disabled={selectedIds.size === 0}
                  onClick={handleBatchDownload}
                >
                  批量下载选集({selectedIds.size})
                </button>
              </>
            )}
          </div>
        </div>
        {!streamStarted ? (
          <div className="ep-loading">
            <span className="ep-spinner" />
            <span>正在加载…</span>
          </div>
        ) : sourceEntries.length === 0 && !streamDone ? (
          <div className="ep-loading">
            <span className="ep-spinner" />
            <span>正在搜索播放源…</span>
          </div>
        ) : (
          <>
            <div className="source-sort">
              <span className="source-sort-label">站源排序</span>
              <div className="sort-tabs">
                <button
                  type="button"
                  className={`sort-tab ${sortMode === "default" ? "active" : ""}`}
                  onClick={() => setSortMode("default")}
                >
                  默认排序
                </button>
                <button
                  type="button"
                  className={`sort-tab ${sortMode === "smart" ? "active" : ""}`}
                  onClick={() => setSortMode("smart")}
                >
                  智能排序
                </button>
              </div>
            </div>
            {orderedEntries.map((entry) => {
              if (entry.status === "ready") {
                return (
                  <div key={entry.id || entry.sourceName} className="channel-block">
                    <div className="channel-header">
                      <PlayIcon size={16} color="var(--accent)" strokeWidth={2} />
                      <span>{entry.sourceName}</span>
                      {entry.speedKbps > 0 && (
                        <span
                          className="ch-speed"
                          title={`实测下载 ${formatSpeed(entry.speedKbps)} · 起播延迟 ${entry.ttfbMs}ms${
                            entry.bitrateKbps > 0 ? ` · 码率 ${entry.bitrateKbps}Kbps` : ""
                          }`}
                        >
                          {formatSpeed(entry.speedKbps)}
                        </span>
                      )}
                    </div>
                    {entry.channels.map((ch, ci) => (
                      <div key={ci} className="source-channels">
                        {entry.channels.length > 1 && (
                          <div className="ch-sub">{ch.name || `线路${ci + 1}`}</div>
                        )}
                        <div className="episode-grid">
                          {ch.episodes?.map((ep, ei) => renderEp(ep, ei, entry.sourceName, ch.name))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              }
              if (entry.status === "loading-detail") {
                return (
                  <div key={entry.id || entry.sourceName} className="channel-block">
                    <div className="channel-header">
                      <PlayIcon size={16} color="var(--accent)" strokeWidth={2} />
                      <span>{entry.sourceName}</span>
                      <span className="ch-status">· 加载详情中…</span>
                    </div>
                    <div className="ep-loading" style={{ padding: "20px" }}>
                      <span className="ep-spinner" />
                    </div>
                  </div>
                );
              }
              return (
                <div key={entry.sourceName} className="channel-block">
                  <div className="channel-header">
                    <span>{entry.sourceName}</span>
                    <span className="ch-status">
                      {entry.status === "error" ? "· 源不可用" : "· 无结果"}
                    </span>
                  </div>
                </div>
              );
            })}
            {!streamDone && (
              <div className="ep-loading" style={{ opacity: 0.7 }}>
                <span className="ep-spinner" />
                <span>还有 {pendingCount} 个源搜索中…</span>
              </div>
            )}
            {streamDone && sourceEntries.filter((e) => e.status === "ready").length === 0 && (
              <div className="ep-none">
                <VideoIcon size={40} color="var(--text3)" strokeWidth={1.5} />
                <p>未找到播放资源</p>
                <button
                  className="search-btn"
                  onClick={() => navigate(`/search?q=${encodeURIComponent(displayTitle)}`)}
                >
                  手动搜索
                </button>
              </div>
            )}
            {/* 搜索完成但有源既未到达也未标记失败（连接中断且重连放弃）：
                说明部分站源结果可能丢失，提供重搜入口，避免静默缺源。 */}
            {streamDone &&
              sourceEntries.length > 0 &&
              sourceEntries.filter((e) => e.status === "ready" || e.status === "error" || e.status === "empty").length <
                totalSourceCount && (
                <div className="ep-filtered-note">
                  <ErrorIcon size={14} color="var(--text3)" strokeWidth={1.5} />
                  <span>部分站源搜索未完成（连接中断），结果可能不全</span>
                  <button type="button" className="ep-tool-btn" onClick={() => searchSources(displayTitle)}>
                    重新搜索
                  </button>
                </div>
              )}
            {streamDone && filteredCount > 0 && (
              <div className="ep-filtered-note">
                <ErrorIcon size={14} color="var(--text3)" strokeWidth={1.5} />
                <span>
                  已自动过滤 {filteredCount} 个失效播放源（可搜索到，但播放 / 下载链接均不可用）
                </span>
              </div>
            )}
          </>
        )}
      </div>
      {/* 移动端全屏锁：锁定后拦截屏幕点击，防误触唤出控制栏 */}
      <MobileFullscreenLock dpRef={detailDpRef} />
    </div>
  );
}
