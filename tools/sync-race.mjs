#!/usr/bin/env node
/**
 * 赛场动态同步：从公众号「赛场动态」合集抓取文章，按比赛日 × 两辆车写入 data/race-days.json
 *
 * 用法：
 *   node tools/sync-race.mjs                 # 抓取并写回
 *   node tools/sync-race.mjs --dry-run       # 只打印，不写盘
 *   node tools/sync-race.mjs --expect 7      # 假定本届共 7 个比赛日；合集里没有的 DAY 写成「敬请期待」
 *   node tools/sync-race.mjs --no-images     # 不下载封面
 *   node tools/sync-race.mjs --force-images  # 忽略本地缓存，重下全部封面
 *
 * 规则：
 *   - 合集是跨年度的（同一合集里同时躺着 2024/2025/2026 的文章）：只保留最新年度
 *     （所有文章日期 + 已有数据日期里最大的 4 位 YYYY），旧年度条目一律剔除，
 *     不会再把两个年度的 DAY 混进同一个 JSON。
 *   - 同一天同一辆车的文章 key 没变 → 视为同一篇文章，沿用记录（含 title_en）与本地封面；
 *     key 变了（新一年同一 DAY 换了新文章）→ 视为新文章，必须重下 it.cover 覆盖封面，
 *     否则会把去年的 day1-ev.webp 当成本届封面用。
 *   - 文章短语没变（short 相同）时继承已有 title_en；也可由内置短语表自动拼出英文标题。
 *     已经补好的 title_en 在重跑时不会被抹掉。
 *   - 封面下载到 image/race/day{N}-{ev|av}.jpg，再转 560px 宽 webp：
 *     cwebp → python + Pillow → ffmpeg 依次尝试（CI 装了 cwebp；本地 Windows 没装也能出 webp）。
 *   - 合集必须翻页：接口默认只回最新 10 篇，且顺序是「新 → 旧」，所以 count=10 时
 *     2026 赛季恰好停在 DAY 4（DAY 0×2 + DAY 1~4×2 = 10 篇），DAY 5 / DAY 6 被截断。
 *     现在统一走 tools/lib/wechat-album.mjs 的 fetchAlbumAll()，按
 *     begin_msgid / begin_itemidx 翻页到 continue_flag=0，拿到合集全部文章。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fetchAlbumAll } from './lib/wechat-album.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'data', 'race-days.json');
const CONFIG_FILE = path.join(ROOT, 'data', 'wechat.json');
const IMG_DIR = path.join(ROOT, 'image', 'race');
const DEFAULT_ALBUM = '3561905531105263626';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/** 封面目标宽度（webp） */
const WEBP_WIDTH = 560;
const WEBP_QUALITY = 82;

/** 常见赛场动态短语 → 英文，仅用于「没有历史 title_en 可用」时自动拼标题；对不上就留空
 *
 *  动态赛项一律用 FSAE 官方规则里的英文赛项名，不要用字面直译：
 *    八字绕环 → Skidpad        高速避障 → Autocross      高速循迹 → Trackdrive
 *    直线加速 → Acceleration   耐久/耐久测试 → Endurance
 *    操控性测试（电车与无人车同名）→ Autocross
 *  （无人车的「有人操纵性测试」在规则里就是 manned autocross，同样译 Autocross） */
const PHRASE_EN = {
  '赛场・启幕': 'Opening Day at the Circuit',
  '赛场·启幕': 'Opening Day at the Circuit',
  启幕: 'Opening Day at the Circuit',
  车手逃生: 'Driver Egress Test',
  电池箱检查: 'Battery Box Inspection',
  开幕式: 'Opening Ceremony',
  箱检: 'Accumulator Box Inspection',
  机械检: 'Mechanical Inspection',
  电气检查: 'Electrical Inspection',
  电检: 'Electrical Inspection',
  设计答辩: 'Design Presentation',
  静态答辩: 'Static Design Presentation',
  成本商业答辩: 'Cost & Business Presentation',
  逐项核验: 'Item-by-Item Inspection',
  整装待发: 'Ready to Race',
  蓄能竞速: 'Charged Up to Race',
  答辩决赛: 'Design Final Presentation',
  答辩: 'Design Presentation',
  制动测试: 'Brake Test',
  八字绕环: 'Skidpad',
  无人八字: 'Driverless Skidpad',
  直线加速: 'Acceleration',
  高速避障: 'Autocross',
  高避: 'Autocross',
  高速循迹: 'Trackdrive',
  高速跑动: 'High-Speed Running',
  跑动: 'Track Running',
  耐久: 'Endurance',
  耐久测试: 'Endurance',
  颁奖典礼: 'Awards Ceremony',
  颁奖: 'Awards Ceremony',
  操控性测试: 'Autocross',
  有人操纵性测试: 'Autocross',
  操纵性测试: 'Autocross',
  侧倾测试: 'Tilt Test',
  淋雨检: 'Rain Test',
  无人检: 'Driverless Inspection',
  无人系统检: 'Driverless System Inspection',
  过关完成: 'All Checks Passed',
  车检: 'Technical Inspection',
  车检和设计答辩: 'Technical Inspection & Design Presentation',
  报告: 'Reports',
  检测: 'Inspection',
  注册: 'Registration',
};

