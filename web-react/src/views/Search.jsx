import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { StarIcon } from "../components/icons";
import Cover from "../components/Cover";
import { coverURL } from "../utils/cover";
import { logInfo, logError, logWarn, now, fmtDur } from "../utils/logger";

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
      cover: coverURL(item.cover),
      rawCover: item.cover,
      url: item.url,
      rate: item.rate,
      year: item.year || "",
      episodesInfo: item.episodesInfo || "",
      sourceName: item.sourceName || "",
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
  // 站源搜索结果（豆瓣风控降级）进入站源模式详情页（展示选集，可播放/下载）
  function openDouban(item) {
    if (item.sourceName) {
      logInfo("[Search] 点击站源结果:", item.title, "source=", item.sourceName);
      navigate(
        `/subject/source?sourceUrl=${encodeURIComponent(item.url)}&sourceName=${encodeURIComponent(item.sourceName)}&sourceTitle=${encodeURIComponent(item.title)}`
      );
      return;
    }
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
          <div className="empty-tip">
            未找到相关影片（豆瓣接口可能暂时受限，稍后重试或换一个关键词）
          </div>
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
                  <Cover src={item.cover} title={item.title} />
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
                  {item.sourceName && <div className="card-sub source-tag">站源 · {item.sourceName}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
