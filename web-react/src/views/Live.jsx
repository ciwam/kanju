import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { TvIcon } from "../components/icons";

export default function Live() {
  const navigate = useNavigate();
  const [channels, setChannels] = useState([]);
  const [groups, setGroups] = useState([]);
  const [activeGroup, setActiveGroup] = useState("all");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadChannels();
  }, []);

  async function loadChannels() {
    setLoading(true);
    try {
      const data = await api.getLiveChannels();
      if (data.isSuccess && data.data) {
        setChannels(data.data);
        const uniqueGroups = [...new Set(data.data.map((c) => c.group_name).filter(Boolean))];
        setGroups(uniqueGroups);
      }
    } catch (e) {
      console.error("Failed to load channels:", e);
    }
    setLoading(false);
  }

  const filteredChannels =
    activeGroup === "all" ? channels : channels.filter((c) => c.group_name === activeGroup);

  function playChannel(ch) {
    navigate(`/player?url=${encodeURIComponent(ch.url)}&title=${encodeURIComponent(ch.name)}`);
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page live-page">
      <div className="section-header">
        <h2>直播频道</h2>
      </div>

      {groups.length > 0 && (
        <div className="group-tabs">
          <span
            className={`group-tab ${activeGroup === "all" ? "active" : ""}`}
            onClick={() => setActiveGroup("all")}
          >
            全部
          </span>
          {groups.map((g) => (
            <span
              key={g}
              className={`group-tab ${activeGroup === g ? "active" : ""}`}
              onClick={() => setActiveGroup(g)}
            >
              {g}
            </span>
          ))}
        </div>
      )}

      {filteredChannels.length > 0 ? (
        <div className="grid-5">
          {filteredChannels.map((ch) => (
            <div key={ch.name} className="live-card" onClick={() => playChannel(ch)}>
              <div className="live-icon">
                <TvIcon size={28} />
              </div>
              <div className="live-name">{ch.name}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-tip">暂无直播频道</div>
      )}
    </div>
  );
}
