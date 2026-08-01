import { createContext, useContext, useState, useEffect } from "react";
import { api, setOnUnauthorizedCallback } from "../api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // 401（未登录/登录过期）：清除本地登录态，AuthGate 会自动跳转到登录页
    setOnUnauthorizedCallback(() => {
      localStorage.removeItem("token");
      setUser(null);
    });
    return () => setOnUnauthorizedCallback(null);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      api
        .getMe(token)
        .then((res) => {
          if (res.isSuccess) setUser(res.data);
          else localStorage.removeItem("token");
        })
        .catch(() => localStorage.removeItem("token"))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  async function login(username, password) {
    const res = await api.login(username, password);
    if (res.isSuccess) {
      localStorage.setItem("token", res.data.token);
      setUser(res.data);
    }
    return res;
  }

  async function register(username, password) {
    const res = await api.register(username, password);
    if (res.isSuccess) {
      localStorage.setItem("token", res.data.token);
      setUser(res.data);
    }
    return res;
  }

  async function logout() {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        await api.logout(token);
      } catch {}
    }
    localStorage.removeItem("token");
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
