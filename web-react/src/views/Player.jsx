import { useState, useEffect, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import DPlayer from 'dplayer'
import { api } from '../api'

export default function Player() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const dpRef = useRef(null)
  const containerRef = useRef(null)
  const saveChainRef = useRef(Promise.resolve())

  const url = searchParams.get('url') || ''
  const title = searchParams.get('title') || ''
  const videoTitle = searchParams.get('videoTitle') || ''
  const sourceUrl = searchParams.get('sourceUrl') || ''
  const cover = searchParams.get('cover') || ''
  const startPos = parseInt(searchParams.get('startPos')) || 0

  const [playerUrl, setPlayerUrl] = useState('')
  const [playerLoading, setPlayerLoading] = useState(true)
  const [isIframe, setIsIframe] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!url) {
      setError('缺少播放地址')
      setPlayerLoading(false)
      return
    }
    loadPlayer()
    return () => { if (dpRef.current) { dpRef.current.destroy(); dpRef.current = null } }
  }, [url])

  async function loadPlayer() {
    setPlayerLoading(true)
    try {
      const res = await api.getPlayUrl(url)
      if (res.isSuccess) {
        setPlayerUrl(res.url)
        setIsIframe(res.type === 'iframe')
        if (res.type !== 'iframe') {
          setPlayerLoading(false)
          setTimeout(() => initPlayer(res.url, res.type), 0)
          return
        }
      } else {
        setPlayerUrl(url)
        setIsIframe(true)
      }
    } catch {
      setPlayerUrl(url)
      setIsIframe(true)
    }
    setPlayerLoading(false)
  }

  function initPlayer(videoUrl, type) {
    const container = containerRef.current
    if (!container) return
    if (dpRef.current) { dpRef.current.destroy(); dpRef.current = null }
    container.innerHTML = ''

    import('dplayer').then(({ default: DPlayer }) => {
      const video = { url: videoUrl, type: 'auto' }
      if (type === 'm3u8' || videoUrl.includes('.m3u8')) {
        video.type = 'customHls'
        import('hls.js').then(({ default: Hls }) => {
          window.Hls = Hls
          dpRef.current = new DPlayer({ container, video, autoplay: true })
          setupEvents()
          if (startPos > 0 && dpRef.current.video) {
            dpRef.current.video.currentTime = startPos
          }
        })
        return
      }
      dpRef.current = new DPlayer({ container, video, autoplay: true })
      setupEvents()
      if (startPos > 0 && dpRef.current.video) {
        dpRef.current.video.currentTime = startPos
      }
    })
  }

  function setupEvents() {
    if (!dpRef.current) return
    dpRef.current.on('pause', () => {
      if (dpRef.current?.video) saveProgress()
    })
    dpRef.current.on('error', () => {
      setIsIframe(true)
      setPlayerUrl(url)
    })
  }

  function saveProgress() {
    if (!dpRef.current?.video) return
    saveChainRef.current = saveChainRef.current.then(() =>
      api.saveHistory({
        title: videoTitle || title,
        cover,
        sourceName: '',
        sourceUrl,
        episodeTitle: title,
        playUrl: url,
        position: Math.floor(dpRef.current.video.currentTime || 0),
        duration: Math.floor(dpRef.current.video.duration || 0)
      })
    ).catch((e) => console.error('Failed to save progress:', e))
  }

  useEffect(() => {
    const interval = setInterval(() => { if (dpRef.current?.video) saveProgress() }, 15000)
    const handleBeforeUnload = () => { if (dpRef.current?.video) saveProgress() }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      clearInterval(interval)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (dpRef.current?.video) saveProgress()
    }
  }, [])

  if (error) {
    return (
      <div className="page error-box">
        <p>{error}</p>
        <button className="back-btn" onClick={() => navigate(-1)}>返回</button>
      </div>
    )
  }

  return (
    <div className="player-page">
      <div className="player-header">
        <button className="back-btn" onClick={() => navigate(-1)}>← 返回</button>
        <span className="player-title">{videoTitle || title}</span>
      </div>
      <div className="player-container">
        {playerLoading ? (
          <div className="player-loading">加载中...</div>
        ) : isIframe ? (
          <iframe
            src={playerUrl}
            className="player-iframe"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            title="视频播放器"
          />
        ) : (
          <div ref={containerRef} className="dplayer-container" />
        )}
      </div>
    </div>
  )
}
