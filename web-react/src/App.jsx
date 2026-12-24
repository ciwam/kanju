import {
  HashRouter,
  Routes,
  Route,
  Link,
  NavLink,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useState, useEffect, useRef, lazy, Suspense, Component } from "react";
import {
  SearchIcon,
  MoonIcon,
  SunIcon,
  HomeIcon,
  HistoryIcon,
  UserIcon,
  DownloadIcon,
  StarIcon,
} from "./components/icons";
import { subscribe } from "./utils/downloadManager";
import { ErrorProvider } from "./components/ErrorContext";
import { AuthProvider, useAuth } from "./components/AuthContext";
import { ToastProvider } from "./components/ToastContext";
import { NetworkGuardProvider } from "./components/NetworkGuard";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="page error-box">
          <p>页面加载出错</p>
          <button
            className="back-btn"
            onClick={() => {
              this.setState({ hasError: false });
              window.location.reload();
            }}
          >
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const Home = lazy(() => import("./views/Home"));
const Search = lazy(() => import("./views/Search"));
const SubjectDetail = lazy(() => import("./views/SubjectDetail"));
const Player = lazy(() => import("./views/Player"));
const Live = lazy(() => import("./views/Live"));
const HistoryPage = lazy(() => import("./views/History"));
const Favorites = lazy(() => import("./views/Favorites"));
const Settings = lazy(() => import("./views/Settings"));
const Login = lazy(() => import("./views/Login"));
const Admin = lazy(() => import("./views/Admin"));
const Downloads = lazy(() => import("./views/Downloads"));

