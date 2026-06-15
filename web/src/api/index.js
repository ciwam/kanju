const API_BASE = '/api';
const DOUBAN_API = 'https://movie.douban.com/j';

async function request(url, options = {}) {
  const resp = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  return resp.json();
}

async function fetchDouban(url) {
  try {
    const resp = await fetch(url);
    return await resp.json();
  } catch {
    return { subjects: [] };
  }
}

export const api = {
  search(keyword, sourceName = '') {
    return request('/search', {
      method: 'POST',
      body: JSON.stringify({ keyword, sourceName })
    });
  },

  getDetail(url, sourceName = '', title = '') {
    return request('/detail', {
      method: 'POST',
      body: JSON.stringify({ url, sourceName, title })
    });
  },

  getPlayUrl(url) {
    return request('/play', {
      method: 'POST',
      body: JSON.stringify({ url })
    });
  },

  getSources() {
    return request('/sources');
  },

  saveSource(source) {
    return request('/sources', {
      method: 'POST',
      body: JSON.stringify(source)
    });
  },

  deleteSource(baseUrl) {
    return request('/sources/delete', {
      method: 'POST',
      body: JSON.stringify({ baseUrl })
    });
  },

  toggleSource(baseUrl) {
    return request('/sources/toggle', {
      method: 'POST',
      body: JSON.stringify({ baseUrl })
    });
  },

  batchSaveSources(sources) {
    return request('/sources/batch', {
      method: 'POST',
      body: JSON.stringify(sources)
    });
  },

  getHistory() {
    return request('/history');
  },

  saveHistory(data) {
    return request('/history', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  getFavorites() {
    return request('/favorites');
  },

  saveFavorite(data) {
    return request('/favorites', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  removeFavorite(detailUrl) {
    return request('/favorites/delete', {
      method: 'POST',
      body: JSON.stringify({ detailUrl })
    });
  },

  getLiveChannels(group) {
    const query = group ? `?group=${encodeURIComponent(group)}` : '';
    return request(`/live${query}`);
  },

  checkLiveChannels() {
    return request('/live/check', { method: 'POST' });
  },

  getDouban(type, tag, limit = 20, start = 0) {
    return request(`/douban?type=${type}&tag=${encodeURIComponent(tag)}&limit=${limit}&start=${start}`);
  },

  getDoubanSubject(id, cover = '') {
    let url = `/douban/subject?id=${id}`
    if (cover) url += `&cover=${encodeURIComponent(cover)}`
    return request(url)
  }
};
