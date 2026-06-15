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
    console.log('[Detail] loadSubject id=', id, 'cover=', cover)
    try {
      const res = await api.getDoubanSubject(id, cover)
      console.log('[Detail] getDoubanSubject response:', res)
      if (res.isSuccess && res.data) {
        console.log('[Detail] subject title=', res.data.title, 'url=', res.data.url)
        setData(res.data)
        if (res.data.cover && !cover) {
          setCoverSrc(`/api/proxy/image?url=${encodeURIComponent(res.data.cover)}`)
        }
        setLoading(false)
        checkFavorite(res.data.url)
        searchSources(res.data.title)
      } else {
        console.warn('[Detail] getDoubanSubject failed:', res.errorMsg)
        setError(res.errorMsg || '获取详情失败')
        setLoading(false)
        return
      }
    } catch (e) {
      console.error('[Detail] getDoubanSubject error:', e)
      setError('网络错误')
      setLoading(false)
      return
    }
  }

  async function checkFavorite(detailUrl) {
    console.log('[Detail] checkFavorite detailUrl=', detailUrl)
    try {
      const favRes = await api.getFavorites()
      console.log('[Detail] getFavorites response:', favRes)
      if (favRes.isSuccess && favRes.data) {
        const matched = favRes.data.some(f => f.detailUrl === detailUrl)
        console.log('[Detail] isFavorited=', matched)
        setIsFavorited(matched)
      }
    } catch (e) {
      console.error('[Detail] checkFavorite error:', e)
    }
  }

  async function searchSources(title) {
    if (!title) return
    const cleanTitle = title.replace(/[\u200B-\u200F\u2028-\u202F\u2060-\u2069\uFEFF]/g, '').trim()
    const cjkTitle = cleanTitle.match(/^[\u4e00-\u9fff\u3400-\u4dbf·]+/)?.[0]?.trim() || cleanTitle
    console.log('[Detail] searchSources raw title=', JSON.stringify(title), 'cleanTitle=', JSON.stringify(cleanTitle), 'cjkTitle=', JSON.stringify(cjkTitle))

    setSearchLoading(true)
    try {
      console.log('[Detail] api.search cjkTitle=', cjkTitle)
      let res = await api.search(cjkTitle)
      console.log('[Detail] search cjkTitle result:', res)
      if (!res.isSuccess || !res.data?.length) {
        if (cjkTitle !== cleanTitle) {
          console.log('[Detail] cjkTitle no results, retry with cleanTitle=', cleanTitle)
          res = await api.search(cleanTitle)
          console.log('[Detail] search cleanTitle result:', res)
        }
      }
      if (res.isSuccess && res.data?.length) {
        console.log('[Detail] search found', res.data.length, 'results, first=', res.data[0])
        const first = res.data[0]
        console.log('[Detail] api.getDetail url=', first.url, 'sourceName=', first.sourceName, 'title=', cleanTitle)
        const detailRes = await api.getDetail(first.url, first.sourceName || '', cleanTitle)
        console.log('[Detail] getDetail response:', detailRes)
        if (detailRes.isSuccess) {
          console.log('[Detail] getDetail channels:', detailRes.channels?.length || 0)
          setDetailData(detailRes)
        } else {
          console.warn('[Detail] getDetail failed:', detailRes.errorMsg)
        }
      } else {
        console.warn('[Detail] search returned no results')
      }
    } catch (e) {
      console.error('[Detail] searchSources error:', e)
    }
    setSearchLoading(false)
  }

  async function loadPlayer(ep) {
    console.log('[Detail] loadPlayer episode=', ep.title, 'url=', ep.url)
    setActiveEp(ep)
    setPlayerLoading(true)
    setPlayerUrl('')
    try {
      const res = await api.getPlayUrl(ep.url)
      console.log('[Detail] getPlayUrl response:', res)
      if (res.isSuccess) {
        console.log('[Detail] playUrl=', res.url, 'type=', res.type)
        setPlayerUrl(res.url)
        setIsIframe(res.type === 'iframe')
        if (res.type !== 'iframe') {
          setPlayerLoading(false)
          setTimeout(() => initDetailPlayer(res.url, res.type), 0)
          return
        }
      } else {
        console.warn('[Detail] getPlayUrl failed, using ep.url as iframe')
        setPlayerUrl(ep.url)
        setIsIframe(true)
      }
    } catch (e) {
      console.error('[Detail] loadPlayer error:', e)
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
    }).then(() => console.log('[Detail] saveHistory success')).catch((e) => console.error('[Detail] saveHistory error:', e))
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
                const hls = new Hls({
                  maxBufferLength: 10,
                  maxMaxBufferLength: 20,
                  backBufferLength: 30,
                  lowLatencyMode: true,
                  enableWorker: true,
                  startLevel: -1,
                  nudgeOffset: 0.1,
                  nudgeMaxRetry: 5,
                  fragLoadingTimeOut: 20000,
                  fragLoadingMaxRetry: 6,
                  fragLoadingRetryDelay: 1000,
                  manifestLoadingTimeOut: 10000,
                  manifestLoadingMaxRetry: 3,
                  levelLoadingTimeOut: 15000,
                  levelLoadingMaxRetry: 3,
                  abrBandwidthEstimate: 1000000,
                  abrEwmaSlowLive: 3.0,
                  abrEwmaFastLive: 3.0,
                  abrEwmaSlowVoD: 3.0,
                  abrEwmaFastVoD: 3.0,
                  maxAutoLevel: -1,
                  minAutoLevel: 0,
                  stretchShortVideoTrack: true,
                  appendErrorMaxRetry: 3,
                  enableSoftwareAES: false
                })
                hls.loadSource(video.src)
                hls.attachMedia(player.video)
                hls.on(Hls.Events.MANIFEST_PARSED, () => {
                  player.video.play().catch(() => {})
                })
                hls.on(Hls.Events.ERROR, (event, data) => {
                  if (data.fatal) {
                    switch (data.type) {
                      case Hls.ErrorTypes.NETWORK_ERROR:
                        console.warn('[Player] Network error, retrying...')
                        hls.startLoad()
                        break
                      case Hls.ErrorTypes.MEDIA_ERROR:
                        console.warn('[Player] Media error, recovering...')
                        hls.recoverMediaError()
                        break
                      default:
                        console.error('[Player] Fatal error:', data)
                        hls.destroy()
                        break
                    }
                  }
                })
                hls.on(Hls.Events.FRAG_BUFFERED, () => {
                  if (player.video.buffered.length > 0) {
                    const end = player.video.buffered.end(player.video.buffered.length - 1)
                    const current = player.video.currentTime
                    if (end - current > 30) {
                      player.video.buffered.start(0)
                    }
                  }
                })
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
    console.log('[Detail] toggleFavorite current isFavorited=', isFavorited)
    try {
      if (isFavorited) {
        await api.removeFavorite(data?.url || '')
        console.log('[Detail] removeFavorite done')
      } else {
        await api.saveFavorite({
          title: data?.title || '',
          cover: data?.cover || '',
          detailUrl: data?.url || '',
          sourceName: ''
        })
        console.log('[Detail] saveFavorite done')
      }
      setIsFavorited(!isFavorited)
    } catch (e) {
      console.error('[Detail] toggleFavorite error:', e)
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
