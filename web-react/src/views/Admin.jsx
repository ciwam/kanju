import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../components/AuthContext";
import { api } from "../api";
import { UserIcon } from "../components/icons";

export default function Admin() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [tab, setTab] = useState("history");
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user || user.role !== "admin") {
      navigate("/");
      return;
    }
    loadUsers();
  }, [user]);

  async function loadUsers() {
    try {
      const res = await api.adminGetUsers();
      if (res.isSuccess) setUsers(res.data || []);
    } catch (e) {
      console.error("Failed to load users:", e);
    }
  }

  async function loadUserData(userId) {
    setSelectedUser(userId);
    setLoading(true);
    try {
      const res =
        tab === "history" ? await api.adminGetHistory(userId) : await api.adminGetFavorites(userId);
      if (res.isSuccess) setData(res.data || []);
      else setData([]);
    } catch {
      setData([]);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (selectedUser != null) {
      setLoading(true);
      const fetchFn = tab === "history" ? api.adminGetHistory : api.adminGetFavorites;
      fetchFn(selectedUser)
        .then((res) => {
          setData(res.isSuccess ? res.data || [] : []);
        })
        .catch(() => setData([]))
        .finally(() => setLoading(false));
    }
  }, [tab, selectedUser]);

  if (!user || user.role !== "admin") return null;

  return (
    <div className="page admin-page">
      <div className="admin-header">
        <h2>管理员面板</h2>
      </div>

      <div className="admin-layout">
        <div className="admin-sidebar">
          <h3>用户列表</h3>
          <div className="admin-user-list">
            {users.map((u) => (
              <div
                key={u.id}
                className={`admin-user-item ${selectedUser === u.id ? "active" : ""}`}
                onClick={() => loadUserData(u.id)}
              >
                <UserIcon size={20} />
                <div>
                  <div className="admin-username">{u.username}</div>
                  <div className="admin-role">{u.role}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="admin-content">
          {selectedUser == null ? (
            <div className="admin-empty">选择用户查看详情</div>
          ) : (
            <>
              <div className="admin-tabs">
                <button
                  className={tab === "history" ? "active" : ""}
                  onClick={() => setTab("history")}
                >
                  历史记录
                </button>
                <button
                  className={tab === "favorites" ? "active" : ""}
                  onClick={() => setTab("favorites")}
                >
                  收藏
                </button>
              </div>
              {loading ? (
                <div className="loading">加载中...</div>
              ) : data.length === 0 ? (
                <div className="admin-empty">暂无数据</div>
              ) : (
                <div className="admin-data-list">
                  {data.map((item) => (
                    <div key={item.id} className="admin-data-item">
                      {item.cover && <img src={item.cover} alt="" className="admin-data-cover" />}
                      <div className="admin-data-info">
                        <div className="admin-data-title">{item.title}</div>
                        {item.episodeTitle && (
                          <div className="admin-data-ep">{item.episodeTitle}</div>
                        )}
                        {item.detailUrl && <div className="admin-data-url">{item.detailUrl}</div>}
                        <div className="admin-data-time">{item.createdAt}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
