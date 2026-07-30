import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon, StarIcon } from "../components/icons";
import { logInfo, logError, now, fmtDur } from "../utils/logger";

export default function Search() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const query = searchParams.get("q") || "";

  const mapItem = useCallback(
    (item) => ({
      title: item.title,
      cover: item.cover
        ? `/api/proxy/image?url=${encodeURIComponent(item.cover)}`
        : "",
      rawCover: item.cover,
      url: item.url,
      rate: item.rate,
      year: item.year || "",
      episodesInfo: item.episodesInfo || "",
    }),
    []
  );

  const doSearch = useCallback(
    async (kw) => {
      const clean = kw
        .replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, "")
        .trim();
      if (!clean) return;

      setLoading(true);
      setSearched(true);
      const t0 = now();
      logInfo("[Search] 搜索影片名:", clean);
      try {
        const data = await api.searchDouban(clean);
        if (data.isSuccess && data.data) {
          setItems(data.data.map(mapItem));
          logInfo(
            `[Search] 搜索完成 keyword=${clean} results=${data.data.length} dur=${fmtDur(now() - t0)}`
          );
        } else {
          setItems([]);
          logWarn(`[Search] 搜索无结果 keyword=${clean}`);
        }
      } catch (e) {
        logError(`[Search] 搜索失败 keyword=${clean} dur=${fmtDur(now() - t0)}`, e);
        setItems([]);
      }
      setLoading(false);
    },
    [mapItem]
  );

  useEffect(() => {
    if (query) {
      doSearch(query);
    }
  }, [query, doSearch]);

  // 完全复用首页点击进入的详情页：提取豆瓣 id 后跳转到 /subject/:id
  function openDouban(item) {
    const id = item.url.match(/subject\/(\d+)/)?.[1];
    if (id) {
      logInfo("[Search] 点击影片:", item.title, "subjectId=", id);
      navigate(`/subject/${id}`);
    }
  }

  return (
    <div className="page">
      <div className="search-page">
        {query && (
          <div className="sec-header">
            <h2 className="sec-title">“{query}” 的搜索结果</h2>
            {items.length > 0 && <span className="sec-count">共 {items.length} 部</span>}
          </div>
        )}

        {loading && <div className="loading">搜索中...</div>}

        {!loading && searched && items.length === 0 && (
          <div className="empty-tip">未找到相关影片</div>
        )}

        {items.length > 0 && (
          <div className="grid-5">
            {items.map((item) => (
              <div
                key={item.url || item.title}
                className="video-card"
                onClick={() => openDouban(item)}
              >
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
      </div>
    </div>
  );
}
