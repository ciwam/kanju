const API_BASE = '/api'

export class ServerError extends Error {
  constructor(message = '服务器连接失败') {
    super(message)
    this.name = 'ServerError'
  }
}

let onErrorCallback = null

export function setOnErrorCallback(callback) {
  onErrorCallback = callback
}

function notifyError() {
  if (onErrorCallback) onErrorCallback()
}

async function request(url, options = {}) {
  let resp
  try {
    resp = await fetch(`${API_BASE}${url}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    })
  } catch (e) {
    notifyError()
    throw new ServerError('无法连接到服务器，请检查后端服务是否启动')
  }

  if (!resp.ok) {
    notifyError()
    throw new ServerError(`服务器错误: ${resp.status}`)
  }

  try {
    return await resp.json()
  } catch {
    notifyError()
    throw new ServerError('服务器响应格式错误')
  }
}

export const api = {
  search(keyword, sourceName = '') {
    return request('/search', {
      method: 'POST',
      body: JSON.stringify({ keyword, sourceName })
    })
  },

  getDetail(url, sourceName = '', title = '') {
    return request('/detail', {
      method: 'POST',
      body: JSON.stringify({ url, sourceName, title })
    })
  },

  getPlayUrl(url) {
    return request('/play', {
      method: 'POST',
      body: JSON.stringify({ url })
    })
  },

  getSources() {
    return request('/sources')
  },

  saveSource(source) {
    return request('/sources', {
      method: 'POST',
      body: JSON.stringify(source)
    })
  },

  deleteSource(baseUrl) {
    return request('/sources/delete', {
      method: 'POST',
      body: JSON.stringify({ baseUrl })
    })
  },

  toggleSource(baseUrl) {
    return request('/sources/toggle', {
      method: 'POST',
      body: JSON.stringify({ baseUrl })
    })
  },

  batchSaveSources(sources) {
    return request('/sources/batch', {
      method: 'POST',
      body: JSON.stringify(sources)
    })
  },

  getHistory() {
    return request('/history')
  },

  saveHistory(data) {
    return request('/history', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  getFavorites() {
    return request('/favorites')
  },

  saveFavorite(data) {
    return request('/favorites', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  removeFavorite(detailUrl) {
    return request('/favorites/delete', {
      method: 'POST',
      body: JSON.stringify({ detailUrl })
    })
  },

  getLiveChannels(group) {
    const query = group ? `?group=${encodeURIComponent(group)}` : ''
    return request(`/live${query}`)
  },

  checkLiveChannels() {
    return request('/live/check', { method: 'POST' })
  },

  getDouban(type, tag, limit = 20, start = 0) {
    return request(`/douban?type=${type}&tag=${encodeURIComponent(tag)}&limit=${limit}&start=${start}`)
  },

  getDoubanSubject(id, cover = '') {
    let url = `/douban/subject?id=${id}`
    if (cover) url += `&cover=${encodeURIComponent(cover)}`
    return request(url)
  }
}
