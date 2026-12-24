import { useState, useEffect, useCallback, useRef, memo } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon, StarIcon } from "../components/icons";
import Cover from "../components/Cover";
import { coverURL } from "../utils/cover";

const tvTabs = [
  {
    key: "hot",
    label: "最近热门剧集",
    children: [
      { key: "all", label: "综合", tag: "热门" },
      { key: "domestic", label: "国产剧", tag: "国产剧" },
      { key: "western", label: "欧美剧", tag: "美剧" },
      { key: "japanese", label: "日剧", tag: "日剧" },
      { key: "korean", label: "韩剧", tag: "韩剧" },
      { key: "anime", label: "动画", tag: "日本动画" },
      { key: "doc", label: "纪录片", tag: "纪录片" },
    ],
  },
  {
    key: "variety",
    label: "最近热门综艺",
    children: [
      { key: "all", label: "综合", tag: "综艺" },
      { key: "domestic", label: "国内", tag: "综艺" },
      { key: "foreign", label: "国外", tag: "综艺" },
    ],
  },
];

const movieTabs = [
  {
    key: "hot",
    label: "热门电影",
    children: [
      { key: "all", label: "全部", tag: "热门" },
      { key: "chinese", label: "华语", tag: "华语" },
      { key: "western", label: "欧美", tag: "欧美" },
      { key: "korean", label: "韩国", tag: "韩国" },
      { key: "japanese", label: "日本", tag: "日本" },
    ],
  },
  { key: "new", label: "最新电影", tag: "最新" },
  { key: "top", label: "豆瓣高分", tag: "豆瓣高分" },
  { key: "obscure", label: "冷门佳片", tag: "冷门佳片" },
];

function getTag(topKey, subKey, childKey) {
  if (topKey === "tv") {
    const tab = tvTabs.find((t) => t.key === subKey);
    if (tab?.children) {
      const child = tab.children.find((c) => c.key === childKey);
      return child?.tag || "热门";
    }
    return "热门";
  } else {
    const tab = movieTabs.find((t) => t.key === subKey);
    if (tab?.children) {
      const child = tab.children.find((c) => c.key === childKey);
      return child?.tag || tab.tag;
    }
    return tab?.tag || "热门";
  }
}

function getDisplayLabel(topKey, subKey, childKey) {
  if (topKey === "tv") {
    const tab = tvTabs.find((t) => t.key === subKey);
    if (tab?.children) {
      const child = tab.children.find((c) => c.key === childKey);
      return child?.label || tab.label;
    }
    return tab?.label || "";
  } else {
    const tab = movieTabs.find((t) => t.key === subKey);
    if (tab?.children) {
      const child = tab.children.find((c) => c.key === childKey);
      return child?.label || tab.label;
    }
    return tab?.label || "";
  }
}

function getSort(topKey, subKey, childKey) {
  if (topKey === "tv" && subKey === "variety") {
    if (childKey === "domestic") return "time";
  }
  return "";
}

// ---- 分类数据缓存（模块级，跨 Home 挂载保留）----
// 键：`${type}|${tag}|${sort}`；用于切换/返回时直接复用已加载的分类，避免重复请求与白屏。
const CATEGORY_CACHE_MAX = 100;
const categoryCache = new Map();
// 缓存条目同时保存 hasMore，避免命中缓存后 hasMore 被错误重置
// （否则已滚动到底的分类切换回来会被重新允许加载，造成重复追加）
function cacheSet(key, items, hasMore) {
  if (categoryCache.size >= CATEGORY_CACHE_MAX) {
    categoryCache.delete(categoryCache.keys().next().value);
  }
  categoryCache.set(key, { items, hasMore });
}
const HOME_DEFAULT_CACHE_KEY = `tv|${getTag("tv", "hot", "all")}|${getSort("tv", "hot", "all")}`;

// 单卡片组件：用 React.memo 包裹，确保父组件（Home）因分页/刷新等状态变化重渲染时，
// 已存在的卡片（item 引用稳定、index/onOpen 稳定）不会跟着一起重渲染——几百部影片时
// 这是滚动流畅的关键。仅真实新增的卡片会渲染。
const VideoCard = memo(function VideoCard({ item, index, onOpen }) {
  function handleKeyDown(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(item);
    }
  }
  return (
    <div
      className="video-card"
      role="button"
      tabIndex={0}
      aria-label={item.title}
      onClick={() => onOpen(item)}
      onKeyDown={handleKeyDown}
    >
      <div className="cover-wrap">
        <Cover src={item.cover} title={item.title} index={index} />
        {item.rate && parseFloat(item.rate) > 0 && (
          <span className="rate-badge">
            <StarIcon size={10} />
            {item.rate}
          </span>
        )}
      </div>
      <div className="card-info">
        <div className="card-title">{item.title}</div>
        {item.episodesInfo && <div className="card-sub">{item.episodesInfo}</div>}
      </div>
    </div>
  );
});

