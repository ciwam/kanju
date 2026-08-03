import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../components/AuthContext";

export default function Settings() {
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [toastMsg, setToastMsg] = useState("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResults, setUpdateResults] = useState(null);
  const [regOpen, setRegOpen] = useState(true);
  const [regLoading, setRegLoading] = useState(false);
  const [defaultMode, setDefaultMode] = useState("online");
  const [defaultModeLoading, setDefaultModeLoading] = useState(false);
  const [autoDeletePlayed, setAutoDeletePlayedState] = useState(false);
  const toastTimerRef = useRef(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    loadSources();
    // GET /settings/registration 为公开接口（登录页也需读取），此处直接拉取；
    // 是否在「系统设置」中展示开关仍由下方 user.role === "admin" 控制。
    loadRegSetting();
    loadDefaultMode();
    loadAutoDeletePlayed();
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  async function loadSources() {
    setLoading(true);
    try {
      const data = await api.getSources();
      setSources(data.isSuccess ? data.data || [] : []);
    } catch (e) {
      console.error("Failed to load sources:", e);
    }
    setLoading(false);
  }

  async function toggleSource(baseUrl) {
    try {
      await api.toggleSource(baseUrl);
      loadSources();
    } catch (e) {
      console.error("Failed to toggle source:", e);
    }
  }

  async function deleteSource(baseUrl) {
    try {
      await api.deleteSource(baseUrl);
      setConfirmDelete(null);
      loadSources();
    } catch (e) {
      console.error("Failed to delete source:", e);
    }
  }

  function showToast(msg) {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 3000);
  }

  async function loadRegSetting() {
    try {
      const res = await api.getRegistrationOpen();
      if (res.isSuccess) setRegOpen(!!res.data.open);
    } catch (e) {
      console.error("Failed to load registration setting:", e);
    }
  }

  async function toggleRegistration() {
    setRegLoading(true);
    try {
      const res = await api.setRegistrationOpen(!regOpen);
      if (res.isSuccess) {
        setRegOpen(res.data.open);
        showToast(res.data.open ? "已开放新用户注册" : "已关闭新用户注册");
      } else {
        showToast(res.errorMsg || "设置失败");
      }
    } catch (e) {
      console.error("Set registration failed:", e);
      showToast("设置失败");
    }
    setRegLoading(false);
  }

  async function loadDefaultMode() {
    try {
      const res = await api.getDefaultPlayMode();
      if (res.isSuccess && (res.data.mode === "progressive" || res.data.mode === "online")) {
        setDefaultMode(res.data.mode);
      }
    } catch (e) {
      console.error("Failed to load default play mode:", e);
    }
  }

  async function setDefaultPlayModeSetting(mode) {
    setDefaultModeLoading(true);
    try {
      const res = await api.setDefaultPlayMode(mode);
      if (res.isSuccess) {
        setDefaultMode(res.data.mode);
        showToast(res.data.mode === "progressive" ? "默认播放方式：边下边播" : "默认播放方式：在线播放");
      } else {
        showToast(res.errorMsg || "设置失败");
      }
    } catch (e) {
      console.error("Set default play mode failed:", e);
      showToast("设置失败");
    }
    setDefaultModeLoading(false);
  }

  async function loadAutoDeletePlayed() {
    try {
      const res = await api.getAutoDeletePlayed();
      if (res.isSuccess && typeof res.data.enabled === "boolean") {
        setAutoDeletePlayedState(res.data.enabled);
      }
    } catch (e) {
      console.error("Failed to load autoDeletePlayed:", e);
    }
  }

  async function toggleAutoDeletePlayed() {
    const next = !autoDeletePlayed;
    try {
      const res = await api.setAutoDeletePlayed(next);
      if (res.isSuccess) {
        setAutoDeletePlayedState(res.data.enabled);
        showToast(res.data.enabled ? "播放完成后自动删除已下载选集：已开启" : "播放完成后自动删除已下载选集：已关闭");
      } else {
        showToast(res.errorMsg || "设置失败");
      }
    } catch (e) {
      console.error("Set autoDeletePlayed failed:", e);
      showToast("设置失败");
    }
  }

  async function importSources() {
    try {
      const parsed = JSON.parse(importJson);
      const sourcesArr = Array.isArray(parsed) ? parsed : [parsed];
      const valid = sourcesArr.filter(
        (s) => s && typeof s === "object" && s.baseUrl && typeof s.baseUrl === "string"
      );
      if (valid.length === 0) {
        showToast("未找到有效的站源数据");
        return;
      }
      await api.batchSaveSources(valid);
      setShowImport(false);
      setImportJson("");
      loadSources();
    } catch {
      showToast("JSON 格式错误");
    }
  }

  function exportSources() {
    const json = JSON.stringify(sources, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kanju-sources.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function checkUpdates() {
    setCheckingUpdate(true);
    setUpdateResults(null);
    try {
      const res = await api.checkSourceUpdate();
      if (res.isSuccess) {
        setUpdateResults(res.data || []);
        const updatable = (res.data || []).filter(
          (r) => r.hasRemoteConfig && r.remoteConfigUpdated
        );
        if (updatable.length > 0) {
          showToast(`发现 ${updatable.length} 个站源有更新`);
        } else {
          showToast("暂无站源更新");
        }
      } else {
        showToast(res.errorMsg || "检查更新失败");
      }
    } catch (e) {
      console.error("Check update failed:", e);
      showToast("检查更新失败");
    }
    setCheckingUpdate(false);
  }

  async function applyUpdate(item) {
    try {
      const res = await api.applySourceUpdate(item.baseUrl, item.remoteConfig);
      if (res.isSuccess) {
        showToast(`${item.name} 已更新`);
        loadSources();
        setUpdateResults(null);
      } else {
        showToast(res.errorMsg || "更新失败");
      }
    } catch (e) {
      console.error("Apply update failed:", e);
      showToast("更新失败");
    }
  }

  async function switchBackup(item) {
    try {
      const res = await api.switchToBackup(item.baseUrl);
      if (res.isSuccess) {
        showToast(res.msg || "已切换到备用地址");
        loadSources();
        setUpdateResults(null);
      } else {
        showToast(res.errorMsg || "切换失败");
      }
    } catch (e) {
      console.error("Switch backup failed:", e);
      showToast("切换失败");
    }
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page settings-page">
      <div className="settings-header">
        <h2>设置</h2>
      </div>

      <div className="settings-section">
        <div className="section-header">
          <h3>用户</h3>
        </div>
        {user && (
          <div className="user-card">
            <div className="user-card-info">
              <span className="user-avatar-lg">{user.username[0].toUpperCase()}</span>
              <div>
                <div className="user-card-name">{user.username}</div>
                <div className="user-card-role">
                  {user.role === "admin" ? "管理员" : "普通用户"}
                </div>
              </div>
            </div>
            <button
              className="btn-outline"
              onClick={() => {
                logout();
                navigate("/");
              }}
            >
              退出登录
            </button>
          </div>
        )}
      </div>

      {user && user.role === "admin" && (
        <div className="settings-section">
          <div className="section-header">
            <h3>系统设置</h3>
          </div>
          <div className="setting-row">
            <div className="setting-row-info">
              <div className="setting-row-title">开放新用户注册</div>
              <div className="setting-row-desc">
                {regOpen ? "允许任何人注册账号" : "已关闭，注册入口将隐藏且无法注册"}
              </div>
            </div>
            <button
              type="button"
              className={`switch ${regOpen ? "on" : ""}`}
              role="switch"
              aria-checked={regOpen}
              disabled={regLoading}
              onClick={toggleRegistration}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      )}

      {user && (
        <div className="settings-section">
          <div className="section-header">
            <h3>播放偏好</h3>
          </div>
          <div className="setting-row">
            <div className="setting-row-info">
              <div className="setting-row-title">默认播放方式</div>
              <div className="setting-row-desc">
                {defaultMode === "progressive"
                  ? "新打开的选集默认边下边播（先缓存后播，最平滑）"
                  : "新打开的选集默认在线播放（即点即看，不占空间）"}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {[
                { v: "online", label: "在线播放" },
                { v: "progressive", label: "边下边播" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  disabled={defaultModeLoading}
                  onClick={() => setDefaultPlayModeSetting(opt.v)}
                  style={{
                    border:
                      "1px solid " + (defaultMode === opt.v ? "#378ADD" : "#ccc"),
                    borderRadius: 6,
                    padding: "6px 12px",
                    fontSize: 13,
                    cursor: "pointer",
                    color: defaultMode === opt.v ? "#fff" : "var(--text2, #444)",
                    background: defaultMode === opt.v ? "#378ADD" : "transparent",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          {defaultMode === "progressive" && (
            <div className="setting-row">
              <div className="setting-row-info">
                <div className="setting-row-title">播放完成后自动删除已下载选集</div>
                <div className="setting-row-desc">
                  选集播放完毕后自动清理本地通过边下边播下载的内容，不影响其他已缓存数据（默认关闭）
                </div>
              </div>
              <button
                type="button"
                className={`switch ${autoDeletePlayed ? "on" : ""}`}
                role="switch"
                aria-checked={autoDeletePlayed}
                onClick={toggleAutoDeletePlayed}
              >
                <span className="switch-knob" />
              </button>
            </div>
          )}
        </div>
      )}

      <div className="settings-section">
        <div className="section-header">
          <h3>站源管理</h3>
          <div className="section-actions">
            <button className="btn-outline" onClick={() => setShowImport(true)}>
              导入
            </button>
            <button className="btn-outline" onClick={exportSources}>
              导出
            </button>
            <button
              className="btn-outline btn-check-update"
              onClick={checkUpdates}
              disabled={checkingUpdate}
            >
              {checkingUpdate ? "检查中..." : "检查更新"}
            </button>
          </div>
        </div>

        {sources.length > 0 ? (
          <div className="source-list">
            {sources.map((s) => (
              <div key={s.baseUrl} className="source-item">
                <div className="source-info">
                  <div className="source-name">{s.name || s.baseUrl}</div>
                  <div className="source-url">{s.baseUrl}</div>
                </div>
                <div className="source-actions">
                  <button
                    className={`btn-toggle ${s.enabled ? "active" : ""}`}
                    onClick={() => toggleSource(s.baseUrl)}
                  >
                    {s.enabled ? "已启用" : "已禁用"}
                  </button>
                  <button className="btn-del" onClick={() => setConfirmDelete(s.baseUrl)}>
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-tip">暂无站源，请导入</div>
        )}

        {updateResults && updateResults.length > 0 && (
          <div className="update-results">
            <h4>检查结果</h4>
            <div className="update-list">
              {updateResults.map((item, idx) => (
                <div key={idx} className="update-item">
                  <div className="update-info">
                    <span className="update-name">{item.name}</span>
                    <span className={`update-status ${item.apiReachable ? "online" : "offline"}`}>
                      {item.apiReachable ? "可用" : "不可用"}
                    </span>
                    {item.backupBaseUrl && !item.apiReachable && item.backupReachable && (
                      <span className="update-config has-update">备用可用</span>
                    )}
                    {item.hasRemoteConfig && (
                      <span
                        className={`update-config ${item.remoteConfigUpdated ? "has-update" : ""}`}
                      >
                        {item.remoteConfigUpdated ? "有更新" : "已是最新"}
                      </span>
                    )}
                  </div>
                  <div className="update-actions">
                    {!item.apiReachable && item.backupBaseUrl && item.backupReachable && (
                      <button className="btn-apply-update" onClick={() => switchBackup(item)}>
                        切换备用
                      </button>
                    )}
                    {item.hasRemoteConfig && item.remoteConfigUpdated && (
                      <button className="btn-apply-update" onClick={() => applyUpdate(item)}>
                        应用更新
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {showImport && (
        <div className="modal-overlay" onClick={() => setShowImport(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>导入站源</h3>
            <textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder="粘贴站源 JSON..."
            />
            <div className="modal-buttons">
              <button className="btn-cancel" onClick={() => setShowImport(false)}>
                取消
              </button>
              <button className="btn-confirm" onClick={importSources}>
                导入
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>确认删除</h3>
            <p>确定要删除这个站源吗？</p>
            <div className="modal-buttons">
              <button className="btn-cancel" onClick={() => setConfirmDelete(null)}>
                取消
              </button>
              <button className="btn-confirm" onClick={() => deleteSource(confirmDelete)}>
                删除
              </button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="toast">
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
