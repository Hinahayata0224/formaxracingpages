#!/usr/bin/env node
/**
 * 结构化数据（JSON-LD）生成器
 *
 * 从各页面 HTML 里提取真实内容（规格数值、奖项、成员、联系方式），
 * 生成 <script type="application/ld+json"> 并注入 <head>。
 *
 * 为什么用生成器而不是手写：
 *   手写的 JSON-LD 会和页面可见内容慢慢漂移 —— 改了规格数值忘了改 JSON-LD，
 *   搜索引擎就会拿到错误数据。生成器直接从 DOM 结构里读，永远与页面一致。
 *
 * 用法：
 *   node tools/gen-structured-data.mjs           # 生成并写盘
 *   node tools/gen-structured-data.mjs --check   # 只校验，不写盘（CI 用）
 *
 * 幂等：重复运行只会替换已有的 JSON-LD 块，不会重复注入。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://scutracing.top';
const checkOnly = process.argv.includes('--check');

/* 标记块：靠它定位并替换已有 JSON-LD，实现幂等 */
const MARK_BEGIN = '<!-- structured-data:begin -->';
const MARK_END = '<!-- structured-data:end -->';

/* ---------- 小工具 ---------- */

const abs = (rel) => {
    const clean = String(rel || '').replace(/^\.\//, '');
    if (/^https?:\/\//i.test(clean)) return clean;
    return `${SITE}/${clean.replace(/^\//, '')}`;
};

/** 去标签 + 解实体 + 压空白 */
const text = (html) => String(html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** 读 <meta> 的 content（支持 name / property / itemprop）
 *  注意：content 前面必须是空白字符 —— 否则 `data-i18n-content="xxx"` 里的
 *  `content="` 也会被匹配到，拿到 i18n key 而不是真实文案。 */
const meta = (html, key) => {
    const re = new RegExp(
        `<meta[^>]+(?:name|property|itemprop)="${key}"[^>]*?\\scontent="([^"]*)"`,
        'i'
    );
    const m = re.exec(html);
    return m ? text(m[1]) : '';
};

/** 读 <title> */
const title = (html) => {
    const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    return m ? text(m[1]) : '';
};

/** 找出所有匹配并返回捕获组数组 */
const all = (html, re) => {
    const out = [];
    let m;
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = g.exec(html)) !== null) {
        out.push(m);
        if (m.index === g.lastIndex) g.lastIndex++;
    }
    return out;
};

/* ---------- 组织信息（各页共用的 @id，串联成一张知识图谱） ---------- */

const TEAM_ID = `${SITE}/#team`;
const WEBSITE_ID = `${SITE}/#website`;

const ORG = {
    '@type': 'SportsTeam',
    '@id': TEAM_ID,
    name: 'Formax 方程式赛车队',
    alternateName: ['Formax Racing', 'SCUT Formula Student', '华南理工大学方程式赛车队'],
    url: `${SITE}/`,
    logo: `${SITE}/image/logo/logo.png`,
    image: `${SITE}/image/share/home.jpg`,
    description: '华南理工大学 Formax 方程式赛车队成立于 2009 年，是广东省第一辆 FSC 赛车的制造团队，每年自主设计制造电动与无人驾驶方程式赛车。',
    foundingDate: '2009-10',
    sport: 'Formula Student',
    memberOf: {
        '@type': 'Organization',
        name: '华南理工大学机械与汽车工程学院',
    },
    address: {
        '@type': 'PostalAddress',
        streetAddress: '五山校区汽车科技大楼 1 楼',
        addressLocality: '广州市',
        addressRegion: '广东省',
        addressCountry: 'CN',
    },
    email: 'formax@scutracing.com',
    sameAs: [
        'https://weibo.com/u/7822135530',
        'https://mp.weixin.qq.com/s/4kNCS-z1ISjhzN9l_gPppA',
        'https://www.douyin.com/user/MS4wLjABAAAASI_A4qRxl4_qRsqXSEQ-MmYTEQxgWa0QbR-hhTGfYvo',
        'https://space.bilibili.com/398023708',
    ],
};

/* ---------- 各页面的 JSON-LD 构造 ---------- */

/** 首页：SportsTeam + WebSite（品牌知识面板的种子） */
function forIndex(html) {
    return {
        '@context': 'https://schema.org',
        '@graph': [
            ORG,
            {
                '@type': 'WebSite',
                '@id': WEBSITE_ID,
                url: `${SITE}/`,
                name: 'Formax Racing',
                description: meta(html, 'description'),
                inLanguage: ['zh-CN', 'en'],
                publisher: { '@id': TEAM_ID },
            },
        ],
    };
}

/** 赛车详情页：Product + 规格 PropertyValue + 奖项 */
function forDetail(html, file) {
    const carId = /^([AE]F\d{2})_detail\.html$/.exec(file)?.[1] || '';
    const isEV = carId.startsWith('E');
    const year = carId.slice(2);

    /* 规格：<div class="spec-item"><div class="spec-value">X</div><div class="spec-label">Y</div></div> */
    const specs = all(
        html,
        /<div class="spec-item">\s*<div class="spec-value"[^>]*>([\s\S]*?)<\/div>\s*<div class="spec-label"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g
    ).map((m) => ({
        '@type': 'PropertyValue',
        name: text(m[2]),
        value: text(m[1]),
    }));

    /* 车身主图 */
    const imgMatch = /<div class="car-detail-image">\s*<img[^>]+src="([^"]+)"/i.exec(html);
    const image = imgMatch ? abs(imgMatch[1]) : '';

    /* 页面 H2 里的车名（比 <title> 更准确，title 带页面后缀）。
       H2 原文形如「E-Future26 技术规格」/「A-Future24 技术规格」，
       去掉「技术规格」这类章节后缀，只留车名本身。 */
    const nameMatch = /<h2[^>]*data-i18n="detail\.[AE]F\d{2}\.name"[^>]*>([\s\S]*?)<\/h2>/i.exec(html);
    const rawName = nameMatch ? text(nameMatch[1]) : title(html);
    const name = rawName
        .replace(/\s*(技术规格|Technical Specifications?)\s*$/i, '')
        .trim() || rawName;

    /* 奖项 */
    const awards = all(
        html,
        /<h3 class="award-title"[^>]*>([\s\S]*?)<\/h3>\s*<p class="award-year"[^>]*>([\s\S]*?)<\/p>/g
    ).map((m) => `${text(m[1])}（${text(m[2])}）`);

    const data = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name,
        description: meta(html, 'description'),
        image: image ? [image] : undefined,
        category: isEV ? 'Formula Student Electric Race Car' : 'Formula Student Driverless Race Car',
        brand: { '@type': 'Brand', name: 'Formax Racing' },
        manufacturer: { '@id': TEAM_ID },
        /* carId 形如 EF26 / AF24，取后两位是赛季缩写，补上「20」才是完整年份 */
        releaseDate: `20${year}-01-01`,
        additionalProperty: specs.length ? specs : undefined,
        award: awards.length ? awards : undefined,
    };

    /* 去掉 undefined，避免输出 "key": null */
    return JSON.parse(JSON.stringify(data));
}

