import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";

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
    const doubanId = f.detailUrl?.match(/subject\/(\d+)/)?.[1];
    if (doubanId) {
      navigate(`/subject/${doubanId}`);
    } else {
      navigate(
        `/detail?url=${encodeURIComponent(f.detailUrl)}&title=${encodeURIComponent(f.title)}`
      );
    }
  }

  function proxyCover(url) {
    if (!url) return "";
    return url.startsWith("http") ? `/api/proxy/image?url=${encodeURIComponent(url)}` : url;
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page">
      {list.length > 0 ? (
        list.map((f) => (
          <div key={f.id} className="history-item" onClick={() => openDetail(f)}>
            {f.cover ? (
              <img
                src={proxyCover(f.cover)}
                loading="lazy"
                alt={f.title}
                onError={(e) => (e.target.style.display = "none")}
              />
            ) : (
              <div className="history-placeholder" />
            )}
            <div className="history-info">
              <div className="history-title">{f.title}</div>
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
