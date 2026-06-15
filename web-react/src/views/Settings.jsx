import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../components/AuthContext'
import { UserIcon } from '../components/icons'

export default function Settings() {
  const [sources, setSources] = useState([])
  const [loading, setLoading] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [importJson, setImportJson] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [toastMsg, setToastMsg] = useState('')
  const toastTimerRef = useRef(null)
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    loadSources()
    return () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current) }
  }, [])

  async function loadSources() {
    setLoading(true)
    try {
      const data = await api.getSources()
      setSources(data.isSuccess ? (data.data || []) : [])
    } catch (e) {
      console.error('Failed to load sources:', e)
    }
    setLoading(false)
  }

  async function toggleSource(baseUrl) {
    try {
      await api.toggleSource(baseUrl)
      loadSources()
    } catch (e) {
      console.error('Failed to toggle source:', e)
    }
  }

  async function deleteSource(baseUrl) {
    try {
      await api.deleteSource(baseUrl)
      setConfirmDelete(null)
      loadSources()
    } catch (e) {
      console.error('Failed to delete source:', e)
    }
  }

  function showToast(msg) {
    setToastMsg(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 3000)
  }

  async function importSources() {
    try {
      const parsed = JSON.parse(importJson)
      const sourcesArr = Array.isArray(parsed) ? parsed : [parsed]
      const valid = sourcesArr.filter(s => s && typeof s === 'object' && s.baseUrl && typeof s.baseUrl === 'string')
      if (valid.length === 0) {
        showToast('未找到有效的站源数据')
        return
      }
      await api.batchSaveSources(valid)
      setShowImport(false)
      setImportJson('')
      loadSources()
    } catch {
      showToast('JSON 格式错误')
    }
  }

  function exportSources() {
    const json = JSON.stringify(sources, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'tita-sources.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (loading) return <div className="loading">加载中...</div>

  return (
    <div className="page settings-page">
      <div className="settings-header">
        <h2>设置</h2>
      </div>

      <div className="settings-section">
        <div className="section-header">
          <h3>用户</h3>
        </div>
        {user ? (
          <div className="user-card">
            <div className="user-card-info">
              <span className="user-avatar-lg">{user.username[0].toUpperCase()}</span>
              <div>
                <div className="user-card-name">{user.username}</div>
                <div className="user-card-role">{user.role === 'admin' ? '管理员' : '普通用户'}</div>
              </div>
            </div>
            <button className="btn-outline" onClick={() => { logout(); navigate('/') }}>退出登录</button>
          </div>
        ) : (
          <Link to="/login" className="user-card user-card-guest">
            <UserIcon size={32} color="var(--text3)" strokeWidth={1.5} />
            <span>点击登录</span>
          </Link>
        )}
      </div>

      <div className="settings-section">
        <div className="section-header">
          <h3>站源管理</h3>
          <div className="section-actions">
            <button className="btn-outline" onClick={() => setShowImport(true)}>导入</button>
            <button className="btn-outline" onClick={exportSources}>导出</button>
          </div>
        </div>

        {sources.length > 0 ? (
          <div className="source-list">
            {sources.map((s) => (
              <div key={s.baseUrl} className="source-item">
                <div className="source-info">
                  <div className="source-name">{s.name || s.baseUrl}</div>
                  <div className="source-url">{s.baseUrl}</div>
                </div>
                <div className="source-actions">
                  <button
                    className={`btn-toggle ${s.enabled ? 'active' : ''}`}
                    onClick={() => toggleSource(s.baseUrl)}
                  >
                    {s.enabled ? '已启用' : '已禁用'}
                  </button>
                  <button className="btn-del" onClick={() => setConfirmDelete(s.baseUrl)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-tip">暂无站源，请导入</div>
        )}
      </div>

      {showImport && (
        <div className="modal-overlay" onClick={() => setShowImport(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>导入站源</h3>
            <textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder="粘贴站源 JSON..."
            />
            <div className="modal-buttons">
              <button className="btn-cancel" onClick={() => setShowImport(false)}>取消</button>
              <button className="btn-confirm" onClick={importSources}>导入</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>确认删除</h3>
            <p>确定要删除这个站源吗？</p>
            <div className="modal-buttons">
              <button className="btn-cancel" onClick={() => setConfirmDelete(null)}>取消</button>
              <button className="btn-confirm" onClick={() => deleteSource(confirmDelete)}>删除</button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="toast">
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  )
}
