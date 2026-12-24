/**
 * mainTitleOf — 从豆瓣详情标题中剥离外文原名，只保留中文主名。
 *
 * 背景：/api/douban/subject 返回的 title 常为「中文名 + 空格 + 原名」
 * 拼接（韩剧「梦响年代 천천히 강렬하게」、日剧「某某 某某と某」、
 * 带LTR标记的「名‏」等），详情页 H1 直接展示会中外文混排。
 * 首页列表接口（/api/douban）返回的是纯中文名，不受影响。
 *
 * 规则：
 *   - 按 1 个以上空白切段；首段是中文段且存在外文段（谚文/假名/拉丁）
 *     时，仅保留中文段。
 *   - 中文段 = 含汉字（\u4e00-\u9fff）且不含谚文/假名/拉丁字母——日文
 *     原名常夹汉字（「ある日々」），纯汉字判定会漏；外文字符出现即整段
 *     视为外文。
 *   - 全段都是中文（如「现在就出发 第四季」）或首段即外文（纯英文名
 *     「Friends」）时原样返回，不动。
 *   - 去掉零宽字符与 Bidi 标记（豆瓣 title 尾部常带 U+200E）。
 *
 * @param {string} title
 * @returns {string}
 */
export function mainTitleOf(title) {
  if (!title) return "";
  const cleaned = title.replace(/[\u200B-\u200F\u202A-\u202F\u2060-\u2069\uFEFF]/g, "").trim();
  if (!cleaned) return "";
  const segs = cleaned.split(/\s{1,}/).filter(Boolean);
  if (segs.length <= 1) return cleaned;
  // 中文段判定：含汉字且不含谚文/假名/拉丁字母（日文原名常夹汉字如
  // 「ある日々」，纯汉字判定会漏；谚文/假名出现即整段视为外文原名）。
  const hasHan = (s) => /[\u4e00-\u9fff]/.test(s);
  const isForeign = (s) => /[\uac00-\ud7af\u3040-\u30ff a-zA-Z]/.test(s);
  const isZh = (s) => hasHan(s) && !isForeign(s);
  // 首段必须是中文段才做剥离——纯外文名（首段即外文）不动
  if (!isZh(segs[0])) return cleaned;
  const zhSegs = segs.filter(isZh);
  // 全部是中文段：无外文尾段，原样返回（「现在就出发 第四季」）
  if (zhSegs.length === segs.length) return cleaned;
  // 存在外文段且首段是中文：保留中文段（中文副标题「第三季」不会误删），
  // 丢弃外文段。
  return zhSegs.join(" ");
}
