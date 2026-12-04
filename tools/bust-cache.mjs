#!/usr/bin/env node
/**
 * 统一静态资源缓存版本：给所有页面里的本地 css / js 加上同一个 ?v=
 *
 * 用法：
 *   node tools/bust-cache.mjs              # 用今天日期（YYYYMMDD）
 *   node tools/bust-cache.mjs 20261201     # 指定版本号
 *   node tools/bust-cache.mjs --check      # 只检查哪些文件没带版本，不写盘
 *
 * 说明：
 *   - 只处理以 css/ 或 js/ 开头的本地资源，外链（http）、内联脚本不动
 *   - 已经是 ?v=xxx 的会被替换成新版本，保证全站一致
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const version = (args.find((a) => !a.startsWith('--')) || new Date().toISOString().slice(0, 10).replace(/-/g, ''));

const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
let total = 0;
const report = [];

for (const f of files) {
  const abs = path.join(ROOT, f);
  const before = fs.readFileSync(abs, 'utf8');
  let after = before;

  after = after.replace(/(href="css\/[^"?]+\.css)(?:\?v=[^"]*)?(")/g, (m, p1, p2) => `${p1}?v=${version}${p2}`);
  after = after.replace(/(src="js\/[^"?]+\.js)(?:\?v=[^"]*)?(")/g, (m, p1, p2) => `${p1}?v=${version}${p2}`);
  /* 根目录的 analytics.config.js 也要带版本号，否则改了统计 ID 后浏览器仍用旧缓存 */
  after = after.replace(/(src="analytics\.config\.js)(?:\?v=[^"]*)?(")/g, (m, p1, p2) => `${p1}?v=${version}${p2}`);

  const changed = (before.match(/\?v=/g) || []).length;
  const now = (after.match(/\?v=/g) || []).length;
  if (after !== before) {
    total++;
    report.push(`${f}: ${changed} -> ${now} 处带版本`);
    if (!checkOnly) fs.writeFileSync(abs, after, 'utf8');
  } else {
    report.push(`${f}: 无变化（${now} 处）`);
  }
}

console.log(`版本号：${version}`);
report.forEach((r) => console.log('  ' + r));
if (checkOnly) {
  console.log(`\n--check：${files.length} 个页面中 ${total} 个需要更新`);
} else {
  console.log(`\n已更新 ${total}/${files.length} 个页面`);
}

// 反查仍在裸引用的资源
const bare = [];
for (const f of files) {
  const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of t.matchAll(/(?:href|src)="((?:css|js)\/[^"?]+\.(?:css|js)|analytics\.config\.js)"/g)) {
    bare.push(`${f} -> ${m[1]}`);
  }
}
if (bare.length) {
  console.log('\n仍未带版本：');
  [...new Set(bare)].forEach((x) => console.log('  ' + x));
} else {
  console.log('\n所有本地 css/js 均已带版本 ✓');
}
