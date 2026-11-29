#!/usr/bin/env node
/**
 * 人物故事同步：公众号「人物」合集 → data/stories.json
 *
 * 用法：
 *   node tools/sync-stories.mjs            # 抓最新一页合集（默认仅处理最新 1 页，增量同步近期新故事）
 *   node tools/sync-stories.mjs --all-pages # 翻页抓取合集全部历史文章（130+ 篇）
 *   node tools/sync-stories.mjs --dry-run  # 只看不写
 *   node tools/sync-stories.mjs --no-fetch # 不访问文章页，摘要留空
 *
 * 规则：
 *   - 只追加，不删除、不覆盖已有条目（人工写的 excerpt_en / title_en 会保留）
 *   - 去重：标题相同或链接 key 相同视为同一篇
 *   - 摘要取文章页 og:description，拿不到就留空
 *   - 默认 maxPages=1（只检查合集最新一页 20 篇），避免日常 CI 把 2018-2024 的百余篇无英文翻译历史旧文一次性灌入；
 *     如需回填全部历史合集，显式传 `--all-pages`（可配合 `--max-new N`）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAlbumAll } from './lib/wechat-album.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'data', 'stories.json');
const CONFIG_FILE = path.join(ROOT, 'data', 'wechat.json');
const ALBUM = '3554643453215817739';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const args = (() => {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
})();

/** 每次最多追加多少篇新故事；默认 20（见文件头说明），--max-new all 表示不限 */
const MAX_NEW_DEFAULT = 20;
const maxNew = (() => {
  const raw = args['max-new'];
  if (raw === true) return MAX_NEW_DEFAULT;
  if (String(raw).toLowerCase() === 'all') return Infinity;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : MAX_NEW_DEFAULT;
})();

const fmtDate = (ts) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(Number(ts) * 1000));

function decode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\\x0a/gi, ' ').replace(/\\x26/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normTitle(t) {
  return decode(t).replace(/\s+/g, '').replace(/[丨|｜]/g, '|');
}

async function fetchArticleSummary(url) {
  const resp = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const html = await resp.text();
  const desc = /<meta[^>]+property="og:description"[^>]+content="([^"]*)"/.exec(html);
  const title = /<meta[^>]+property="og:title"[^>]+content="([^"]*)"/.exec(html);
  return {
    excerpt: desc ? decode(desc[1]) : '',
    title: title ? decode(title[1]) : '',
  };
}

async function main() {
  let biz = 'MzAwNDExMDQ3Mw==';
  if (fs.existsSync(CONFIG_FILE)) {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (cfg.biz) biz = cfg.biz;
  }

  const maxPages = args['all-pages'] ? 50 : 1;
  const pageSize = args['all-pages'] ? 20 : 10;
  const { articles: list, articleCount, pages } = await fetchAlbumAll({ biz, albumId: ALBUM, pageSize, maxPages });
  console.log(`人物合集共 ${articleCount == null ? '?' : articleCount} 篇，翻 ${pages} 页拿到 ${list.length} 篇`);

  const data = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { items: [] };
  const items = Array.isArray(data.items) ? data.items : [];
  const seenTitles = new Set(items.map((i) => normTitle(i.title)));

  const pending = [];
  for (const raw of list) {
    const title = decode(raw.title);
    const key = normTitle(title);
    if (!title || seenTitles.has(key)) continue;
    seenTitles.add(key); // 合集内部也去重
    pending.push({ raw, title });
  }
  const capped = Number.isFinite(maxNew) && pending.length > maxNew;
  const take = pending.slice(0, Number.isFinite(maxNew) ? maxNew : pending.length);
  console.log(`合集里缺 ${pending.length} 篇，本次处理 ${take.length} 篇${capped ? '（已按 --max-new 截断）' : ''}`);

  const added = [];
  for (const { raw, title } of take) {
    const url = String(raw.url || '').replace(/^http:/, 'https:').replace(/#rd$/, '');
    let excerpt = '';
    if (!args['no-fetch']) {
      try {
        const s = await fetchArticleSummary(url);
        excerpt = s.excerpt;
      } catch (e) {
        console.warn(`  摘要抓取失败（${title}）：${e.message}`);
      }
    }
    added.push({
      date: raw.create_time ? fmtDate(raw.create_time) : '',
      title,
      title_en: '',
      excerpt,
      excerpt_en: '',
      url,
    });
  }

  console.log(`新增 ${added.length} 篇`);
  added.forEach((a) => console.log(`  + ${a.date}  ${a.title}${a.excerpt ? '  — ' + a.excerpt.slice(0, 24) : ''}`));
  if (capped) {
    console.log(`还有 ${pending.length - take.length} 篇未追加：下次运行会继续（要一次补完用 --max-new all）`);
  }

  if (!added.length) return;
  if (args['dry-run']) { console.log('（--dry-run，未写盘）'); return; }

  const merged = added.concat(items).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  data.items = merged;
  data.updated = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`已写入 data/stories.json（共 ${merged.length} 条）`);
}

main().catch((err) => { console.error('失败：' + err.message); process.exit(1); });
