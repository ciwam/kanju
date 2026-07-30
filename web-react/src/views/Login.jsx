import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../components/AuthContext";
import { UserIcon } from "../components/icons";

export default function Login() {
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login, register } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = isRegister ? await register(username, password) : await login(username, password);
      if (res.isSuccess) {
        navigate(-1);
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
            minLength={5}
            maxLength={50}
          />
          {error && <div className="auth-error">{error}</div>}
          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "处理中..." : isRegister ? "注册" : "登录"}
          </button>
        </form>
        <div className="auth-switch">
          {isRegister ? "已有账号？" : "没有账号？"}
          <button
            onClick={() => {
              setIsRegister(!isRegister);
              setError("");
            }}
          >
            {isRegister ? "去登录" : "去注册"}
          </button>
        </div>
        <Link to="/" className="auth-guest">
          跳过，以游客身份浏览
        </Link>
      </div>
    </div>
  );
}