/**
 * 整条短语本身就是一句口号/成语（如 2026 DAY 6 的「尽我所能，敬我所不能」）时，
 * 按「·」拆片段查 PHRASE_EN 必然查空，只能用整句对应表兜底。
 * key = 标题去掉「FSEC DAY N丨」之后的 short 原文。
 */
const SHORT_EN = {
  '尽我所能，敬我所不能': 'Giving Our All, Respecting Every Limit',
  '功不唐捐，玉汝于成': 'No Effort in Vain, Refined by Trials',
};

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

/** '2026-11-18' -> '2026'；不是 YYYY-MM-DD 开头则返回 '' */
const yearOf = (date) => {
  const m = /^(\d{4})-/.exec(String(date || ''));
  return m ? m[1] : '';
};

const binCache = new Map();
/** 探测命令是否可用（ENOENT 时 spawnSync 返回 error） */
function hasBin(cmd, probeArgs) {
  if (binCache.has(cmd)) return binCache.get(cmd);
  let ok = false;
  try {
    const r = spawnSync(cmd, probeArgs, { stdio: 'ignore' });
    ok = !r.error && r.status === 0;
  } catch { ok = false; }
  binCache.set(cmd, ok);
  return ok;
}

const PY_WEBP_CODE = [
  'import sys',
  'from PIL import Image',
  'src, dst = sys.argv[1], sys.argv[2]',
  'im = Image.open(src).convert("RGB")',
  'w, h = im.size',
  `if w > ${WEBP_WIDTH}:`,
  `    im = im.resize((${WEBP_WIDTH}, max(1, round(h * ${WEBP_WIDTH} / w))), Image.LANCZOS)`,
  `im.save(dst, "WEBP", quality=${WEBP_QUALITY}, method=6)`,
].join('\n');

/**
 * 把 jpg 压成 WEBP_WIDTH 宽的 webp；成功则删掉 jpg 并返回 webp 绝对路径，全失败返回 null。
 * 转换器优先级：cwebp → python(Pillow) → ffmpeg。
 */
function toWebp(jpgAbs) {
  const webpAbs = jpgAbs.replace(/\.jpe?g$/i, '.webp');
  // 先删旧 webp，避免转换失败时把上一届的旧封面留在磁盘上被下次误用
  try { if (fs.existsSync(webpAbs)) fs.unlinkSync(webpAbs); } catch {}

  const done = () => {
    if (!fs.existsSync(webpAbs)) return false;
    try { fs.unlinkSync(jpgAbs); } catch {}
    return true;
  };

  if (hasBin('cwebp', ['-version'])) {
    const r = spawnSync('cwebp', ['-quiet', '-q', String(WEBP_QUALITY), '-resize', String(WEBP_WIDTH), '0', jpgAbs, '-o', webpAbs], { stdio: 'ignore' });
    if (r.status === 0 && done()) return webpAbs;
  }

  for (const py of ['python', 'python3', 'py']) {
    if (!hasBin(py, ['-c', 'import PIL'])) continue;
    const r = spawnSync(py, ['-c', PY_WEBP_CODE, jpgAbs, webpAbs], { stdio: 'ignore' });
    if (r.status === 0 && done()) return webpAbs;
  }

  if (hasBin('ffmpeg', ['-version'])) {
    const r = spawnSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', jpgAbs,
      '-vf', `scale=w=min(${WEBP_WIDTH}\\,iw):h=-2:flags=lanczos`,
      '-c:v', 'libwebp', '-quality', String(WEBP_QUALITY), webpAbs,
    ], { stdio: 'ignore' });
    if (r.status === 0 && done()) return webpAbs;
  }

  return null;
}

