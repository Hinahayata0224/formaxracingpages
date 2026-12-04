#!/usr/bin/env node
/**
 * sitemap.xml 生成器
 *
 * 现在的 sitemap.xml 是用在线生成器手工做的，存在三个问题：
 *   1. lastmod 大面积停在 2026-02-10，内容早就更新了但爬虫以为没变
 *   2. 没有 image sitemap —— 赛车图、赛场图完全没被图片搜索收录
 *   3. 不会随内容更新，靠人工维护必然漂移
 *
 * 本脚本改成自动生成：
 *   · lastmod 取 git 最后一次提交时间（比文件 mtime 可靠：checkout 会重置 mtime）
 *   · 附带 image sitemap（og:image + 页面主图）
 *   · 自动跳过 noindex 页面（thankyou.html / 百度验证页）
 *
 * 用法：
 *   node tools/gen-sitemap.mjs           # 生成并写盘
 *   node tools/gen-sitemap.mjs --check   # 只校验，不写盘（CI 用）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://scutracing.top';
const OUT = path.join(ROOT, 'sitemap.xml');
const checkOnly = process.argv.includes('--check');

/* ---------- 页面优先级与更新频率 ----------
   priority 是给爬虫的相对重要性提示；changefreq 现在基本被主流引擎忽略，
   但写上无害，且部分引擎（百度）仍会参考。 */
const PRIORITY = {
    'index.html': { priority: '1.00', changefreq: 'weekly' },
    'team.html': { priority: '0.80', changefreq: 'monthly' },
    'sponsor.html': { priority: '0.80', changefreq: 'monthly' },
    'contactus.html': { priority: '0.70', changefreq: 'yearly' },
};
const DETAIL_PRIORITY = { priority: '0.90', changefreq: 'monthly' };

/* ---------- 工具 ---------- */

const esc = (s) => String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const abs = (rel) => {
    const clean = String(rel || '').replace(/^\.\//, '');
    if (/^https?:\/\//i.test(clean)) return clean;
    return `${SITE}/${clean.replace(/^\//, '')}`;
};

/** 取文件最后一次 git 提交的 ISO 时间；拿不到就返回 null（宁可不写 lastmod 也不写错） */
function gitLastmod(relPath) {
    const r = spawnSync('git', ['log', '-1', '--format=%cI', '--', relPath], {
        cwd: ROOT,
        encoding: 'utf8',
    });
    if (r.status !== 0) return null;
    const out = (r.stdout || '').trim();
    return out || null;
}

const text = (html) => String(html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** 是否 noindex（不应进 sitemap） */
const isNoindex = (html) => /<meta[^>]+name="robots"[^>]*\scontent="[^"]*noindex/i.test(html);

/* ---------- 收集页面 ---------- */

const htmlFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();

const urls = [];
const skipped = [];

for (const file of htmlFiles) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');

    if (isNoindex(html)) {
        skipped.push(`${file}（noindex）`);
        continue;
    }
    /* 搜索引擎站长验证文件没有内容价值 */
    if (/verify|tencent/i.test(file)) {
        skipped.push(`${file}（站点验证文件）`);
        continue;
    }

    const isDetail = /^[AE]F\d{2}_detail\.html$/.test(file);
    const cfg = PRIORITY[file] || (isDetail ? DETAIL_PRIORITY : { priority: '0.50', changefreq: 'monthly' });

    /* 图片：og:image（社交分享图）+ 页面主图 */
    const images = [];
    const og = /<meta[^>]+property="og:image"[^>]*\scontent="([^"]+)"/i.exec(html);
    if (og) images.push({ loc: og[1], title: '' });

    /* 详情页车身主图
       注意 alt 前面必须是空白字符 —— 否则 `data-i18n-alt="detail.AF24.imageAlt"`
       里的 `alt="` 会被匹配到，拿到 i18n key 而不是真实文案。 */
    const carImg = /<div class="car-detail-image">\s*<img[^>]+src="([^"]+)"/i.exec(html);
    if (carImg) {
        const alt = /<div class="car-detail-image">\s*<img[^>]*?\salt="([^"]*)"/i.exec(html);
        const rawAlt = alt ? text(alt[1]) : '';
        /* alt 为空或看起来像 i18n key（点分路径）时直接丢弃 title */
        const title = rawAlt && !/^[\w-]+(\.[\w-]+)+$/.test(rawAlt) ? rawAlt : '';
        images.push({ loc: abs(carImg[1]), title });
    }

    /* 首页主视觉 */
    if (file === 'index.html') {
        images.push({ loc: `${SITE}/image/hero/hero-slide-1.webp`, title: 'Formax 方程式赛车队' });
        images.push({ loc: `${SITE}/image/logo/logo.png`, title: 'Formax Racing Logo' });
    }

    /* 去重 */
    const seen = new Set();
    const uniqImages = images.filter((im) => {
        if (!im.loc || seen.has(im.loc)) return false;
        seen.add(im.loc);
        return true;
    });

    urls.push({
        loc: file === 'index.html' ? `${SITE}/` : `${SITE}/${file}`,
        lastmod: gitLastmod(file),
        ...cfg,
        images: uniqImages,
    });
}

/* 赞助手册 PDF：赞助商最常下载的资产，值得单独收录 */
const pdfRel = 'docs/sponsor/detail.pdf';
if (fs.existsSync(path.join(ROOT, pdfRel))) {
    urls.push({
        loc: `${SITE}/${pdfRel}`,
        lastmod: gitLastmod(pdfRel),
        priority: '0.64',
        changefreq: 'monthly',
        images: [],
    });
}

/* 按 priority 降序、其次按 URL 升序：首页排第一，PDF 排最后 */
urls.sort((a, b) => {
    const pa = parseFloat(a.priority);
    const pb = parseFloat(b.priority);
    if (pb !== pa) return pb - pa;
    return a.loc.localeCompare(b.loc);
});

/* ---------- 渲染 ---------- */

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- 由 tools/gen-sitemap.mjs 自动生成，请勿手工编辑。
     重新生成：node tools/gen-sitemap.mjs -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => {
    const imgXml = u.images.length
        ? '\n' + u.images.map((im) => `    <image:image>
      <image:loc>${esc(im.loc)}</image:loc>${im.title ? `\n      <image:title>${esc(im.title)}</image:title>` : ''}
    </image:image>`).join('\n') + '\n  '
        : '';
    return `  <url>
    <loc>${esc(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${esc(u.lastmod)}</lastmod>` : ''}
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>${imgXml}</url>`;
}).join('\n')}
</urlset>
`;

/* ---------- 写盘 / 校验 ---------- */

const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';

if (checkOnly) {
    if (before === xml) {
        console.log('sitemap.xml 已是最新');
        process.exit(0);
    }
    console.log('sitemap.xml 需要更新（运行 node tools/gen-sitemap.mjs）');
    process.exit(1);
}

fs.writeFileSync(OUT, xml, 'utf8');

console.log(`已写入 sitemap.xml：${urls.length} 个 URL，${urls.reduce((n, u) => n + u.images.length, 0)} 张图片`);
if (skipped.length) {
    console.log('已跳过：');
    skipped.forEach((s) => console.log('  ' + s));
}
const noLastmod = urls.filter((u) => !u.lastmod);
if (noLastmod.length) {
    console.log('缺少 lastmod（文件未纳入 git 版本控制）：');
    noLastmod.forEach((u) => console.log('  ' + u.loc));
}
