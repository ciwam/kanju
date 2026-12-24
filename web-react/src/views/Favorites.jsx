import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import Cover from "../components/Cover";
import { coverURL } from "../utils/cover";
import { mainTitleOf } from "../utils/mainTitle";

export default function Favorites() {
  const navigate = useNavigate();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadFavorites();
  }, []);

  async function loadFavorites() {
    setLoading(true);
    try {
      const data = await api.getFavorites();
      setList(data.isSuccess ? data.data || [] : []);
    } catch (e) {
      console.error("Failed to load favorites:", e);
    }
    setLoading(false);
  }

  function openDetail(f) {
    // 站源收藏（豆瓣风控降级搜索收藏）：detailUrl 是 json_api://vod/<id>，
    // 进入站源模式详情页（与搜索结果行为一致）
    if (f.detailUrl?.startsWith("json_api://vod/")) {
      navigate(
        `/subject/source?sourceUrl=${encodeURIComponent(f.detailUrl)}&sourceName=${encodeURIComponent(f.sourceName || "")}&sourceTitle=${encodeURIComponent(f.title || "")}`
      );
      return;
    }
    const doubanId = f.detailUrl?.match(/subject\/(\d+)/)?.[1];
    if (doubanId) {
      navigate(`/subject/${doubanId}`);
    }
  }

  function handleKeyDown(e, f) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openDetail(f);
    }
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page">
      {list.length > 0 ? (
        list.map((f) => (
          <div
            key={f.id}
            className="history-item"
            role="button"
            tabIndex={0}
            aria-label={f.title}
            onClick={() => openDetail(f)}
            onKeyDown={(e) => handleKeyDown(e, f)}
          >
            <div className="hi-cover">
              <Cover src={coverURL(f.cover)} title={f.title} phClass="hi-cover-ph" />
            </div>
            <div className="history-info">
              <div className="history-title">{mainTitleOf(f.title)}</div>
              <div className="history-ep">{f.sourceName}</div>
            </div>
          </div>
        ))
      ) : (
        <div className="empty-tip">暂无收藏</div>
      )}
    </div>
  );
}