export default function Home() {
  const navigate = useNavigate();
  const [topTab, setTopTab] = useState("tv");
  const [subTab, setSubTab] = useState("hot");
  const [childTab, setChildTab] = useState("all");
  const [initialLoading, setInitialLoading] = useState(!categoryCache.has(HOME_DEFAULT_CACHE_KEY));
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(true);
  const [sentinelVisible, setSentinelVisible] = useState(false);
  // 分类条是否溢出（决定两端渐隐遮罩是否显示，无溢出时不加遮罩）
  const [subOverflow, setSubOverflow] = useState(false);
  const [childOverflow, setChildOverflow] = useState(false);
  const subBarRef = useRef(null);
  const childBarRef = useRef(null);
  const sentinelRef = useRef(null);
  const itemsCountRef = useRef(0);
  const firstLoadRef = useRef(false);
  const abortRef = useRef(null);
  const categoryKeyRef = useRef("");

  const tag = getTag(topTab, subTab, childTab);
  const sort = getSort(topTab, subTab, childTab);
  const displayLabel = getDisplayLabel(topTab, subTab, childTab);
  const type = topTab === "tv" ? "tv" : "movie";

  const activeSubTabs = topTab === "tv" ? tvTabs : movieTabs;
  const activeSub = activeSubTabs.find((t) => t.key === subTab) || activeSubTabs[0];
  const hasChildren = !!activeSub?.children;

  const allEmpty = !initialLoading && !items.length;

  const mapItem = useCallback(
    (item) => ({
      title: item.title,
      cover: coverURL(item.cover),
      rawCover: item.cover,
      url: item.url,
      rate: item.rate,
      episodesInfo: item.episodesInfo || "",
    }),
    []
  );

  const loadData = useCallback(async () => {
    const key = `${type}|${tag}|${sort}`;
    categoryKeyRef.current = key; // 标记当前分类，防止切换后残留的 loadMore 错位追加
    // 1) 缓存命中：瞬时切换，不发起请求、不出现白屏
    if (categoryCache.has(key)) {
      const cached = categoryCache.get(key);
      itemsCountRef.current = cached.items.length;
      setHasMore(cached.hasMore);
      setItems(cached.items);
      setInitialLoading(false);
      setRefreshing(false);
      firstLoadRef.current = true; // 标记首屏已完成，之后切到未缓存分类走「旧内容+刷新条」而非整页骨架
      return;
    }
    // 2) 未命中：区分「首屏骨架」与「切换时保留旧内容的轻量刷新」
    if (!firstLoadRef.current) {
      setInitialLoading(true); // 仅真正的首次加载显示整页骨架
    } else {
      setRefreshing(true); // 切换分类：保留旧内容 + 顶部刷新条，避免白屏
    }
    // 取消上一次未完成的请求，防止快速连点导致的竞态/错位
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const data = await api.getDouban(type, tag, 20, 0, sort, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (data.isSuccess && data.data && data.data.length) {
        const mapped = data.data.map(mapItem);
        cacheSet(key, mapped, mapped.length >= 20);
        itemsCountRef.current = mapped.length;
        setItems(mapped);
        setHasMore(mapped.length >= 20);
      } else {
        cacheSet(key, [], false);
        itemsCountRef.current = 0;
        setItems([]);
        setHasMore(false);
      }
    } catch (e) {
      if (e.name !== "AbortError") console.error("Failed to load data:", e);
    } finally {
      if (!ctrl.signal.aborted) {
        firstLoadRef.current = true;
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [type, tag, sort, mapItem]);

  const loadMore = useCallback(async () => {
    const key = `${type}|${tag}|${sort}`;
    // 切换分类后若仍有旧分页请求在途，丢弃其结果，避免错位追加
    if (categoryKeyRef.current !== key) return;
    setLoadingMore(true);
    try {
      const data = await api.getDouban(type, tag, 20, itemsCountRef.current, sort);
      if (categoryKeyRef.current !== key) return; // 请求期间发生切换，放弃本次结果
      if (data.isSuccess && data.data && data.data.length) {
        setItems((prev) => {
          itemsCountRef.current = prev.length + data.data.length;
          return [...prev, ...data.data.map(mapItem)];
        });
        setHasMore(data.data.length >= 20);
      } else {
        setHasMore(false);
      }
    } catch (e) {
      console.error("Failed to load more:", e);
    }
    setLoadingMore(false);
  }, [type, tag, sort, mapItem]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // 检测分类条内容是否超宽（超宽时两端渐隐提示可横滑）
  useEffect(() => {
    const check = (el, set) => {
      if (!el) return set(false);
      set(el.scrollWidth > el.clientWidth + 2);
    };
    check(subBarRef.current, setSubOverflow);
    check(childBarRef.current, setChildOverflow);
    // resize 时复检（旋转屏幕）
    const onResize = () => {
      check(subBarRef.current, setSubOverflow);
      check(childBarRef.current, setChildOverflow);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [topTab, subTab, childTab, activeSub, items.length]);

  // 用 IntersectionObserver 监听底部哨兵元素触发「加载更多」，
  // 不再依赖 window 滚动事件，避免滚动容器歧义导致的失效（.main 设了 overflow-y:auto 时 window 可能不滚动）。
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return; // 骨架/空态时哨兵不存在，等列表出现后再挂载
    const rootEl = document.querySelector(".main");
    const io = new IntersectionObserver(
      (entries) => {
        setSentinelVisible(entries[0].isIntersecting);
      },
      {
        // 若 .main 自身是真正的滚动容器则以其为 root，否则回退到视口
        root: rootEl && rootEl.scrollHeight > rootEl.clientHeight ? rootEl : null,
        rootMargin: "400px 0px",
        threshold: 0,
      }
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [initialLoading, allEmpty]);

  // 哨兵进入视口（距底 400px 内）且满足「还有更多 + 未在加载」时触发分页；
  // 依赖 loadingMore 可在上一批加载完成后自动续拉（内容不足一屏时连续加载到填满）。
  useEffect(() => {
    if (sentinelVisible && hasMore && !loadingMore && !initialLoading) {
      loadMore();
    }
  }, [sentinelVisible, hasMore, loadingMore, initialLoading, loadMore]);

  function switchTop(key) {
    setTopTab(key);
    if (key === "tv") {
      setSubTab("hot");
      setChildTab("all");
    } else {
      setSubTab("hot");
      setChildTab("all");
    }
    setHasMore(true);
  }

  function switchSub(key) {
    setSubTab(key);
    const tab = (topTab === "tv" ? tvTabs : movieTabs).find((t) => t.key === key);
    setChildTab(tab?.children?.[0]?.key || "all");
    setHasMore(true);
  }

  function switchChild(key) {
    setChildTab(key);
    setHasMore(true);
  }

  const openDouban = useCallback(
    (item) => {
      const id = item.url.match(/subject\/(\d+)/)?.[1];
      if (id) navigate(`/subject/${id}`);
    },
    [navigate]
  );

  // 仅「真正的首次加载」显示整页骨架；分类切换走下方「旧内容 + 刷新条」分支，不再全白闪屏
  if (initialLoading && items.length === 0) {
    return (
      <div className="page">
        <div className="cat-skeleton">
          {[...Array(7)].map((_, n) => (
            <span key={n} className="skeleton cat-sk" />
          ))}
        </div>
        <div className="grid-5">
          {[...Array(15)].map((_, n) => (
            <div key={n} className="sk-card">
              <div className="sk-cover" />
              <div className="sk-title" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (allEmpty) {
    return (
      <div className="page">
        <div className="empty-state">
          <span className="empty-ico"><VideoIcon size={30} strokeWidth={1.5} /></span>
          <p className="empty-main">暂无相关内容</p>
          <p className="empty-sub">换个分类看看，或稍后再来</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      {refreshing && <div className="home-refresh-bar" />}
      <div className="home-filter-bar">
        <div className="top-tabs" role="tablist" aria-label="内容类型">
          <button
            type="button"
            className={`top-tab ${topTab === "tv" ? "active" : ""}`}
            onClick={() => switchTop("tv")}
          >
            选剧集
          </button>
          <button
            type="button"
            className={`top-tab ${topTab === "movie" ? "active" : ""}`}
            onClick={() => switchTop("movie")}
          >
            选电影
          </button>
        </div>

        <div className={`category-bar-wrap${subOverflow ? "" : " no-overflow"}`}>
          <div className="category-bar" ref={subBarRef}>
            {activeSubTabs.map((tab) => (
              <button
                type="button"
                key={tab.key}
                className={`cat-pill ${subTab === tab.key ? "active" : ""}`}
                onClick={() => switchSub(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {hasChildren && (
        <div className={`category-bar-wrap child-bar${childOverflow ? "" : " no-overflow"}`}>
          <div className="category-bar" ref={childBarRef}>
            {activeSub.children.map((child) => (
              <button
                type="button"
                key={child.key}
                className={`cat-pill small ${childTab === child.key ? "active" : ""}`}
                onClick={() => switchChild(child.key)}
              >
                {child.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sec-header">
        <h2 className="sec-title">{displayLabel}</h2>
        {items.length > 0 && <span className="sec-count">共 {items.length}+ 部</span>}
      </div>

      {items.length > 0 && (
        <div className={`grid-5 ${refreshing ? "is-refreshing" : "is-ready"}`}>
          {items.map((item, i) => (
            <VideoCard key={item.url} item={item} index={i} onOpen={openDouban} />
          ))}
        </div>
      )}

      <div className="load-more-area">
        <div ref={sentinelRef} className="load-more-sentinel" />
        {loadingMore ? (
          <div className="load-more-status">
            <span className="load-spinner" />
            加载中...
          </div>
        ) : !hasMore && items.length ? (
          <div className="load-more-status end">— 已加载全部 —</div>
        ) : null}
      </div>
    </div>
  );
}
