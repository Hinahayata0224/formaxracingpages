#!/usr/bin/env node
/**
 * Bilibili 视频同步与封面生成工具（无第三方 Node 依赖）
 *
 * 用法：
 *   node tools/sync-videos.mjs                      # 刷新 data/videos.json 中全部视频的元数据与本地高画质 WebP 封面
 *   node tools/sync-videos.mjs --add BV1xxxx        # 按 BV 号从 B 站拉取新视频并追加到 data/videos.json（支持 --tag / --tag-en / --title-en）
 *   node tools/sync-videos.mjs --force-images       # 强制重新下载并转换所有视频封面
 *   node tools/sync-videos.mjs --dry-run            # 只打印，不写盘
 *
 * 说明：
 *   - 调用 B 站公开免登录接口 https://api.bilibili.com/x/web-interface/view?bvid=<BV号>
 *   - 自动下载原分辨率高清封面（无缩放或最高 1920px 宽，WebP quality=92），保存到 image/videos/<bvid>.webp，彻底绕开 B 站 Referer 防盗链
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'data', 'videos.json');
const IMG_DIR = path.join(ROOT, 'image', 'videos');
const CHANNEL_UID = '398023708';
const CHANNEL_URL = 'https://space.bilibili.com/398023708';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const fmtDate = (ts) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(Number(ts) * 1000));

/* B 站风控：机房 IP 直接打 API 会 412，先访问首页拿 buvid3 等 cookie */
let BILI_COOKIE = '';
async function ensureBiliCookie(force) {
  if (BILI_COOKIE && !force) return;
  try {
    const r = await fetch('https://www.bilibili.com/', {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' },
    });
    const list = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
    const want = ['buvid3', 'buvid4', 'b_nut', '_uuid'];
    const parts = [];
    for (const c of list) {
      const kv = String(c).split(';')[0];
      const name = kv.split('=')[0];
      if (want.includes(name)) parts.push(kv);
    }
    BILI_COOKIE = parts.join('; ');
    if (!BILI_COOKIE) console.warn('  ⚠ 未取到 B 站 cookie，继续尝试请求 API');
  } catch (e) {
    console.warn('  ⚠ 获取 B 站 cookie 失败：' + e.message);
  }
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

async function fetchBiliView(bvid) {
  const url = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`;
  // 先用首页拿 buvid3 等 cookie：机房 IP 直接请求 API 会被 412 风控
  await ensureBiliCookie();
  const headers = {
    'User-Agent': UA,
    'Referer': 'https://www.bilibili.com/',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };
  if (BILI_COOKIE) headers.Cookie = BILI_COOKIE;
  let resp = await fetch(url, { headers });
  if (resp.status === 412) {
    BILI_COOKIE = '';
    await ensureBiliCookie(true);
    if (BILI_COOKIE) headers.Cookie = BILI_COOKIE;
    resp = await fetch(url, { headers });
  }
  if (!resp.ok) throw new Error(`HTTP ${resp.status} (${bvid})`);
  const json = await resp.json();
  if (json.code !== 0 || !json.data) {
    throw new Error(`Bilibili API code=${json.code} msg=${json.message || ''} (${bvid})`);
  }
  const d = json.data;
  return {
    bvid: d.bvid || bvid,
    aid: d.aid,
    cid: d.cid,
    title: String(d.title || '').trim(),
    desc: String(d.desc || '').replace(/\s+/g, ' ').trim(),
    date: d.pubdate ? fmtDate(d.pubdate) : '',
    duration: fmtDuration(d.duration),
    durationSec: Number(d.duration) || 0,
    pic: String(d.pic || '').replace(/^http:/, 'https:'),
    views: d.stat && d.stat.view ? Number(d.stat.view) : 0,
  };
}

async function downloadFile(url, dest) {
  const resp = await fetch(url, {
    headers: { 'User-Agent': UA, 'Referer': 'https://www.bilibili.com/' },
  });
  if (!resp.ok) throw new Error(`下载封面失败 HTTP ${resp.status}`);
  fs.writeFileSync(dest, Buffer.from(await resp.arrayBuffer()));
}

/**
 * 将下载的原图转换为高画质 16:9 WebP（保留原始高清分辨率，上限 1920×1080，quality=92）
 */
function convertToHighQualityWebp(srcAbs, webpAbs) {
  // 优先使用 Python Pillow，居中裁剪为标准 16:9 高清画幅并以 quality=92 输出
  const pyCode = [
    'import sys',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'w, h = im.size',
    'target_ratio = 16 / 9',
    'cur_ratio = w / h',
    'if abs(cur_ratio - target_ratio) > 0.02:',
    '    if cur_ratio > target_ratio:',
    '        nw = int(h * target_ratio)',
    '        left = (w - nw) // 2',
    '        im = im.crop((left, 0, left + nw, h))',
    '    else:',
    '        nh = int(w / target_ratio)',
    '        top = (h - nh) // 2',
    '        im = im.crop((0, top, w, top + nh))',
    'w, h = im.size',
    'if w > 1920:',
    '    im = im.resize((1920, 1080), Image.Resampling.LANCZOS)',
    'im.save(sys.argv[2], "WEBP", quality=92, method=6)',
  ].join('\n');

  for (const bin of ['python', 'python3', 'py']) {
    const r = spawnSync(bin, ['-c', pyCode, srcAbs, webpAbs], { stdio: 'ignore' });
    if (r.status === 0 && fs.existsSync(webpAbs) && fs.statSync(webpAbs).size > 0) {
      try { fs.unlinkSync(srcAbs); } catch {}
      return true;
    }
  }

  // Fallback: cwebp
  const c = spawnSync('cwebp', ['-quiet', '-q', '92', srcAbs, '-o', webpAbs], { stdio: 'ignore' });
  if (c.status === 0 && fs.existsSync(webpAbs) && fs.statSync(webpAbs).size > 0) {
    try { fs.unlinkSync(srcAbs); } catch {}
    return true;
  }
  return false;
}

const DEFAULT_ITEMS = [
  {
    bvid: 'BV1QFkYBSEk5',
    featured: true,
    promo: true,
    tag: '年度宣传片',
    tag_en: 'Team Showreel',
  },
  {
    bvid: 'BV1x412zgEj3',
    tag: '2026 赛场实录',
    tag_en: 'FSAC 2026 Onboard',
  },
  {
    bvid: 'BV1Lhxc6wEXs',
    tag: '2026 新车发布',
    tag_en: '2026 Launch Teaser',
  },
  {
    bvid: 'BV1sHQ7BXE4J',
    tag: '2026 赛道冬测',
    tag_en: '2026 Winter Testing',
  },
  {
    bvid: 'BV1CvZ7BvE3A',
    tag: '赛季纪录片',
    tag_en: 'Season Documentary',
  },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dry = !!args['dry-run'];
  const forceImages = !!args['force-images'];

  let payload = fs.existsSync(DATA_FILE)
    ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    : { updated: '', uid: CHANNEL_UID, channelUrl: CHANNEL_URL, promoBvid: 'BV1QFkYBSEk5', items: DEFAULT_ITEMS };

  let items = Array.isArray(payload.items) && payload.items.length ? payload.items : DEFAULT_ITEMS.slice();

  if (args.add && typeof args.add === 'string') {
    const bvid = args.add.trim();
    if (!items.some((x) => x.bvid === bvid)) {
      items.unshift({
        bvid,
        tag: args.tag || '车队视频',
        tag_en: args['tag-en'] || 'Team Video',
        title: '',
        title_en: args['title-en'] || '',
        desc: '',
        desc_en: args['desc-en'] || '',
      });
    }
  }

  fs.mkdirSync(IMG_DIR, { recursive: true });

  for (const item of items) {
    console.log(`拉取 ${item.bvid} …`);
    const meta = await fetchBiliView(item.bvid);
    // 严格保持 B 站原生标题与描述文字，不做任何人工改写
    item.title = meta.title;
    item.desc = meta.desc === '-' ? '' : meta.desc;
    delete item.rawTitle;
    delete item.title_en;
    delete item.desc_en;
    item.cid = meta.cid;
    item.date = meta.date;
    item.duration = meta.duration;
    item.views = meta.views;

    const webpRel = `image/videos/${item.bvid}.webp`;
    const webpAbs = path.join(ROOT, webpRel);
    if (!dry && (forceImages || !fs.existsSync(webpAbs))) {
      const tmpJpg = path.join(IMG_DIR, `${item.bvid}.tmp.jpg`);
      await downloadFile(meta.pic, tmpJpg);
      const ok = convertToHighQualityWebp(tmpJpg, webpAbs);
      if (ok) {
        const kb = (fs.statSync(webpAbs).size / 1024).toFixed(1);
        console.log(`  ✓ 封面已生成 ${webpRel} (${kb} KB)`);
      } else {
        console.warn(`  ⚠ WebP 转换失败，保留原图`);
      }
    }
    item.cover = webpRel;
    item.url = `https://www.bilibili.com/video/${item.bvid}/`;
  }

  payload = {
    updated: fmtDate(Date.now() / 1000),
    uid: CHANNEL_UID,
    channelUrl: CHANNEL_URL,
    promoBvid: payload.promoBvid || 'BV1QFkYBSEk5',
    items,
  };

  if (dry) {
    console.log('(--dry-run，未写盘)');
    return;
  }

  fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`已写入 data/videos.json（共 ${items.length} 部视频）`);
}

main().catch((err) => {
  console.error('失败：' + err.message);
  process.exit(1);
});
