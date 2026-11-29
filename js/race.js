/**
 * 赛场动态渲染：读 data/race-days.json，按「比赛日 × 两辆车」渲染横向叠卡
 * 数据由 tools/sync-race.mjs 生成/更新
 */
(function () {
    'use strict';

    var grid = document.getElementById('raceGrid');
    if (!grid) return;

    var cache = null;

    function lang() {
        return document.documentElement.lang === 'en' ? 'en' : 'zh';
    }

    function esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeUrl(url) {
        var u = String(url || '');
        return /^https?:\/\//i.test(u) ? u : '#';
    }

    function carLabel(car) {
        if (lang() === 'en') return car === 'ev' ? 'FSEC · Electric' : 'FSAC · Driverless';
        return car === 'ev' ? 'FSEC · 电车' : 'FSAC · 无人车';
    }

    function shortDate(date) {
        // 2025-11-24 -> 11.24
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
        return m ? m[2] + '.' + m[3] : '';
    }

    function titleOf(item) {
        if (!item) return '';
        return lang() === 'en' && item.title_en ? item.title_en : (item.short || item.title || '');
    }

    function tbd() {
        return lang() === 'en' ? 'Coming soon' : '敬请期待';
    }

    function card(item, car) {
        if (!item) {
            return '<div class="race-card ' + car + ' is-empty">' +
                '<div class="race-empty">' +
                '<span>' + esc(carLabel(car)) + '</span>' +
                '<b>' + esc(tbd()) + '</b>' +
                '</div></div>';
        }
        return '<a class="race-card ' + car + '" href="' + esc(safeUrl(item.url)) + '" target="_blank" rel="noopener">' +
            '<div class="race-cover" style="background-image:url(\'' + esc(item.local || '') + '\')"></div>' +
            '<div class="race-body">' +
            '<div class="race-tag"><i class="dot"></i>' + esc(carLabel(car)) + '</div>' +
            '<h3>' + esc(titleOf(item)) + '</h3>' +
            '</div></a>';
    }

    function render(days) {
        if (!days || !days.length) {
            grid.innerHTML = '';
            return;
        }
        grid.innerHTML = days.map(function (d) {
            var head = '<div class="race-head"><b>DAY ' + esc(d.day) + '</b><span>' + esc(shortDate(d.date)) + '</span></div>';
            if (!d.ev && !d.av) {
                return '<div class="race-day">' + head +
                    '<div class="race-cell">' +
                    '<div class="race-card is-empty is-wide"><div class="race-empty">' +
                    '<span>' + esc(carLabel('ev')) + ' · ' + esc(carLabel('av')) + '</span>' +
                    '<b>' + esc(tbd()) + '</b></div></div>' +
                    '</div></div>';
            }
            return '<div class="race-day">' + head +
                '<div class="race-cell">' + card(d.ev, 'ev') + card(d.av, 'av') + '</div>' +
                '</div>';
        }).join('');
    }

    function load() {
        fetch('data/race-days.json', { cache: 'no-cache' })
            .then(function (resp) {
                if (!resp.ok) throw new Error('race-days.json ' + resp.status);
                return resp.json();
            })
            .then(function (data) {
                var days = Array.isArray(data.days) ? data.days.slice() : [];

                // 年度兜底：同步脚本正常只会写最新年度，但 JSON 万一混进旧年度，
                // 这里也只渲染最大年份的比赛日，绝不把两个年度叠在一起。
                var maxYear = '';
                days.forEach(function (d) {
                    var y = String((d && d.date) || '').slice(0, 4);
                    if (/^\d{4}$/.test(y) && y > maxYear) maxYear = y;
                });
                if (maxYear) {
                    days = days.filter(function (d) {
                        return String((d && d.date) || '').slice(0, 4) === maxYear;
                    });
                }

                days.sort(function (a, b) {
                    var byDate = String((b && b.date) || '').localeCompare(String((a && a.date) || ''));
                    return byDate !== 0 ? byDate : (Number(b && b.day) || 0) - (Number(a && a.day) || 0);
                });

                cache = days;
                render(cache);
            })
            .catch(function (err) {
                console.warn('[race] 加载失败：', err.message);
                grid.innerHTML = '';
            });
    }

    if (window.I18n && typeof window.I18n.onChange === 'function') {
        window.I18n.onChange(function () {
            if (cache) render(cache);
        });
    }

    load();
})();