/** 团队页：SportsTeam + 成员 Person
 *
 *  两个区块的 .member-info 结构相同但语义不同：
 *    指导老师  role = 学院名（机械与汽车工程学院）  p = 职称（院长、教授、博士生导师）
 *    管理团队  role = 职务（车队经理）              p = 职责描述（车队品牌搭建与商业合作）
 *  所以不能无脑把 role 当 jobTitle —— 导师的「学院」应放 affiliation，
 *  真正的职称在 <p> 里。 */
const DEPT_RE = /(学院|大学|系|研究院|实验室)/;

function forTeam(html) {
    const members = all(
        html,
        /<div class="member-info">\s*<h3[^>]*>([\s\S]*?)<\/h3>\s*(?:<div class="member-role"[^>]*>([\s\S]*?)<\/div>)?\s*(?:<p[^>]*>([\s\S]*?)<\/p>)?/g
    )
        .map((m) => {
            const name = text(m[1]);
            if (!name) return null;
            const role = text(m[2] || '');
            const detail = text(m[3] || '');

            const person = { '@type': 'Person', name };
            if (DEPT_RE.test(role)) {
                /* 指导老师：role 是所属学院，detail 才是职称 */
                person.affiliation = { '@type': 'Organization', name: role };
                if (detail) person.jobTitle = detail;
            } else {
                /* 管理团队：role 就是职务，detail 是职责描述 */
                if (role) person.jobTitle = role;
                if (detail) person.description = detail;
            }
            return person;
        })
        .filter(Boolean);

    return {
        '@context': 'https://schema.org',
        '@graph': [
            { ...ORG, member: members.length ? members : undefined },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: '首页', item: `${SITE}/` },
                    { '@type': 'ListItem', position: 2, name: '团队成员与指导老师', item: `${SITE}/team.html` },
                ],
            },
        ],
    };
}

