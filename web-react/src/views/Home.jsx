import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { VideoIcon, StarIcon } from '../components/icons'

const categories = [
  { key: 'all', label: '综合', type: 'movie', tag: '综合' },
  { key: 'domestic', label: '国产剧', type: 'tv', tag: '国产剧' },
  { key: 'western', label: '欧美剧', type: 'tv', tag: '美剧' },
  { key: 'japanese', label: '日剧', type: 'tv', tag: '日剧' },
  { key: 'korean', label: '韩剧', type: 'tv', tag: '韩剧' },
  { key: 'anime', label: '动画', type: 'tv', tag: '日本动画' },
  { key: 'doc', label: '纪录片', type: 'tv', tag: '纪录片' }
]

export default function Home() {
  const navigate = useNavigate()
  const [activeCat, setActiveCat] = useState('all')
  const [initialLoading, setInitialLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [items, setItems] = useState([])
  const [hasMore, setHasMore] = useState(true)
  const catBarRef = useRef(null)
  const scrollTimerRef = useRef(null)
  const itemsCountRef = useRef(0)

  const currentCat = categories.find(c => c.key === activeCat) || categories[0]
  const allEmpty = !initialLoading && !items.length

  const mapItem = useCallback((item) => ({
    title: item.title,
    cover: `/api/proxy/image?url=${encodeURIComponent(item.cover)}`,
    rawCover: item.cover,
    url: item.url,
    rate: item.rate
  }), [])

  const loadData = useCallback(async () => {
    setInitialLoading(true)
    try {
      const data = await api.getDouban(currentCat.type, currentCat.tag, 20, 0)
      if (data.isSuccess && data.data) {
        setItems(data.data.map(mapItem))
        setHasMore(data.data.length >= 20)
      } else {
        setItems([])
        setHasMore(false)
      }
    } catch (e) {
      console.error('Failed to load data:', e)
    }
    setInitialLoading(false)
  }, [currentCat, mapItem])

  const loadMore = useCallback(async () => {
    setLoadingMore(true)
    try {
      const data = await api.getDouban(currentCat.type, currentCat.tag, 20, itemsCountRef.current)
      if (data.isSuccess && data.data && data.data.length) {
        setItems(prev => {
          itemsCountRef.current = prev.length + data.data.length
          return [...prev, ...data.data.map(mapItem)]
        })
        setHasMore(data.data.length >= 20)
      } else {
        setHasMore(false)
      }
    } catch (e) {
      console.error('Failed to load more:', e)
    }
    setLoadingMore(false)
  }, [currentCat, mapItem])

  useEffect(() => {
    loadData()
  }, [activeCat, loadData])

  useEffect(() => {
    function onScroll() {
      if (scrollTimerRef.current) return
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null
        if (loadingMore || !hasMore) return
        const { scrollTop, scrollHeight, clientHeight } = document.documentElement
        if (scrollHeight - scrollTop - clientHeight < 400) {
          loadMore()
        }
      }, 200)
    }

    window.addEventListener('scroll', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
    }
  }, [loadingMore, hasMore, loadMore])

  function switchCat(key) {
    setActiveCat(key)
    setHasMore(true)
  }

  function openDouban(item) {
    const id = item.url.match(/subject\/(\d+)/)?.[1]
    if (id) navigate(`/subject/${id}?cover=${encodeURIComponent(item.rawCover)}`)
  }

  if (initialLoading) {
    return (
      <div className="page">
        <div className="cat-skeleton">
          {[...Array(7)].map((_, n) => (
            <span key={n} className="skeleton cat-sk" />
          ))}
        </div>
        <div className="grid-5">
          {[...Array(15)].map((_, n) => (
            <div key={n} className="sk-card">
              <div className="sk-cover" />
              <div className="sk-title" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (allEmpty) {
    return (
      <div className="page welcome-empty">
        <div className="welcome-icon">
          <VideoIcon size={80} color="var(--accent)" strokeWidth={1.5} />
        </div>
        <h3>欢迎使用 Tita</h3>
        <p>暂无内容，请先在设置中导入站源</p>
        <button className="welcome-btn" onClick={() => navigate('/settings')}>去导入站源</button>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="category-bar-wrap" ref={catBarRef}>
        <div className="category-bar">
          {categories.map(cat => (
            <span
              key={cat.key}
              className={`cat-pill ${activeCat === cat.key ? 'active' : ''}`}
              onClick={() => switchCat(cat.key)}
            >
              {cat.label}
            </span>
          ))}
        </div>
      </div>

      <div className="sec-header">
        <h2 className="sec-title">{currentCat.label}</h2>
        {items.length > 0 && <span className="sec-count">共 {items.length}+ 部</span>}
      </div>

      {items.length > 0 && (
        <div className="grid-5">
          {items.map((item) => (
            <div key={item.url} className="video-card" onClick={() => openDouban(item)}>
              <div className="cover-wrap">
                {item.cover ? (
                  <img
                    src={item.cover}
                    loading="lazy"
                    alt={item.title}
                    onError={(e) => e.target.style.display = 'none'}
                  />
                ) : (
                  <div className="no-cover">
                    <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
                  </div>
                )}
                {item.rate && parseFloat(item.rate) > 0 && (
                  <span className="rate-badge">
                    <StarIcon size={10} />
                    {item.rate}
                  </span>
                )}
                <span className="type-tag">{currentCat.label}</span>
              </div>
              <div className="card-info">
                <div className="card-title">{item.title}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="load-more-area">
        {loadingMore ? (
          <div className="load-more-status">
            <span className="load-spinner" />
            加载中...
          </div>
        ) : !hasMore && items.length ? (
          <div className="load-more-status end">— 已加载全部 —</div>
        ) : null}
      </div>
    </div>
  )
}
