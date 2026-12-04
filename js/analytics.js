/* ============================================
   Formax Racing Website — 统计代码加载器
   ============================================
   读取 analytics.config.js 里的 window.FORMAX_ANALYTICS：
     · ID 为空 → 什么都不加载（零开销、零第三方请求）
     · ID 已填 → 异步注入 Umami 与百度统计

   两个脚本都用 async 注入，不阻塞首屏渲染。
   放在 <head> 里是为了不漏掉首屏 pageview。
   ============================================ */
(function () {
    'use strict';

    var cfg = window.FORMAX_ANALYTICS;
    if (!cfg) return;

    function inject(src, attrs) {
        var s = document.createElement('script');
        s.src = src;
        s.async = true;
        if (attrs) {
            for (var key in attrs) {
                if (Object.prototype.hasOwnProperty.call(attrs, key)) {
                    s.setAttribute(key, attrs[key]);
                }
            }
        }
        var first = document.getElementsByTagName('script')[0];
        if (first && first.parentNode) {
            first.parentNode.insertBefore(s, first);
        } else {
            document.head.appendChild(s);
        }
    }

    /* ---------- Umami ---------- */
    if (cfg.umamiWebsiteId) {
        inject(cfg.umamiScriptUrl || 'https://cloud.umami.is/script.js', {
            'data-website-id': cfg.umamiWebsiteId,
            /* 尊重浏览器的「请勿跟踪」设置 */
            'data-do-not-track': 'true'
        });
    }

    /* ---------- 百度统计 ----------
       URL 形式严格照搬百度官方生成的片段：`hm.js?<32位ID>`（不带 si= 参数）。
       官方新片段与早期的 `hm.js?si=<ID>` 都能被服务端解析，但既然控制台
       给的是不带 si= 的形式，就以它为准，避免任何格式差异带来的不确定性。 */
    if (cfg.baiduSiteId) {
        /* hm.js 要求先有 _hmt 队列，脚本加载后会消费它 */
        window._hmt = window._hmt || [];
        inject('https://hm.baidu.com/hm.js?' + encodeURIComponent(cfg.baiduSiteId));
    }
})();
