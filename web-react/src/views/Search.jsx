import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon } from "../components/icons";
import { logInfo, logError, now, fmtDur } from "../utils/logger";

export default function Search() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const query = searchParams.get("q") || "";

  useEffect(() => {
    if (query) {
      doSearch(query);
    }
  }, [query]);

  async function doSearch(kw) {
    const clean = kw.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, "").trim();
    if (!clean) return;

    setLoading(true);
    setSearched(true);
    const t0 = now();
    logInfo("[Search] 搜索影片名:", clean);
    try {
      const data = await api.search(clean);
      if (data.isSuccess && data.data) {
        setResults(data.data);
      } else {
        setResults([]);
      }
      logInfo(`[Search] 搜索完成 keyword=${clean} results=${data?.data?.length ?? 0} dur=${fmtDur(now() - t0)}`);
    } catch (e) {
      logError(`[Search] 搜索失败 keyword=${clean} dur=${fmtDur(now() - t0)}`, e);
      setResults([]);
    }
    setLoading(false);
  }

  function openDetail(item) {
    logInfo("[Search] 点击影片:", item.title, "source=", item.sourceName, "url=", item.url);
    navigate(
      `/detail?url=${encodeURIComponent(item.url)}&title=${encodeURIComponent(item.title)}&source=${encodeURIComponent(item.sourceName || "")}`
    );
  }

  return (
    <div className="page">
      <div className="search-page">
        {loading && <div className="loading">搜索中...</div>}

        {!loading && searched && results.length === 0 && (
          <div className="empty-tip">未找到相关影片</div>
        )}

        {results.length > 0 && (
          <div className="grid-5">
            {results.map((item, idx) => (
              <div
                key={`${item.sourceName || ""}-${item.url || idx}`}
                className="video-card"
                onClick={() => openDetail(item)}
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
                </div>
                <div className="card-info">
                  <div className="card-title">{item.title}</div>
                  {item.sourceName && <div className="card-source">{item.sourceName}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