function Header() {
  const [isDark, setIsDark] = useState(document.documentElement.dataset.theme === "dark");
  const [searchWord, setSearchWord] = useState("");
  const searchInput = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [activeDownloads, setActiveDownloads] = useState(0);

  useEffect(() => {
    const active = new Set();
    return subscribe((id, snap) => {
      if (snap && snap.status === "downloading") active.add(id);
      else active.delete(id);
      setActiveDownloads(active.size);
    });
  }, []);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.dataset.theme === "dark");
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  function toggleTheme() {
    const newTheme = !isDark;
    setIsDark(newTheme);
    try {
      localStorage.setItem("theme", newTheme ? "dark" : "light");
    } catch {}
    document.documentElement.dataset.theme = newTheme ? "dark" : "light";
  }

  function focusSearch() {
    searchInput.current?.focus();
  }

  function doSearch(e) {
    if (e) e.preventDefault();
    const kw = searchWord.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, "").trim();
    if (!kw) return;
    // 搜索发起后清空输入框并移出焦点：光标不再在空框里闪烁，移动端
    // 软键盘随之收起（结果页展示关键词，顶部搜索框回到占位态）。
    setSearchWord("");
    searchInput.current?.blur();
    const url = `/search?q=${encodeURIComponent(kw)}`;
    // HashRouter \u4E0B\u771F\u5B9E\u8DEF\u7531\u5728 location\uFF08#/search?q=...\uFF09\uFF0Cwindow.location.search
    // \u6052\u4E3A\u7A7A\uFF0C\u4E0D\u80FD\u7528\u5176\u5224\u65AD\u300C\u540C\u8BCD\u91CD\u590D\u641C\u7D22\u300D\u3002\u540C\u8BCD\u4E14\u540C\u53C2\u65F6\u5237\u65B0\u9875\u9762\u91CD\u8DD1\u641C\u7D22\u3002
    if (location.pathname === "/search" && location.search === `?q=${encodeURIComponent(kw)}`) {
      // setSearchParams \u4E0D\u4F1A\u91CD\u6302\u8F7D\u7EC4\u4EF6\uFF0C\u9700\u5F3A\u5236\u91CD\u8DD1\uFF1A\u5BFC\u822A\u5230\u81EA\u8EAB\u524D\u5148 replace \u4E00\u4E2A
      // \u4E2D\u8F6C\u53C2\u6570\u4E0D\u53EF\u9760\uFF0C\u76F4\u63A5\u6574\u9875\u5237\u65B0\u6700\u7B80\u5355\u53EF\u9760\u3002
      window.location.reload();
      return;
    }
    navigate(url);
  }

  return (
    <header className="header">
      <div className="header-inner">
        <div className="header-left">
          <Link to="/" className="logo">
            <span className="logo-icon">
              <SunIcon size={20} strokeWidth={2} />
            </span>
            <span className="logo-text">看剧</span>
          </Link>
          <nav className="nav-links">
            <NavLink
              to="/"
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              end
            >
              首页
            </NavLink>
            <NavLink
              to="/history"
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              历史
            </NavLink>
            <NavLink
              to="/favorites"
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              收藏
            </NavLink>
            <NavLink
              to="/downloads"
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              下载
              {activeDownloads > 0 && <span className="nav-badge">{activeDownloads}</span>}
            </NavLink>
          </nav>
        </div>

        <div className="header-center">
          <form className="search-box" onSubmit={doSearch} onClick={focusSearch}>
            <button type="button" className="search-icon-btn" onClick={doSearch}>
              <SearchIcon size={16} strokeWidth={2.5} />
            </button>
            <input
              ref={searchInput}
              value={searchWord}
              onChange={(e) => setSearchWord(e.target.value)}
              type="text"
              placeholder="搜索影片..."
            />
          </form>
        </div>

        <div className="header-right">
          <button
            className="theme-btn"
            onClick={toggleTheme}
            title={isDark ? "切换亮色" : "切换暗色"}
          >
            {isDark ? <MoonIcon size={20} /> : <SunIcon size={20} />}
          </button>
          {user ? (
            <div className="user-info">
              {user.role === "admin" && (
                <Link to="/admin" className="settings-link tablet-only" title="管理面板">
                  <UserIcon size={20} />
                </Link>
              )}
              <Link to="/settings" className="settings-link tablet-only">
                <span className="user-avatar">{user.username[0].toUpperCase()}</span>
              </Link>
            </div>
          ) : (
            <Link to="/login" className="settings-link tablet-only">
              <UserIcon size={20} />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const location = useLocation();
  const { user } = useAuth();
  // 软键盘可见时隐藏底部导航。检测不能用 innerHeight 与 visualViewport 的
  // 差值——resizes-content 模式下（Android 默认）两者同步变小，差值恒 0，
  // 检测失效（真机验证踩坑）。改为对比「当前布局视口高度 vs 加载时基线」：
  // 布局视口被键盘压缩超过 120px 即判定键盘可见。旋转屏幕时基线随方向刷新。
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const baseline = { h: window.innerHeight, orientation: window.innerWidth > window.innerHeight };
    const onResize = () => {
      const landscape = window.innerWidth > window.innerHeight;
      if (landscape !== baseline.orientation) {
        // 方向切换：重置基线，避免横竖屏高度差异被误判为键盘
        baseline.h = window.innerHeight;
        baseline.orientation = landscape;
        setKeyboardVisible(false);
        return;
      }
      const shrunk = baseline.h - window.innerHeight > 120;
      setKeyboardVisible(shrunk || (window.visualViewport && baseline.h - window.visualViewport.height > 120));
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <nav className={`bottom-nav ${keyboardVisible ? "kb-hidden" : ""}`}>
      <div className="bottom-nav-inner">
        <Link to="/" className={`nav-item ${location.pathname === "/" ? "active" : ""}`}>
          <HomeIcon size={24} />
          <span>首页</span>
        </Link>
        <Link
          to="/history"
          className={`nav-item ${location.pathname === "/history" ? "active" : ""}`}
        >
          <HistoryIcon size={24} />
          <span>历史</span>
        </Link>
        <Link
          to="/favorites"
          className={`nav-item ${location.pathname === "/favorites" ? "active" : ""}`}
        >
          <StarIcon size={24} />
          <span>收藏</span>
        </Link>
        <Link
          to="/downloads"
          className={`nav-item ${location.pathname === "/downloads" ? "active" : ""}`}
        >
          <DownloadIcon size={24} />
          <span>下载</span>
        </Link>
        <Link
          to={user ? "/settings" : "/login"}
          className={`nav-item ${location.pathname === "/settings" || location.pathname === "/login" ? "active" : ""}`}
        >
          {user ? (
            <span className="user-avatar-sm">{user.username[0].toUpperCase()}</span>
          ) : (
            <UserIcon size={24} />
          )}
          <span>{user ? "我的" : "登录"}</span>
        </Link>
      </div>
    </nav>
  );
}

function AuthGate({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="loading">加载中...</div>;
  }
  // 游客模式已移除：未登录用户除登录页外一律跳转到 /login
  if (!user && location.pathname !== "/login") {
    return <Navigate to="/login" replace />;
  }
  return <NetworkGuardProvider>{children}</NetworkGuardProvider>;
}

export default function App() {
  return (
    <ErrorProvider>
      <AuthProvider>
        <ToastProvider>
          <HashRouter>
            <AppShell />
          </HashRouter>
        </ToastProvider>
      </AuthProvider>
    </ErrorProvider>
  );
}

// 登录页独占全屏（无搜索框、无底部导航）；其余页面正常框架。
function AppShell() {
  const location = useLocation();
  const isLogin = location.pathname === "/login";
  return (
    <div id="app" className={isLogin ? "login-shell" : ""}>
      {!isLogin && <Header />}
      <main className="main">
        <ErrorBoundary>
          <Suspense fallback={<div className="loading">加载中...</div>}>
            <AuthGate>
              <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/search" element={<Search />} />
              <Route path="/subject/:id" element={<SubjectDetail />} />
              <Route path="/player" element={<Player />} />
              <Route path="/live" element={<Live />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/favorites" element={<Favorites />} />
              <Route path="/downloads" element={<Downloads />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/login" element={<Login />} />
              <Route path="/admin" element={<Admin />} />
              <Route
                path="*"
                element={
                  <div className="page error-box">
                    <p>页面不存在</p>
                    <Link to="/" className="back-btn">
                      返回首页
                    </Link>
                  </div>
                }
              />
            </Routes>
            </AuthGate>
          </Suspense>
        </ErrorBoundary>
      </main>
      {!isLogin && <BottomNav />}
    </div>
  );
}
