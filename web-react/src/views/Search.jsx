import { useState, useEffect } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { VideoIcon } from '../components/icons'

export default function Search() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [keyword, setKeyword] = useState(searchParams.get('q') || '')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  const query = searchParams.get('q') || ''

  useEffect(() => {
    if (query) {
      setKeyword(query)
      doSearch(query)
    }
  }, [query])

  async function doSearch(kw) {
    const searchKeyword = kw || keyword
    if (!searchKeyword.trim()) return

    setLoading(true)
    setSearched(true)
    try {
      const data = await api.search(searchKeyword.trim())
      if (data.isSuccess && data.data) {
        setResults(data.data)
      } else {
        setResults([])
      }
    } catch (e) {
      console.error('Search failed:', e)
      setResults([])
    }
    setLoading(false)
  }

  function handleSubmit(e) {
    e.preventDefault()
    setSearchParams({ q: keyword.trim() })
  }

  function openDetail(item) {
    navigate(`/detail?url=${encodeURIComponent(item.url)}&title=${encodeURIComponent(item.title)}&source=${encodeURIComponent(item.sourceName || '')}`)
  }

  return (
    <div className="page">
      <div className="search-page">
        <form className="search-bar" onSubmit={handleSubmit}>
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            type="text"
            placeholder="输入影片名称搜索..."
            autoFocus
          />
          <button type="submit">搜索</button>
        </form>

        {loading && <div className="loading">搜索中...</div>}

        {!loading && searched && results.length === 0 && (
          <div className="empty-tip">未找到相关影片</div>
        )}

        {results.length > 0 && (
          <div className="grid-5">
            {results.map((item, idx) => (
              <div key={`${item.sourceName || ''}-${item.url || idx}`} className="video-card" onClick={() => openDetail(item)}>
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
                </div>
                <div className="card-info">
                  <div className="card-title">{item.title}</div>
                  {item.sourceName && <div className="card-source">{item.sourceName}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