async function download(url, dest) {
  const resp = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!resp.ok) throw new Error('封面 HTTP ' + resp.status);
  fs.writeFileSync(dest, Buffer.from(await resp.arrayBuffer()));
}

function normalizeTitle(title) {
  return String(title || '').replace(/&amp;/g, '&').trim();
}

/**
 * 判定这篇是电车（FSEC / ev）还是无人车（FSAC / av）。
 * 优先看标题开头的车型前缀（最可靠）；标题里两车都出现且开头没有前缀时返回 null，
 * 宁可不收也不要把一篇文章错记进另一辆车的格子。
 */
function detectCar(title) {
  const lead = /^\s*FS([EA])C\b/i.exec(title);
  if (lead) return lead[1].toUpperCase() === 'E' ? 'ev' : 'av';
  const ev = /FSEC/i.test(title);
  const av = /FSAC/i.test(title);
  if (ev && !av) return 'ev';
  if (av && !ev) return 'av';
  return null;
}

function parseArticle(item) {
  const title = normalizeTitle(item.title);
  const car = detectCar(title);
  const dayMatch = /DAY\s*(\d+)/i.exec(title);
  // 前缀写法兼容：「FSEC DAY 5丨」「FSAC DAY5 | 」「FSEC Day 6 | 」等
  const short = title.replace(/^FS[EA]C\s*DAY\s*\d+\s*[丨|｜]\s*/i, '').trim();
  return {
    day: dayMatch ? Number(dayMatch[1]) : null, // null = 标题里没有 DAY N；0 = DAY 0（赛前启幕/集结）
    car,
    date: item.create_time ? fmtDate(item.create_time) : '',
    title,
    short: short || title,
    cover: (item.cover_img_1_1 || '').replace(/\/(0|300)$/, '/640'),
    url: String(item.url || '').replace(/^http:/, 'https:').replace(/#rd$/, ''),
    key: item.msgid + ':' + item.itemidx,
    msgid: item.msgid,
    itemidx: item.itemidx,
  };
}

/** 用短语表把「场地・启幕」这类标题拼成英文；有任一片段不认识就返回 ''（宁可留空也不出半截英文） */
function suggestTitleEn(short) {
  const parts = String(short || '')
    .split(/[·・丨|｜&＆,，、/／]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return '';
  const en = parts.map((p) => PHRASE_EN[p]);
  if (en.some((x) => !x)) return '';
  const uniq = [...new Set(en)];
  if (uniq.length === 1) return uniq[0];
  // 两个及以上用「A, B & C」——和人工补的 "Brake Test & Acceleration" 风格一致
  return uniq.slice(0, -1).join(', ') + ' & ' + uniq[uniq.length - 1];
}

/** 写盘时统一字段顺序，并丢掉内部临时字段 */
function toItem(it) {
  if (!it) return null;
  const item = { title: it.title || '', short: it.short || '' };
  if (it.title_en) item.title_en = it.title_en;
  item.cover = it.cover || '';
  if (it.local) item.local = it.local;
  item.url = it.url || '';
  item.key = it.key || '';
  item.date = it.date || '';
  return item;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dry = !!args['dry-run'];
  const noImages = !!args['no-images'];
  const forceImages = !!args['force-images'];
  const requireWebp = !!args['require-webp'];

  let biz = 'MzAwNDExMDQ3Mw==';
  if (fs.existsSync(CONFIG_FILE)) {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (cfg.biz) biz = cfg.biz;
  }
  const albumId = args.album || DEFAULT_ALBUM;

  const existing = fs.existsSync(DATA_FILE)
    ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    : { days: [] };
  const existingDays = Array.isArray(existing.days) ? existing.days : [];

  // 合集必须翻页：接口默认只回最新 10 篇（2026 赛季恰好停在 DAY 4），且 count 上限 20
  console.log(`抓取合集 ${albumId}（自动翻页）…`);
  const { articles: list, articleCount, pages } = await fetchAlbumAll({ biz, albumId });
  console.log(`合集共 ${articleCount == null ? '?' : articleCount} 篇，翻 ${pages} 页拿到 ${list.length} 篇`);

  const articles = [];
  for (const raw of list) {
    const it = parseArticle(raw);
    if (!it.car) { console.log(`  跳过（无法判定车型，标题里 FSEC/FSAC 缺失或同时出现）：${it.title}`); continue; }
    if (it.day == null) { console.log(`  跳过（标题里没有 DAY N）：${it.title}`); continue; }
    if (it.day === 0) { console.log(`  跳过（DAY 0 赛前启幕/集结，不是比赛日）：${it.title}`); continue; }
    if (!yearOf(it.date)) { console.log('  跳过（缺少有效日期）：' + it.title); continue; }
    articles.push(it);
  }

  // ---- 年度过滤：合集与已有数据里可能同时存在多个年度，只保留最新的一年 ----
  const latestYear = [...articles.map((a) => a.date), ...existingDays.map((d) => d && d.date)]
    .reduce((max, date) => {
      const y = yearOf(date);
      return y && y > max ? y : max;
    }, '');
  if (!latestYear) throw new Error('无法确定最新年度（合集与 data/race-days.json 里都没有 YYYY-MM-DD 日期）');
  const keepYear = (date) => yearOf(date) === latestYear;
  console.log(`最新年度 ${latestYear}：只保留该年度，旧年度条目一律剔除`);

  const byDate = new Map();
  const droppedDates = [];
  for (const d of existingDays) {
    if (!d || !d.date) continue;
    if (!keepYear(d.date)) { droppedDates.push(d.date); continue; }
    byDate.set(d.date, { date: d.date, day: d.day || 0, ev: d.ev || null, av: d.av || null });
  }
  if (droppedDates.length) {
    console.log(`  丢弃旧年度比赛日 ${droppedDates.length} 个：${droppedDates.sort().join(', ')}`);
  }

  let updated = 0;
  let untouched = 0;
  for (const it of articles) {
    if (!keepYear(it.date)) { console.log(`  跳过旧年度文章（${it.date}）：${it.title}`); continue; }
    if (!byDate.has(it.date)) byDate.set(it.date, { date: it.date, day: it.day, ev: null, av: null });
    const day = byDate.get(it.date);
    day.day = Math.max(day.day || 0, it.day);
    const prev = day[it.car];
    const sameArticle = !!prev && prev.key === it.key;

    // title_en：同 key 或同短语时继承已有的（重跑不会把补好的英文标题冲掉），
    // 否则先查整句口号表 SHORT_EN，再用短语表拼接兜底
    const inherited = prev && prev.title_en && (prev.key === it.key || prev.short === it.short)
      ? prev.title_en
      : '';
    const titleEn = inherited || SHORT_EN[it.short] || suggestTitleEn(it.short);
    if (!titleEn) console.log(`  ⚠ DAY ${it.day} ${it.car} 没能自动生成 title_en，请手工补：${it.title}`);

    const record = {
      title: it.title,
      short: it.short,
      cover: it.cover,
      url: it.url,
      key: it.key,
      date: it.date,
    };
    if (titleEn) record.title_en = titleEn;
    // 同一篇文章：沿用本地封面；新文章/换文章：不继承旧封面（必须重下）
    if (sameArticle && prev.local) record.local = prev.local;
    record._changed = !sameArticle;

    day[it.car] = record;
    if (sameArticle) untouched++;
    else updated++;
  }
  console.log(`更新/新增 ${updated} 条，未变 ${untouched} 条`);

  // 天数期望：--expect N，默认取现有最大天数
  const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date) || (b.day || 0) - (a.day || 0));
  const maxDay = Math.max(0, ...days.map((d) => d.day || 0));
  const expect = Number(args.expect || maxDay);
  if (expect > maxDay) {
    const latest = days[0];
    const base = latest ? new Date(latest.date + 'T00:00:00+08:00') : new Date();
    for (let n = maxDay + 1; n <= expect; n++) {
      const d = new Date(base.getTime() + (n - maxDay) * 86400000);
      const date = fmtDate(d.getTime() / 1000);
      if (!keepYear(date)) continue; // 占位日不跨到别的年度去
      if (!byDate.has(date)) {
        byDate.set(date, { date, day: n, ev: null, av: null });
        console.log(`  DAY ${n} 合集暂无文章，写入占位（${date}）`);
      }
    }
  }

  // ---- 封面：只有「同一篇文章 + 本地已有文件」才跳过下载 ----
  const out = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date) || (b.day || 0) - (a.day || 0));
  let downloaded = 0;
  let converted = 0;
  if (!noImages && !dry) {
    fs.mkdirSync(IMG_DIR, { recursive: true });
    for (const d of out) {
      for (const car of ['ev', 'av']) {
        const it = d[car];
        if (!it) continue;
        const webpRel = `image/race/day${d.day}-${car}.webp`;
        const jpgRel = `image/race/day${d.day}-${car}.jpg`;
        const webpAbs = path.join(ROOT, webpRel);
        const jpgAbs = path.join(ROOT, jpgRel);

        // 同一篇文章上一次已下过封面 → 直接沿用
        if (!forceImages && !it._changed) {
          if (fs.existsSync(webpAbs)) { it.local = webpRel; continue; }
          if (fs.existsSync(jpgAbs)) { it.local = jpgRel; continue; }
        }
        if (!it.cover) {
          delete it.local;
          console.warn(`  DAY ${d.day} ${car} 没有封面地址，跳过`);
          continue;
        }
        // 新文章：先把旧年份留下的同名封面删掉，避免转换失败时又退回去年的图
        for (const stale of [webpAbs, jpgAbs]) {
          try { if (fs.existsSync(stale)) fs.unlinkSync(stale); } catch {}
        }
        try {
          await download(it.cover, jpgAbs);
          downloaded++;
        } catch (e) {
          delete it.local;
          console.warn(`  封面下载失败 DAY ${d.day} ${car}: ${e.message}`);
          continue;
        }
        const webp = toWebp(jpgAbs);
        if (webp) {
          converted++;
          it.local = path.relative(ROOT, webp).split(path.sep).join('/');
        } else {
          console.warn(`  DAY ${d.day} ${car} 转 webp 失败（cwebp/python-Pillow/ffmpeg 都不可用？），保留 jpg`);
          it.local = jpgRel;
        }
      }
    }
  } else if (dry) {
    console.log('（--dry-run：跳过封面下载）');
  }

  console.log(`下载封面 ${downloaded} 张，转 webp ${converted} 张`);
  for (const d of out) {
    const marks = [];
    if (!d.ev) marks.push('EV 待补');
    if (!d.av) marks.push('AV 待补');
    console.log(`  DAY ${d.day} ${d.date}  ${d.ev ? d.ev.short : '—'}  |  ${d.av ? d.av.short : '—'}${marks.length ? '   (' + marks.join(', ') + ')' : ''}`);
  }

  if (dry) { console.log('（--dry-run，未写盘）'); return; }

  const payload = {
    updated: fmtDate(Date.now() / 1000),
    source: albumId,
    days: out.map((d) => ({
      date: d.date,
      day: d.day,
      ev: toItem(d.ev),
      av: toItem(d.av),
    })),
  };

  const strayYears = payload.days.filter((d) => !keepYear(d.date)).map((d) => d.date);
  if (strayYears.length) throw new Error('年度过滤失效，仍混有旧年度日期：' + strayYears.join(', '));
  // 同一辆车只应出现在同一年（封面文件名不带年份，跨年同日会互相覆盖）
  const dayOwners = new Map();
  for (const d of payload.days) {
    for (const car of ['ev', 'av']) {
      if (!d[car]) continue;
      const flag = `${d.day}-${car}`;
      if (dayOwners.has(flag) && dayOwners.get(flag) !== d.date) {
        console.warn(`  ⚠ DAY ${d.day}-${car} 被 ${dayOwners.get(flag)} 和 ${d.date} 共用封面文件名，请检查`);
      }
      dayOwners.set(flag, d.date);
    }
  }

  fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log('已写入 data/race-days.json（' + out.length + ' 天，全部 ' + latestYear + ' 年度）');

  if (requireWebp) {
    const leftovers = fs.readdirSync(IMG_DIR).filter((f) => /\.jpe?g$/i.test(f));
    if (leftovers.length) {
      console.error('❌ 仍有未转 webp 的封面：' + leftovers.join(', ') + '（cwebp / Pillow / ffmpeg 是否可用？）');
      process.exit(1);
    }
  }
}

main().catch((err) => { console.error('失败：' + err.message); process.exit(1); });
