/**
 * 微信合集（mp/appmsgalbum?action=getalbum）通用抓取：完整分页。
 *
 * 为什么需要这个模块（2026-11 实测合集 3561905531105263626）：
 *   1. 接口默认 `count=10`，只返回「最新 10 篇」；同一合集的真实总篇数在
 *      `getalbum_resp.base_info.article_count`（该合集为 108），必须自己翻页才能拿全。
 *   2. `count` 上限是 20：传 `count=50` 也只回 20 篇。
 *   3. 合集默认顺序是「新 → 旧」（`is_reverse` 缺省 = 0）。所以 `count=10` 拿到的
 *      恰好是最新的 10 篇 —— 2026 赛季正好是 DAY 0×2 + DAY 1×2 + … + DAY 4×2 = 10 篇，
 *      于是 DAY 5 / DAY 6 全被截断在第二页。
 *   4. 翻页游标是上一页最后一篇的 (msgid, itemidx)：
 *      `&begin_msgid=<msgid>&begin_itemidx=<itemidx>`；
 *      `getalbum_resp.continue_flag === '1'` 表示还有下一页（'0' 表示到底）。
 *   5. `is_reverse=1` 是「旧 → 新」，只影响顺序，不改变截断问题；
 *      合集网页 HTML 里同样只渲染第一页 10 篇（`data-title` 只有 10 个），
 *      所以「抓 HTML」比抓接口漏得更多，只能当兜底。
 *
 * 用法：
 *   import { fetchAlbumAll } from './lib/wechat-album.mjs';
 *   const { articles, articleCount, pages } = await fetchAlbumAll({ biz, albumId });
 *   // articles：接口原始条目（含 title / create_time / msgid / itemidx / url / cover_img_1_1 …）
 *   //           顺序同接口：新 → 旧；已按 msgid:itemidx 去重
 */

export const WX_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/** 接口单页上限实测为 20（传更大值也只回 20 篇） */
export const ALBUM_PAGE_SIZE = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildUrl(biz, albumId, { count, beginMsgid, beginItemidx, isReverse }) {
  let url = 'https://mp.weixin.qq.com/mp/appmsgalbum?action=getalbum'
    + `&__biz=${encodeURIComponent(biz)}&album_id=${encodeURIComponent(albumId)}&f=json&count=${count}`;
  if (beginMsgid) url += `&begin_msgid=${encodeURIComponent(beginMsgid)}&begin_itemidx=${encodeURIComponent(beginItemidx)}`;
  if (isReverse) url += '&is_reverse=1';
  return url;
}

/**
 * 抓取整个合集的全部文章（自动翻页）。
 *
 * @param {object} opts
 * @param {string} opts.biz        公众号 __biz
 * @param {string} opts.albumId    合集 album_id
 * @param {number} [opts.pageSize] 单页条数（≤20，默认 20）
 * @param {number} [opts.maxPages] 翻页上限保护（默认 60，够 1200 篇）
 * @param {(msg:string)=>void} [opts.log] 进度日志，传 null 静默
 * @returns {Promise<{articles: object[], articleCount: number|null, pages: number}>}
 */
export async function fetchAlbumAll({
  biz,
  albumId,
  pageSize = ALBUM_PAGE_SIZE,
  maxPages = 60,
  ua = WX_UA,
  log = console.log,
}) {
  if (!biz || !albumId) throw new Error('fetchAlbumAll 缺少 biz 或 albumId');
  const count = Math.min(Math.max(1, Number(pageSize) || ALBUM_PAGE_SIZE), ALBUM_PAGE_SIZE);

  const seen = new Map(); // msgid:itemidx -> item，保持接口顺序
  let articleCount = null;
  let pages = 0;
  let continueFlag = '1';
  let beginMsgid = '';
  let beginItemidx = '';
  let retried = 0;

  while (continueFlag === '1' && pages < maxPages) {
    const url = buildUrl(biz, albumId, { count, beginMsgid, beginItemidx });
    let json;
    try {
      const resp = await fetch(url, { headers: { 'User-Agent': ua } });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const text = await resp.text();
      try { json = JSON.parse(text); } catch { throw new Error('接口未返回 JSON（可能被风控）'); }
    } catch (e) {
      // 网络抖动/风控重试一次
      if (retried < 2) { retried++; await sleep(1200); continue; }
      throw new Error(`合集 ${albumId} 第 ${pages + 1} 页抓取失败：${e.message}`);
    }
    retried = 0;

    if (json.base_resp && json.base_resp.ret !== 0) {
      throw new Error('合集接口 ret=' + json.base_resp.ret + (json.base_resp.errmsg ? ' ' + json.base_resp.errmsg : ''));
    }

    const r = json.getalbum_resp || {};
    if (articleCount === null && r.base_info && r.base_info.article_count != null) {
      const n = Number(r.base_info.article_count);
      if (Number.isFinite(n)) articleCount = n;
    }

    const list = Array.isArray(r.article_list) ? r.article_list : [];
    pages++;
    for (const it of list) {
      if (!it || it.msgid == null) continue;
      seen.set(String(it.msgid) + ':' + String(it.itemidx), it);
    }
    if (log) log(`  合集第 ${pages} 页：${list.length} 篇（累计去重 ${seen.size}${articleCount ? '/' + articleCount : ''} 篇，continue_flag=${r.continue_flag}）`);

    continueFlag = String(r.continue_flag == null ? '0' : r.continue_flag);
    if (continueFlag !== '1') break;
    if (!list.length) break;

    const last = list[list.length - 1];
    const nextMsgid = String(last.msgid);
    const nextItemidx = String(last.itemidx);
    // 游标不前进 = 服务端忽略了翻页参数，直接停下，避免死循环
    if (nextMsgid === beginMsgid && nextItemidx === beginItemidx) {
      if (log) log('  ⚠ 翻页游标未前进，停止翻页（接口可能忽略了 begin_msgid）');
      break;
    }
    beginMsgid = nextMsgid;
    beginItemidx = nextItemidx;
  }

  const articles = [...seen.values()];
  if (articleCount != null && articles.length < articleCount && log) {
    log(`  ⚠ 只取到 ${articles.length} / ${articleCount} 篇，可能触发了翻页上限或风控`);
  }
  return { articles, articleCount, pages };
}
