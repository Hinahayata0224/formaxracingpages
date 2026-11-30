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
  const resp = await fetch(url, {
    headers: { 'User-Agent': UA, 'Referer': 'https://www.bilibili.com/' },
  });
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
    title: '此心与生俱来丨华南理工 Formax 方程式赛场燃向短片',
    title_en: 'Born With This Heart — SCUT Formax Racing Circuit Showreel',
    desc: '从车间彻夜轰鸣的碳纤维打磨与代码调试，到合肥赛场引擎与电机的全速嘶吼——敢拼敢赢，精益求精，此心与生俱来。',
    desc_en: 'From late-night carbon layups and code debugging in the workshop to full-throttle runs on the Hefei circuit — dare to fight, dare to win; this passion is born within us.',
  },
  {
    bvid: 'BV1x412zgEj3',
    tag: '2026 赛场实录',
    tag_en: 'FSAC 2026 Onboard',
    title: '【FSAC 2026】无人方程式 AF26 高速循迹逐星三圈（全国亚军）',
    title_en: 'FSAC 2026 — Driverless AF26 Trackdrive 3-Lap Onboard (National Runner-Up)',
    desc: '2026 赛季中国大学生无人驾驶方程式大赛高速循迹赛项实录，A-Future 26 稳定完成建图与高速控车，斩获全国亚军。',
    desc_en: 'Full trackdrive onboard from Formula Student Autonomous China 2026 as A-Future 26 maps and attacks the circuit to claim National Runner-Up.',
  },
  {
    bvid: 'BV1Lhxc6wEXs',
    tag: '2026 新车发布',
    tag_en: '2026 Launch Teaser',
    title: '驰候君临丨2026 赛季 EF26 & AF26 新车发布会概念先导片',
    title_en: 'Ready to Reign — 2026 Season EF26 & AF26 New Car Launch Teaser',
    desc: '第十二代电动方程式赛车 E-Future 26 与第七代无人驾驶赛车 A-Future 26 破茧而出，双车同台亮相。',
    desc_en: 'Unveiling our 12th-gen electric car E-Future 26 and 7th-gen driverless car A-Future 26.',
  },
  {
    bvid: 'BV1sHQ7BXE4J',
    tag: '2026 赛道冬测',
    tag_en: '2026 Winter Testing',
    title: '回顾丨2026 赛季电动方程式赛车冬测动态跑动集锦',
    title_en: 'Recap — 2026 Electric Formula Car Winter Track Testing',
    desc: '四轮边电机与扭矩矢量控制（TVC）赛道实测，每一次出弯与制动都在为新赛季积累关键动力学数据。',
    desc_en: 'Four in-wheel motors and torque vectoring put to the test on track, gathering crucial vehicle dynamics data.',
  },
  {
    bvid: 'BV1CvZ7BvE3A',
    tag: '赛季纪录片',
    tag_en: 'Season Documentary',
    title: '竞速·热爱丨华南理工大学 Formax 方程式赛车队赛季纪录片',
    title_en: 'Racing & Passion — SCUT Formax Racing Team Season Documentary',
    desc: '16 分钟深度纪实，记录华工赛车手与工程师们一年四季的造车故事、赛场悲喜与薪火相传。',
    desc_en: 'A 16-minute documentary capturing a full year of engineering grit, trackside emotion, and generational legacy.',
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
    if (!item.title) item.title = meta.title;
    item.rawTitle = meta.title;
    item.cid = meta.cid;
    item.date = meta.date;
    item.duration = meta.duration;
    item.views = meta.views;
    if (!item.desc && meta.desc) item.desc = meta.desc;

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
