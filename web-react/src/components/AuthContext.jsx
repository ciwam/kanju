import { createContext, useContext, useState, useEffect } from "react";
import { api, setOnUnauthorizedCallback } from "../api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // 401（未登录/登录过期）：清除本地登录态，AuthGate 会自动跳转到登录页
    setOnUnauthorizedCallback(() => {
      setUser(null);
    });
    return () => setOnUnauthorizedCallback(null);
  }, []);

  useEffect(() => {
    // Token 由后端通过 httpOnly Cookie 管理，前端不再直接存取。
    // 仅通过 /api/auth/me 验证当前会话是否有效。
    api
      .getMe()
      .then((res) => {
        if (res.isSuccess) setUser(res.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function login(username, password) {
    const res = await api.login(username, password);
    if (res.isSuccess) {
      setUser(res.data);
    }
    return res;
  }

  async function register(username, password) {
    const res = await api.register(username, password);
    if (res.isSuccess) {
      setUser(res.data);
    }
    return res;
  }

  async function logout() {
    try {
      await api.logout();
    } catch {}
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
