/**
 * 光影赛场（精选视频专栏 + 首屏宣传片弹窗播放）
 * 数据源：data/videos.json（由 tools/sync-videos.mjs 同步 Bilibili 投稿）
 */
(function () {
    'use strict';

    var stageEl = document.getElementById('videoStage');
    var listEl = document.getElementById('videoList');
    var promoBtn = document.getElementById('heroWatchPromo');
    var modalEl = document.getElementById('videoModal');
    var modalMount = document.getElementById('videoModalMount');
    var modalTitle = document.getElementById('videoModalTitle');
    var modalClose = document.getElementById('videoModalClose');
    var modalBiliLink = document.getElementById('videoModalBiliLink');

    var cache = null;
    var activeIndex = 0;
    var isStagePlaying = false;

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

    function pick(item, field) {
        if (!item) return '';
        if (lang() === 'en' && item[field + '_en']) return item[field + '_en'];
        return item[field] || '';
    }

    function playerUrl(item) {
        var bvid = encodeURIComponent(item.bvid || '');
        var cid = item.cid ? '&cid=' + encodeURIComponent(item.cid) : '';
        return 'https://player.bilibili.com/player.html?bvid=' + bvid + cid + '&page=1&high_quality=1&danmaku=0&autoplay=1';
    }

    function biliUrl(item) {
        return item && item.url ? item.url : ('https://www.bilibili.com/video/' + encodeURIComponent((item && item.bvid) || '') + '/');
    }

    function renderStage(items) {
        if (!stageEl || !items || !items.length) return;
        var item = items[activeIndex] || items[0];
        var title = pick(item, 'title');
        var desc = pick(item, 'desc');
        var tag = pick(item, 'tag');
        var watchOnBili = lang() === 'en' ? 'Watch on Bilibili' : '在 Bilibili 打开';
        var playNowLabel = lang() === 'en' ? 'Play Video' : '点击播放视频';

        var screenHtml = '';
        if (isStagePlaying) {
            screenHtml = '<div class="video-stage-screen is-playing">'
                + '<iframe src="' + esc(playerUrl(item)) + '" scrolling="no" border="0" frameborder="no" framespacing="0" allowfullscreen="true" allow="autoplay; fullscreen; encrypted-media"></iframe>'
                + '</div>';
        } else {
            screenHtml = '<div class="video-stage-screen" role="button" tabindex="0" data-action="play-stage" aria-label="' + esc(playNowLabel + ': ' + title) + '">'
                + '<img class="video-stage-cover" src="' + esc(item.cover || '') + '" alt="' + esc(title) + '" width="1280" height="720" decoding="async">'
                + '<div class="video-stage-shade"></div>'
                + '<div class="video-stage-top">'
                + (tag ? '<span class="video-badge">' + esc(tag) + '</span>' : '')
                + (item.duration ? '<span class="video-duration"><i class="far fa-clock"></i> ' + esc(item.duration) + '</span>' : '')
                + '</div>'
                + '<button type="button" class="video-play-trigger" tabindex="-1" aria-hidden="true">'
                + '<span class="video-play-ring"></span>'
                + '<i class="fas fa-play"></i>'
                + '</button>'
                + '</div>';
        }

        var infoHtml = '<div class="video-stage-info">'
            + '<div class="video-stage-text">'
            + '<h3>' + esc(title) + '</h3>'
            + (desc ? '<p>' + esc(desc) + '</p>' : '')
            + '</div>'
            + '<div class="video-stage-actions">'
            + '<a class="video-bili-ext" href="' + esc(biliUrl(item)) + '" target="_blank" rel="noopener">'
            + '<i class="fab fa-bilibili"></i> <span>' + esc(watchOnBili) + '</span> <i class="fas fa-external-link-alt"></i>'
            + '</a>'
            + '</div>'
            + '</div>';

        stageEl.innerHTML = screenHtml + infoHtml;
    }

    function renderPlaylist(items) {
        if (!listEl || !items || !items.length) return;
        var nowPlayingText = lang() === 'en' ? 'Playing' : '当前选中';
        listEl.innerHTML = items.map(function (item, idx) {
            var isActive = idx === activeIndex;
            var title = pick(item, 'title');
            var tag = pick(item, 'tag');
            return '<button type="button" class="video-item' + (isActive ? ' is-active' : '') + '" data-video-index="' + idx + '" aria-pressed="' + (isActive ? 'true' : 'false') + '">'
                + '<div class="video-item-thumb">'
                + '<img src="' + esc(item.cover || '') + '" alt="' + esc(title) + '" width="320" height="180" loading="lazy" decoding="async">'
                + '<span class="video-item-play"><i class="fas ' + (isActive && isStagePlaying ? 'fa-volume-up' : 'fa-play') + '"></i></span>'
                + (item.duration ? '<span class="video-item-dur">' + esc(item.duration) + '</span>' : '')
                + '</div>'
                + '<div class="video-item-body">'
                + '<div class="video-item-meta">'
                + (tag ? '<span class="video-item-tag">' + esc(tag) + '</span>' : '')
                + (isActive ? '<span class="video-item-live">' + esc(nowPlayingText) + '</span>' : '<span class="video-item-date">' + esc(item.date || '') + '</span>')
                + '</div>'
                + '<h4>' + esc(title) + '</h4>'
                + '</div>'
                + '</button>';
        }).join('');
    }

    function renderAll() {
        if (!cache || !cache.items || !cache.items.length) return;
        renderStage(cache.items);
        renderPlaylist(cache.items);
    }

    function selectVideo(index, autoPlay) {
        if (!cache || !cache.items || !cache.items[index]) return;
        activeIndex = index;
        isStagePlaying = !!autoPlay;
        renderAll();
    }

    function openPromoModal(item) {
        if (!modalEl || !modalMount || !item) return;
        // 若页内主屏正在播放，先停止页内播放避免双音频重叠
        if (isStagePlaying) {
            isStagePlaying = false;
            renderAll();
        }
        var title = pick(item, 'title');
        if (modalTitle) modalTitle.textContent = title;
        if (modalBiliLink) modalBiliLink.href = biliUrl(item);
        modalMount.innerHTML = '<iframe src="' + esc(playerUrl(item)) + '" scrolling="no" border="0" frameborder="no" framespacing="0" allowfullscreen="true" allow="autoplay; fullscreen; encrypted-media"></iframe>';
        modalEl.classList.add('is-open');
        modalEl.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
    }

    function closePromoModal() {
        if (!modalEl || !modalEl.classList.contains('is-open')) return;
        modalEl.classList.remove('is-open');
        modalEl.setAttribute('aria-hidden', 'true');
        if (modalMount) modalMount.innerHTML = '';
        document.body.style.overflow = '';
    }

    function bindEvents() {
        if (stageEl) {
            stageEl.addEventListener('click', function (e) {
                var trigger = e.target.closest('[data-action="play-stage"]');
                if (!trigger) return;
                isStagePlaying = true;
                renderAll();
            });
            stageEl.addEventListener('keydown', function (e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                var trigger = e.target.closest('[data-action="play-stage"]');
                if (!trigger) return;
                e.preventDefault();
                isStagePlaying = true;
                renderAll();
            });
        }

        if (listEl) {
            listEl.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-video-index]');
                if (!btn) return;
                var idx = parseInt(btn.getAttribute('data-video-index'), 10);
                if (isNaN(idx)) return;
                // 点击右侧列表项：切换到该视频并立即在主屏播放
                selectVideo(idx, true);
                if (window.innerWidth <= 960 && stageEl) {
                    stageEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            });
        }

        if (promoBtn) {
            promoBtn.addEventListener('click', function (e) {
                e.preventDefault();
                if (!cache || !cache.items || !cache.items.length) return;
                var promoBvid = cache.promoBvid;
                var promoItem = null;
                for (var i = 0; i < cache.items.length; i++) {
                    if (cache.items[i].bvid === promoBvid || cache.items[i].promo) {
                        promoItem = cache.items[i];
                        break;
                    }
                }
                openPromoModal(promoItem || cache.items[0]);
            });
        }

        if (modalClose) {
            modalClose.addEventListener('click', closePromoModal);
        }
        if (modalEl) {
            modalEl.addEventListener('click', function (e) {
                if (e.target === modalEl || e.target.classList.contains('video-modal-backdrop')) {
                    closePromoModal();
                }
            });
        }
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') closePromoModal();
        });
    }

    function load() {
        fetch('data/videos.json', { cache: 'no-cache' })
            .then(function (resp) {
                if (!resp.ok) throw new Error('videos.json ' + resp.status);
                return resp.json();
            })
            .then(function (data) {
                cache = data || { items: [] };
                activeIndex = 0;
                isStagePlaying = false;
                renderAll();
            })
            .catch(function (err) {
                console.warn('[videos] 加载失败：', err.message);
            });
    }

    if (window.I18n && typeof window.I18n.onChange === 'function') {
        window.I18n.onChange(function () {
            if (!cache) return;
            // 语言切换时仅更新文字，不重置正在播放的 iframe
            if (isStagePlaying && stageEl) {
                var item = (cache.items && cache.items[activeIndex]) || null;
                if (item) {
                    var h3 = stageEl.querySelector('.video-stage-text h3');
                    var p = stageEl.querySelector('.video-stage-text p');
                    var ext = stageEl.querySelector('.video-bili-ext span');
                    if (h3) h3.textContent = pick(item, 'title');
                    if (p) p.textContent = pick(item, 'desc');
                    if (ext) ext.textContent = lang() === 'en' ? 'Watch on Bilibili' : '在 Bilibili 打开';
                }
                renderPlaylist(cache.items);
            } else {
                renderAll();
            }
        });
    }

    bindEvents();
    load();
})();
