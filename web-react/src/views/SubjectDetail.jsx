import { useState, useEffect, useRef } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { VideoIcon, ErrorIcon, PlayIcon, HeartIcon } from '../components/icons'

export default function SubjectDetail() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const [data, setData] = useState(null)
  const [detailData, setDetailData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [isFavorited, setIsFavorited] = useState(false)
  const [coverSrc, setCoverSrc] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [playerUrl, setPlayerUrl] = useState('')
  const [playerLoading, setPlayerLoading] = useState(false)
  const [isIframe, setIsIframe] = useState(false)
  const [activeEp, setActiveEp] = useState(null)
  const [showPlayer, setShowPlayer] = useState(false)

  const cover = searchParams.get('cover') || ''
  const pendingEpUrl = searchParams.get('epUrl') || ''
  const detailDpRef = useRef(null)
  const containerRef = useRef(null)

  const firstEpisode = detailData?.channels?.[0]?.episodes?.[0]
  const displayIntro = (data?.intro || detailData?.intro || '').replace(/&[a-z]+;/gi, '').trim()

  useEffect(() => {
    if (!id) {
      setError('参数错误')
      setLoading(false)
      return
    }
    if (cover) setCoverSrc(`/api/proxy/image?url=${encodeURIComponent(cover)}`)
    loadSubject()
  }, [id])

  useEffect(() => {
    if (!detailData?.channels?.length || !pendingEpUrl) return
    for (const ch of detailData.channels) {
      const ep = ch.episodes?.find(e => e.url === pendingEpUrl)
      if (ep) {
        setShowPlayer(true)
        loadPlayer(ep)
        return
      }
    }
  }, [detailData, pendingEpUrl])

  async function loadSubject() {
    setLoading(true)
    try {
      const res = await api.getDoubanSubject(id, cover)
      if (res.isSuccess && res.data) {
        setData(res.data)
        if (res.data.cover && !cover) {
          setCoverSrc(`/api/proxy/image?url=${encodeURIComponent(res.data.cover)}`)
        }
      } else {
        setError(res.errorMsg || '获取详情失败')
        setLoading(false)
        return
      }
    } catch {
      setError('网络错误')
      setLoading(false)
      return
    }
    setLoading(false)
    checkFavorite(res.data.url)
    searchSources(res.data.title)
  }

  async function checkFavorite(detailUrl) {
    try {
      const favRes = await api.getFavorites()
      if (favRes.isSuccess && favRes.data) {
        setIsFavorited(favRes.data.some(f => f.detailUrl === detailUrl))
      }
    } catch (e) {
      console.error('Failed to check favorite:', e)
    }
  }

  async function searchSources(title) {
    if (!title) return
    const cleanTitle = title.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, '').trim()
    const cjkTitle = cleanTitle.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || cleanTitle

    setSearchLoading(true)
    try {
      let res = await api.search(cjkTitle)
      if (!res.isSuccess || !res.data?.length) {
        if (cjkTitle !== cleanTitle) res = await api.search(cleanTitle)
      }
      if (res.isSuccess && res.data?.length) {
        const first = res.data[0]
        const detailRes = await api.getDetail(first.url, first.sourceName || '', cleanTitle)
        if (detailRes.isSuccess) setDetailData(detailRes)
      }
    } catch (e) {
      console.error('Failed to search sources:', e)
    }
    setSearchLoading(false)
  }

  async function loadPlayer(ep) {
    setActiveEp(ep)
    setPlayerLoading(true)
    setPlayerUrl('')
    try {
      const res = await api.getPlayUrl(ep.url)
      if (res.isSuccess) {
        setPlayerUrl(res.url)
        setIsIframe(res.type === 'iframe')
        if (res.type !== 'iframe') {
          setPlayerLoading(false)
          setTimeout(() => initDetailPlayer(res.url, res.type), 0)
          return
        }
      } else {
        setPlayerUrl(ep.url)
        setIsIframe(true)
      }
    } catch {
      setPlayerUrl(ep.url)
      setIsIframe(true)
    }
    setPlayerLoading(false)

    api.saveHistory({
      title: data?.title || '',
      cover: data?.cover || coverSrc || '',
      sourceName: '',
      sourceUrl: data?.url || '',
      episodeTitle: ep.title || '',
      playUrl: ep.url,
      position: 0,
      duration: 0
    }).catch((e) => console.error('Failed to save history:', e))
  }

  function initDetailPlayer(url, type) {
    const container = containerRef.current
    if (!container) return
    if (detailDpRef.current) { detailDpRef.current.destroy(); detailDpRef.current = null }
    container.replaceChildren()

    import('dplayer').then(({ default: DPlayer }) => {
      if (type === 'm3u8' || url.includes('.m3u8')) {
        import('hls.js').then(({ default: Hls }) => {
          detailDpRef.current = new DPlayer({
            container,
            video: { url, type: 'customHls' },
            customType: {
              customHls: function(video, player) {
                const hls = new Hls()
                hls.loadSource(video.src)
                hls.attachMedia(player.video)
              }
            },
            autoplay: true
          })
        }).catch(e => console.error('Failed to load hls.js:', e))
        return
      }
      detailDpRef.current = new DPlayer({ container, video: { url, type: 'auto' }, autoplay: true })
    }).catch(e => console.error('Failed to load DPlayer:', e))
  }

  useEffect(() => {
    return () => {
      if (detailDpRef.current) { detailDpRef.current.destroy(); detailDpRef.current = null }
    }
  }, [])

  async function toggleFavorite() {
    try {
      if (isFavorited) {
        await api.removeFavorite(data?.url || '')
      } else {
        await api.saveFavorite({
          title: data?.title || '',
          cover: data?.cover || '',
          detailUrl: data?.url || '',
          sourceName: ''
        })
      }
      setIsFavorited(!isFavorited)
    } catch (e) {
      console.error('Failed to toggle favorite:', e)
    }
  }

  if (loading) {
    return (
      <div className="page">
        <div className="sk-layout">
          <div className="sk-player skeleton" />
          <div className="sk-info">
            <div className="skeleton" style={{ width: '70%', height: 24, marginBottom: 12 }} />
            <div className="skeleton" style={{ width: '50%', height: 14, marginBottom: 8 }} />
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page error-box">
        <ErrorIcon size={48} color="var(--text3)" strokeWidth={1.5} />
        <p>{error}</p>
        <button className="back-btn" onClick={() => navigate(-1)}>返回</button>
      </div>
    )
  }

  return (
    <div className="page new-detail">
      <div className="detail-top">
        <div className="detail-player">
          {!showPlayer && firstEpisode ? (
            <div className="player-poster" onClick={() => { setShowPlayer(true); loadPlayer(firstEpisode) }}>
              {coverSrc ? (
                <img src={coverSrc} className="poster-img" alt={data?.title || ''} />
              ) : (
                <div className="poster-placeholder">
                  <VideoIcon size={48} color="var(--text3)" strokeWidth={1.5} />
                </div>
              )}
              <div className="play-overlay">
                <div className="play-btn-circle">
                  <PlayIcon size={24} />
                </div>
                <span className="play-hint">点击播放 {firstEpisode.title || '第1集'}</span>
              </div>
            </div>
          ) : playerLoading ? (
            <div className="player-loading">加载播放源...</div>
          ) : playerUrl && !isIframe ? (
            <div ref={containerRef} className="detail-dplayer" />
          ) : playerUrl ? (
            <iframe
              src={playerUrl}
              className="player-iframe"
              allowFullScreen
              
              title="视频播放器"
            />
          ) : (
            <div className="player-empty">
              <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
              <p>暂无播放源</p>
            </div>
          )}
        </div>
        <div className="detail-info">
          <h1 className="di-title">{data?.title}</h1>
          <p className="di-subtitle">
            {data?.year && <>{data.year}</>}
            {data?.region && <> · {data.region}</>}
            {data?.episodes && <> · {data.episodes} 集</>}
          </p>
          {data?.rating && (
            <div className="di-rating">
              <span className="star">★</span>
              <span className="rating-num">{data.rating}</span>
            </div>
          )}
          <div className="di-meta">
            {data?.directors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">导演</span>
                <span className="meta-value">{data.directors.join(' / ')}</span>
              </div>
            )}
            {data?.actors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">演员</span>
                <span className="meta-value">{data.actors.slice(0, 6).join(' / ')}</span>
              </div>
            )}
            {data?.genres?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">类型</span>
                <span className="meta-tags">
                  {data.genres.map(g => <span key={g} className="tag">{g}</span>)}
                </span>
              </div>
            )}
          </div>
          <div className="di-actions">
            <button
              className={`action-btn ${isFavorited ? 'favorited' : 'primary'}`}
              onClick={toggleFavorite}
            >
              <HeartIcon size={16} filled />
              {isFavorited ? '已收藏' : '收藏'}
            </button>
          </div>
          <div className="di-intro">
            {displayIntro ? (
              <p className="di-intro-text">{displayIntro}</p>
            ) : (
              <p className="di-intro-pending">
                <span className="intro-sk-line" style={{ width: '90%' }} />
                <span className="intro-sk-line" style={{ width: '75%' }} />
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="detail-episodes">
        <h3 className="section-title">选集</h3>
        {searchLoading ? (
          <div className="ep-loading">
            <span className="ep-spinner" />
            <span>正在搜索播放源...</span>
          </div>
        ) : detailData?.channels?.length > 0 ? (
          detailData.channels.map((ch, ci) => (
            <div key={ci} className="channel-block">
              <div className="channel-header">
                <PlayIcon size={16} color="var(--accent)" strokeWidth={2} />
                <span>{ch._sourceName || ch.name || `线路 ${ci + 1}`}</span>
                {ch._sourceName && ch.name && ch.name !== ch._sourceName && (
                  <span className="ch-source"> · {ch.name}</span>
                )}
              </div>
              <div className="episode-grid">
                {ch.episodes?.map((ep, ei) => (
                  <button
                    key={ei}
                    className={`ep-btn ${activeEp && ep.url === activeEp.url ? 'active' : ''}`}
                    onClick={() => { setShowPlayer(true); loadPlayer(ep) }}
                  >
                    {ep.title || `第${ei + 1}集`}
                  </button>
                ))}
              </div>
            </div>
          ))
        ) : (
          <div className="ep-none">
            <VideoIcon size={40} color="var(--text3)" strokeWidth={1.5} />
            <p>未找到播放资源</p>
            <button className="search-btn" onClick={() => {
              const raw = data?.title || ''
              const clean = raw.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, '').trim()
              const searchTitle = clean.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || clean
              navigate(`/search?q=${encodeURIComponent(searchTitle)}`)
            }}>手动搜索</button>
          </div>
        )}
      </div>
    </div>
  )
}