/** 赞助页：Organization + 联系方式 + 赞助级别目录 */
function forSponsor(html) {
    const levels = all(
        html,
        /<div class="level-card[^"]*">[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/g
    ).map((m, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: text(m[1]),
    }));

    return {
        '@context': 'https://schema.org',
        '@graph': [
            {
                ...ORG,
                contactPoint: [
                    {
                        '@type': 'ContactPoint',
                        contactType: 'sponsorship',
                        email: 'formax@scutracing.com',
                        availableLanguage: ['zh-CN', 'en'],
                    },
                ],
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: '首页', item: `${SITE}/` },
                    { '@type': 'ListItem', position: 2, name: '成为合作伙伴', item: `${SITE}/sponsor.html` },
                ],
            },
            levels.length
                ? {
                      '@type': 'ItemList',
                      name: '合作伙伴级别',
                      description: 'Formax 方程式赛车队赞助方案级别',
                      itemListElement: levels,
                  }
                : undefined,
        ].filter(Boolean),
    };
}

/** 联系页：ContactPage */
function forContact(html) {
    return {
        '@context': 'https://schema.org',
        '@graph': [
            ORG,
            {
                '@type': 'ContactPage',
                url: `${SITE}/contactus.html`,
                name: title(html),
                description: meta(html, 'description'),
                mainEntity: { '@id': TEAM_ID },
            },
        ],
    };
}

/** 感谢页：noindex，不需要结构化数据 */
function forThankyou() {
    return null;
}

/* ---------- 注入 ---------- */

function buildBlock(data) {
    const json = JSON.stringify(data, null, 2)
        /* 缩进对齐到 <head> 里 4 空格，视觉上不突兀 */
        .split('\n')
        .map((line, i) => (i === 0 ? line : '    ' + line))
        .join('\n');
    return `${MARK_BEGIN}\n    <script type="application/ld+json">\n    ${json}\n    </script>\n    ${MARK_END}`;
}

function stripExisting(html) {
    const re = new RegExp(
        `\\s*${MARK_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${MARK_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
        'g'
    );
    return html.replace(re, '');
}

/** 插到 <head> 开标签之后（固定锚点）
 *
 *  不能用「</head> 之前」作为锚点：其它工具（如注入统计代码的脚本、
 *  bust-cache 改版本号）也会往 </head> 前面插内容，导致本脚本每次重跑
 *  JSON-LD 块的位置都在漂移，--check 永远报 stale、CI 反复产生无意义 diff。
 *  插到 <head> 开头则不受后续任何工具影响，重跑结果完全一致。 */
function inject(html, block) {
    const cleaned = stripExisting(html);
    const m = /<head[^>]*>/i.exec(cleaned);
    if (!m) return null;
    const idx = m.index + m[0].length;
    return cleaned.slice(0, idx) + '\n    ' + block + cleaned.slice(idx);
}

/* ---------- 主流程 ---------- */

const PAGES = [
    { file: 'index.html', build: forIndex },
    { file: 'EF26_detail.html', build: forDetail },
    { file: 'AF26_detail.html', build: forDetail },
    { file: 'EF25_detail.html', build: forDetail },
    { file: 'AF25_detail.html', build: forDetail },
    { file: 'EF24_detail.html', build: forDetail },
    { file: 'AF24_detail.html', build: forDetail },
    { file: 'team.html', build: forTeam },
    { file: 'sponsor.html', build: forSponsor },
    { file: 'contactus.html', build: forContact },
    { file: 'thankyou.html', build: forThankyou },
];

let changed = 0;
let stale = 0;

for (const { file, build } of PAGES) {
    const absPath = path.join(ROOT, file);
    if (!fs.existsSync(absPath)) {
        console.error(`[skip] ${file} 不存在`);
        continue;
    }
    const html = fs.readFileSync(absPath, 'utf8');
    const data = build(html, file);

    if (!data) {
        /* 不需要结构化数据的页面：只确保没有残留旧块 */
        const cleaned = stripExisting(html);
        if (cleaned !== html) {
            if (!checkOnly) fs.writeFileSync(absPath, cleaned, 'utf8');
            console.log(`[clean] ${file}`);
            changed++;
        }
        continue;
    }

    const next = inject(html, buildBlock(data));
    if (!next) {
        console.error(`[fail] ${file} 找不到 </head>`);
        continue;
    }
    if (next === html) {
        console.log(`[ok] ${file} 已是最新`);
        continue;
    }
    if (checkOnly) {
        console.log(`[stale] ${file} 结构化数据需要更新`);
        stale++;
        continue;
    }
    fs.writeFileSync(absPath, next, 'utf8');
    console.log(`[write] ${file}`);
    changed++;
}

if (checkOnly) {
    console.log(`\n--check：${stale} 个页面需要更新`);
    process.exit(stale ? 1 : 0);
}
console.log(`\n已更新 ${changed} 个页面`);
