import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../components/AuthContext";
import { useNetworkGuard } from "../components/NetworkGuard";
import {
  UserIcon,
  LockIcon,
  PlayIcon,
  MoonIcon,
} from "../components/icons";
import ServerGlyph from "../components/icons/ServerGlyph";

export default function Settings() {
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [toastMsg, setToastMsg] = useState("");
  const [regOpen, setRegOpen] = useState(true);
  const [regLoading, setRegLoading] = useState(false);
  const [defaultMode, setDefaultMode] = useState("online");
  const [defaultModeLoading, setDefaultModeLoading] = useState(false);
  const [autoDeletePlayed, setAutoDeletePlayedState] = useState(false);
  // 修改密码表单状态
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwError, setPwError] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  // 液态玻璃主题开关（与亮/暗主题正交叠加），持久化在 localStorage("glass")。
  // 无记录时默认开启（与 main.jsx 启动逻辑一致：显式关闭过才关闭）。
  const [glassOn, setGlassOn] = useState(() => {
    try {
      const v = localStorage.getItem("glass");
      return v === "on" || v === null;
    } catch {
      return true;
    }
  });
  const toastTimerRef = useRef(null);
  const { user, logout } = useAuth();
  const { guardEnabled: networkGuard, setGuardEnabled: setNetworkGuard } = useNetworkGuard();
  const navigate = useNavigate();

  useEffect(() => {
    loadRegSetting();
    loadDefaultMode();
    loadAutoDeletePlayed();
    if (user?.role === "admin") {
      loadSources();
    }
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [user]);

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

  async function toggleNetworkGuard() {
    const next = !networkGuard;
    try {
      await setNetworkGuard(next);
      showToast(next ? "播放前网络检测：已开启" : "播放前网络检测：已关闭（海外/代理用户适用）");
    } catch (e) {
      console.error("Set networkGuard failed:", e);
      showToast("设置失败");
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
          <h3 className="section-title-iconed">
            <span className="section-ico user-ico"><UserIcon size={15} /></span>
            用户
          </h3>
        </div>
        {user && (
          <>
            <div className="user-card">
              <div className="user-card-info">
                <span className="user-avatar-lg">{user.username[0].toUpperCase()}</span>
                <div>
                  <div className="user-card-name">{user.username}</div>
                  <span className="user-card-badge">
                    {user.role === "admin" ? "管理员" : "普通用户"}
                  </span>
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
          {/* 修改密码：默认 admin/admin 是公开帮助文本里的已知口令，
              且此前全站不存在任何改密码途径——必须有此入口。
              收起态只显示标题/描述/「修改」入口，点开才展开表单。 */}
          <div className="pw-row">
            <div className="setting-row-info">
              <div className="setting-row-title">修改密码</div>
              <div className={`setting-row-desc${pwMsg ? " pw-msg" : pwError ? " pw-msg-err" : ""}`}>
                {pwMsg || "修改后当前设备的登录状态保持，其它设备需重新登录"}
              </div>
            </div>
            {pwOpen ? (
              <div className="pw-form">
                <input
                  className="pw-input"
                  type="password"
                  placeholder="旧密码"
                  value={oldPw}
                  onChange={(e) => setOldPw(e.target.value)}
                  autoComplete="current-password"
                />
                <input
                  className="pw-input"
                  type="password"
                  placeholder="新密码"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  autoComplete="new-password"
                />
                <div className="pw-actions">
                  <button
                    className="pw-submit"
                    disabled={pwBusy || !oldPw || !newPw}
                    onClick={async () => {
                      setPwBusy(true);
                      setPwMsg("");
                      setPwError(false);
                      try {
                        const res = await api.changePassword(oldPw, newPw);
                        if (res.isSuccess) {
                          setPwMsg("密码已修改，其它设备需重新登录");
                          setOldPw("");
                          setNewPw("");
                          setPwOpen(false);
                          showToast("密码已修改");
                        } else {
                          setPwMsg(res.errorMsg || "修改失败");
                          setPwError(true);
                          showToast(res.errorMsg || "修改失败");
                        }
                      } catch (e) {
                        setPwMsg("网络错误，请稍后重试");
                        setPwError(true);
                      } finally {
                        setPwBusy(false);
                      }
                    }}
                  >
                    {pwBusy ? "提交中…" : "确认修改"}
                  </button>
                  <button
                    type="button"
                    className="pw-cancel"
                    onClick={() => {
                      setPwOpen(false);
                      setOldPw("");
                      setNewPw("");
                      setPwMsg("");
                      setPwError(false);
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="pw-open-btn"
                onClick={() => setPwOpen(true)}
              >
                修改密码
              </button>
            )}
          </div>
          </>
        )}
      </div>

      {user && user.role === "admin" && (
        <div className="settings-section">
          <div className="section-header">
            <h3 className="section-title-iconed">
              <span className="section-ico sys-ico"><LockIcon size={15} /></span>
              系统设置
            </h3>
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
            <h3 className="section-title-iconed">
              <span className="section-ico theme-ico"><MoonIcon size={15} /></span>
              主题外观
            </h3>
          </div>
          <div className="setting-row">
            <div className="setting-row-info">
              <div className="setting-row-title">液态玻璃</div>
              <div className="setting-row-desc">
                毛玻璃质感界面：半透明卡片、模糊背景与渐变光晕（可与上方亮/暗色主题叠加）
              </div>
            </div>
            <button
              type="button"
              className={`switch ${glassOn ? "on" : ""}`}
              role="switch"
              aria-checked={glassOn}
              onClick={() => {
                const next = !glassOn;
                setGlassOn(next);
                try {
                  localStorage.setItem("glass", next ? "on" : "off");
                } catch {}
                if (next) {
                  document.documentElement.dataset.glass = "on";
                } else {
                  delete document.documentElement.dataset.glass;
                }
              }}
            >
              <span className="switch-knob" />
            </button>
          </div>
          <div className="glass-preview-note">
            切换后立即生效并记住选择；顶栏、底部导航与卡片将变为玻璃质感
          </div>
        </div>
      )}

      {user && (
        <div className="settings-section">
          <div className="section-header">
            <h3 className="section-title-iconed">
              <span className="section-ico play-ico"><PlayIcon size={15} /></span>
              播放偏好
            </h3>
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
          </div>
          <div className="playmode-picker" role="radiogroup" aria-label="默认播放方式">
            {[
              { v: "online", label: "在线播放", hint: "即点即看，不占空间" },
              { v: "progressive", label: "边下边播", hint: "先缓存后播，最平滑" },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                role="radio"
                aria-checked={defaultMode === opt.v}
                className={`playmode-card${defaultMode === opt.v ? " active" : ""}`}
                disabled={defaultModeLoading}
                onClick={() => setDefaultPlayModeSetting(opt.v)}
              >
                <span className="playmode-check" aria-hidden="true" />
                <span className="playmode-label">{opt.label}</span>
                <span className="playmode-hint">{opt.hint}</span>
              </button>
            ))}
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

          {/* 播放前网络出口拦截开关：海外/代理用户可关闭（默认开启） */}
          <div className="setting-row">
            <div className="setting-row-info">
              <div className="setting-row-title">播放前网络检测</div>
              <div className="setting-row-desc">
                播放前检测资源站 CDN 可达性，海外出口时弹窗并中止播放（默认开启）。
                使用代理/加速软件或长期在海外观看的用户可关闭
              </div>
            </div>
            <button
              type="button"
              className={`switch ${networkGuard ? "on" : ""}`}
              role="switch"
              aria-checked={networkGuard}
              onClick={toggleNetworkGuard}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      )}

      {user && user.role === "admin" && (
      <div className="settings-section">
        <div className="section-header">
          <h3 className="section-title-iconed">
            <span className="section-ico server-ico"><ServerGlyph size={15} /></span>
            站源管理
          </h3>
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
          <div className="empty-tip">暂无站源</div>
        )}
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
