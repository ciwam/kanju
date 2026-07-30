import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon, StarIcon } from "../components/icons";

const tvTabs = [
  {
    key: "hot",
    label: "最近热门剧集",
    children: [
      { key: "all", label: "综合", tag: "热门" },
      { key: "domestic", label: "国产剧", tag: "国产剧" },
      { key: "western", label: "欧美剧", tag: "美剧" },
      { key: "japanese", label: "日料", tag: "日剧" },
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

export default function Home() {
  const navigate = useNavigate();
  const [topTab, setTopTab] = useState("tv");
  const [subTab, setSubTab] = useState("hot");
  const [childTab, setChildTab] = useState("all");
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(true);
  const scrollTimerRef = useRef(null);
  const itemsCountRef = useRef(0);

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
      cover: `/api/proxy/image?url=${encodeURIComponent(item.cover)}`,
      rawCover: item.cover,
      url: item.url,
      rate: item.rate,
      episodesInfo: item.episodesInfo || "",
    }),
    []
  );

  const loadData = useCallback(async () => {
    setInitialLoading(true);
    try {
      const data = await api.getDouban(type, tag, 20, 0, sort);
      if (data.isSuccess && data.data) {
        itemsCountRef.current = data.data.length;
        setItems(data.data.map(mapItem));
        setHasMore(data.data.length >= 20);
      } else {
        itemsCountRef.current = 0;
        setItems([]);
        setHasMore(false);
      }
    } catch (e) {
      console.error("Failed to load data:", e);
    }
    setInitialLoading(false);
  }, [type, tag, sort, mapItem]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const data = await api.getDouban(type, tag, 20, itemsCountRef.current, sort);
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
  }, [type, tag, mapItem]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    function onScroll() {
      if (scrollTimerRef.current) return;
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        if (loadingMore || !hasMore) return;
        const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
        if (scrollHeight - scrollTop - clientHeight < 400) {
          loadMore();
        }
      }, 200);
    }

    window.addEventListener("scroll", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, [loadingMore, hasMore, loadMore]);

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

  function openDouban(item) {
    const id = item.url.match(/subject\/(\d+)/)?.[1];
    if (id) navigate(`/subject/${id}`);
  }

  if (initialLoading) {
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
      <div className="page welcome-empty">
        <div className="welcome-icon">
          <VideoIcon size={64} color="var(--text3)" strokeWidth={1.5} />
        </div>
        <p className="empty-tip">暂无相关内容</p>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="top-tabs">
        <span
          className={`top-tab ${topTab === "tv" ? "active" : ""}`}
          onClick={() => switchTop("tv")}
        >
          选剧集
        </span>
        <span
          className={`top-tab ${topTab === "movie" ? "active" : ""}`}
          onClick={() => switchTop("movie")}
        >
          选电影
        </span>
      </div>

      <div className="category-bar-wrap">
        <div className="category-bar">
          {activeSubTabs.map((tab) => (
            <span
              key={tab.key}
              className={`cat-pill ${subTab === tab.key ? "active" : ""}`}
              onClick={() => switchSub(tab.key)}
            >
              {tab.label}
            </span>
          ))}
        </div>
      </div>

      {hasChildren && (
        <div className="category-bar-wrap child-bar">
          <div className="category-bar">
            {activeSub.children.map((child) => (
              <span
                key={child.key}
                className={`cat-pill small ${childTab === child.key ? "active" : ""}`}
                onClick={() => switchChild(child.key)}
              >
                {child.label}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="sec-header">
        <h2 className="sec-title">{displayLabel}</h2>
        {items.length > 0 && <span className="sec-count">共 {items.length}+ 部</span>}
      </div>

      {items.length > 0 && (
        <div className="grid-5">
          {items.map((item) => (
            <div key={item.url} className="video-card" onClick={() => openDouban(item)}>
              <div className="cover-wrap">
                {item.cover ? (
                  <img
                    src={item.cover}
                    loading="lazy"
                    alt={item.title}
                    onError={(e) => (e.target.style.display = "none")}
                  />
                ) : (
                  <div className="no-cover">
                    <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
                  </div>
                )}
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
          ))}
        </div>
      )}

      <div className="load-more-area">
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
