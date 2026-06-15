import { HashRouter, Routes, Route, Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useState, useEffect, useRef, lazy, Suspense, Component } from 'react'
import { SearchIcon, MoonIcon, SunIcon, SettingsIcon, HomeIcon, HistoryIcon, UserIcon } from './components/icons'
import { ErrorProvider } from './components/ErrorContext'
import { AuthProvider, useAuth } from './components/AuthContext'

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="page error-box">
          <p>页面加载出错</p>
          <button className="back-btn" onClick={() => { this.setState({ hasError: false }); window.location.reload() }}>
            重新加载
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

const Home = lazy(() => import('./views/Home'))
const Search = lazy(() => import('./views/Search'))
const Detail = lazy(() => import('./views/Detail'))
const SubjectDetail = lazy(() => import('./views/SubjectDetail'))
const Player = lazy(() => import('./views/Player'))
const Live = lazy(() => import('./views/Live'))
const Cctv = lazy(() => import('./views/Cctv'))
const HistoryPage = lazy(() => import('./views/History'))
const Favorites = lazy(() => import('./views/Favorites'))
const Settings = lazy(() => import('./views/Settings'))
const Login = lazy(() => import('./views/Login'))
const Admin = lazy(() => import('./views/Admin'))

function Header() {
  const [isDark, setIsDark] = useState(document.documentElement.dataset.theme === 'dark')
  const [searchWord, setSearchWord] = useState('')
  const searchInput = useRef(null)
  const navigate = useNavigate()
  const { user, logout } = useAuth()

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.dataset.theme === 'dark')
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  function toggleTheme() {
    const newTheme = !isDark
    setIsDark(newTheme)
    try { localStorage.setItem('theme', newTheme ? 'dark' : 'light') } catch {}
    document.documentElement.dataset.theme = newTheme ? 'dark' : 'light'
  }

  function focusSearch() {
    searchInput.current?.focus()
  }

  function doSearch(e) {
    if (e) e.preventDefault()
    const kw = searchWord.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, '').trim()
    if (!kw) return
    const url = `/search?q=${encodeURIComponent(kw)}`
    if (window.location.pathname === '/search' && window.location.search === `?q=${encodeURIComponent(kw)}`) {
      window.location.reload()
      return
    }
    navigate(url)
  }

  return (
    <header className="header">
      <div className="header-inner">
        <div className="header-left">
          <Link to="/" className="logo">
            <span className="logo-icon"><SunIcon size={20} strokeWidth={2} /></span>
            <span className="logo-text">看剧吧</span>
          </Link>
          <nav className="nav-links">
            <NavLink to="/" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} end>首页</NavLink>
            <NavLink to="/cctv" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>CCTV</NavLink>
            <NavLink to="/history" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>历史</NavLink>
            <NavLink to="/favorites" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>收藏</NavLink>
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
          <button className="theme-btn" onClick={toggleTheme} title={isDark ? '切换亮色' : '切换暗色'}>
            {isDark ? <MoonIcon size={20} /> : <SunIcon size={20} />}
          </button>
          {user ? (
            <div className="user-info">
              {user.role === 'admin' && (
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
  )
}

function MobileSearchOverlay({ open, onClose }) {
  const [kw, setKw] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const inputRef = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 100)
    } else {
      setKw('')
      setResults([])
      setSearched(false)
    }
  }, [open])

  async function doSearch(e) {
    e?.preventDefault()
    const clean = kw.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, '').trim()
    if (!clean) return
    setLoading(true)
    setSearched(true)
    try {
      const data = await api.search(clean)
      setResults(data.isSuccess && data.data ? data.data : [])
    } catch {
      setResults([])
    }
    setLoading(false)
  }

  function openDetail(item) {
    onClose()
    navigate(`/detail?url=${encodeURIComponent(item.url)}&title=${encodeURIComponent(item.title)}&source=${encodeURIComponent(item.sourceName || '')}`)
  }

  if (!open) return null

  return (
    <div className="mobile-search-overlay">
      <div className="ms-search-bar">
        <form className="ms-search-form" onSubmit={doSearch}>
          <SearchIcon size={18} strokeWidth={2.5} />
          <input
            ref={inputRef}
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            type="text"
            placeholder="搜索影片..."
          />
          <button type="submit" className="ms-search-go">搜索</button>
        </form>
        <button className="ms-close" onClick={onClose}>取消</button>
      </div>
      <div className="ms-results">
        {loading && <div className="loading">搜索中...</div>}
        {!loading && searched && results.length === 0 && (
          <div className="empty-tip">未找到相关影片</div>
        )}
        {results.map((item, idx) => (
          <div key={`${item.sourceName || ''}-${item.url || idx}`} className="ms-result-item" onClick={() => openDetail(item)}>
            <div className="ms-result-cover">
              {item.cover ? (
                <img src={item.cover} alt={item.title} onError={(e) => e.target.style.display = 'none'} />
              ) : (
                <div className="ms-no-cover"><VideoIcon size={20} color="var(--text3)" strokeWidth={1.5} /></div>
              )}
            </div>
            <div className="ms-result-info">
              <div className="ms-result-title">{item.title}</div>
              {item.sourceName && <div className="ms-result-source">{item.sourceName}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function BottomNav() {
  const location = useLocation()
  const { user } = useAuth()
  const [showSearch, setShowSearch] = useState(false)

  return (
    <>
      <MobileSearchOverlay open={showSearch} onClose={() => setShowSearch(false)} />
      <nav className="bottom-nav">
        <div className="bottom-nav-inner">
          <Link to="/" className={`nav-item ${location.pathname === '/' ? 'active' : ''}`}>
            <HomeIcon size={24} />
            <span>首页</span>
          </Link>
          <button className="nav-item" onClick={() => setShowSearch(true)}>
            <SearchIcon size={24} />
            <span>搜索</span>
          </button>
          <Link to="/history" className={`nav-item ${location.pathname === '/history' ? 'active' : ''}`}>
            <HistoryIcon size={24} />
            <span>历史</span>
          </Link>
          <Link to={user ? '/settings' : '/login'} className={`nav-item ${location.pathname === '/settings' || location.pathname === '/login' ? 'active' : ''}`}>
            {user ? <span className="user-avatar-sm">{user.username[0].toUpperCase()}</span> : <UserIcon size={24} />}
            <span>{user ? '我的' : '登录'}</span>
          </Link>
        </div>
      </nav>
    </>
  )
}

export default function App() {
  return (
    <ErrorProvider>
      <AuthProvider>
        <HashRouter>
          <div id="app">
            <Header />
            <main className="main">
              <ErrorBoundary>
                <Suspense fallback={<div className="loading">加载中...</div>}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/search" element={<Search />} />
                  <Route path="/detail" element={<Detail />} />
                  <Route path="/subject/:id" element={<SubjectDetail />} />
                  <Route path="/player" element={<Player />} />
                  <Route path="/live" element={<Live />} />
                  <Route path="/cctv" element={<Cctv />} />
                  <Route path="/history" element={<HistoryPage />} />
                  <Route path="/favorites" element={<Favorites />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="*" element={<div className="page error-box"><p>页面不存在</p><Link to="/" className="back-btn">返回首页</Link></div>} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </main>
          <BottomNav />
        </div>
        </HashRouter>
      </AuthProvider>
    </ErrorProvider>
  )
}
