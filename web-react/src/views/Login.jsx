import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../components/AuthContext";
import { api } from "../api";
import { UserIcon } from "../components/icons";

export default function Login() {
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [regOpen, setRegOpen] = useState(true);
  const { login, register } = useAuth();
  const navigate = useNavigate();

  // 拉取「是否开放注册」，用于决定是否展示注册入口（关闭时隐藏并提示）。
  useEffect(() => {
    api
      .getRegistrationOpen()
      .then((res) => {
        if (res.isSuccess) setRegOpen(!!res.data.open);
      })
      .catch(() => {});
  }, []);

  // 注册关闭时，若当前处于注册态则强制回退到登录并提示。
  useEffect(() => {
    if (!regOpen && isRegister) {
      setIsRegister(false);
      setError("当前已关闭新用户注册");
    }
  }, [regOpen, isRegister]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = isRegister ? await register(username, password) : await login(username, password);
      if (res.isSuccess) {
        navigate("/", { replace: true });
      } else {
        setError(res.errorMsg || "操作失败");
      }
    } catch {
      setError("网络错误");
    }
    setLoading(false);
  }

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-icon">
          <UserIcon size={48} color="var(--accent)" strokeWidth={1.5} />
        </div>
        <h2>{isRegister ? "注册账号" : "用户登录"}</h2>
        <p className="auth-sub">{isRegister ? "创建账号，开始你的观影之旅" : "登录后同步你的观看进度与收藏"}</p>
        <form onSubmit={handleSubmit}>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="用户名"
            required
            minLength={2}
            maxLength={20}
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="密码"
            required
            minLength={isRegister ? 4 : undefined}
            maxLength={isRegister ? 20 : undefined}
          />
          {error && <div className="auth-error">{error}</div>}
          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "处理中..." : isRegister ? "注册" : "登录"}
          </button>
        </form>
        <div className="auth-switch">
          {isRegister ? (
            <>
              已有账号？
              <button
                onClick={() => {
                  setIsRegister(!isRegister);
                  setError("");
                }}
              >
                去登录
              </button>
            </>
          ) : regOpen ? (
            <>
              没有账号？
              <button
                onClick={() => {
                  setIsRegister(!isRegister);
                  setError("");
                }}
              >
                去注册
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
