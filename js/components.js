/* ============================================
   Formax Racing Website - Shared Components
   ============================================ */

var Components = (function () {
    'use strict';

    var NAV_ITEMS = [
        { key: 'nav.home', label: '首页', href: '/#home', section: 'home' },
        { key: 'nav.about', label: '关于我们', href: '/#about', section: 'about' },
        { key: 'nav.cars', label: '赛车展示', href: '/#car', section: 'car' },
        { key: 'nav.race', label: '赛场动态', href: '/#race', section: 'race' },
        { key: 'nav.groups', label: '团队分组', href: '/#groups', section: 'groups' },
        { key: 'nav.team', label: '管理团队', url: 'team.html' },
        { key: 'nav.news', label: '车队动态', href: '/#news', section: 'news' },
        { key: 'nav.sponsors', label: '合作伙伴', href: '/#sponsors', section: 'sponsors' },
        { key: 'nav.contact', label: '联系我们', href: '/#contact', section: 'contact' }
    ];

    function buildNav(isHomePage) {
        var base = isHomePage ? '' : '/';
        var html = '';
        html += '<header>';
        html += '<div class="container">';
        html += '<nav>';
        html += '<div class="logo">';
        html += '<a href="' + (isHomePage ? '#home' : '/') + '">';
        html += '<img src="image/logo/logo.png" alt="Formax" width="770" height="149" data-i18n-alt="common.logoAlt">';
        html += '</a>';
        html += '</div>';
        html += '<ul class="nav-links">';

        NAV_ITEMS.forEach(function (item) {
            var href = item.url ? (base + item.url) : (isHomePage ? ('#' + item.section) : (base + '#' + item.section));
            html += '<li><a href="' + href + '" data-i18n="' + item.key + '">' + item.label + '</a></li>';
        });

        html += '</ul>';
        html += '<div class="hamburger">';
        html += '<i class="fas fa-bars"></i>';
        html += '</div>';
        html += '</nav>';
        html += '</div>';
        html += '</header>';
        return html;
    }

    /* 页脚社媒矩阵（微博 / 微信 / 抖音 / Bilibili） */
    var SOCIAL_LINKS = [
        { href: 'https://weibo.com/u/7822135530', title: 'Weibo', icon: 'fab fa-weibo' },
        { href: 'https://mp.weixin.qq.com/s/4kNCS-z1ISjhzN9l_gPppA', title: 'WeChat', icon: 'fab fa-weixin' },
        { href: 'https://www.douyin.com/user/MS4wLjABAAAASI_A4qRxl4_qRsqXSEQ-MmYTEQxgWa0QbR-hhTGfYvo', title: 'Douyin', icon: 'fab fa-tiktok' },
        { href: 'https://space.bilibili.com/398023708?spm_id_from=333.337.search-card.all.click', title: 'Bilibili', icon: 'fab fa-bilibili' }
    ];

    /* 页脚站内快速导航：hash 链接在子页面回首页对应锚点，html 页面根目录同级 */
    var FOOTER_LINKS = [
        { key: 'nav.about', label: '关于我们', href: '#about' },
        { key: 'nav.cars', label: '赛车展示', href: '#car' },
        { key: 'footer.ef26Link', label: 'E-Future 26 电车', href: 'EF26_detail.html' },
        { key: 'footer.af26Link', label: 'A-Future 26 无人车', href: 'AF26_detail.html' },
        { key: 'index.videos.title', label: '光影赛场', href: '#videos' },
        { key: 'nav.team', label: '管理团队', href: 'team.html' },
        { key: 'nav.sponsors', label: '合作伙伴', href: 'sponsor.html' },
        { key: 'nav.contact', label: '联系我们', href: 'contactus.html' }
    ];

    /* 6 辆车的元数据（详情页跨车型快速导航用） */
    var CARS = {
        EF26: { id: 'EF26', code: 'E04', name: 'E-Future 26', year: '2026', type: 'ev', url: 'EF26_detail.html', thumb: 'image/vehicle/EF26.webp', sibling: 'AF26', prevGen: 'EF25', nextGen: null },
        AF26: { id: 'AF26', code: 'A04', name: 'A-Future 26', year: '2026', type: 'av', url: 'AF26_detail.html', thumb: 'image/vehicle/AF26.webp', sibling: 'EF26', prevGen: 'AF25', nextGen: null },
        EF25: { id: 'EF25', code: 'E14', name: 'E-Future 25', year: '2025', type: 'ev', url: 'EF25_detail.html', thumb: 'image/vehicle/EF25.webp', sibling: 'AF25', prevGen: 'EF24', nextGen: 'EF26' },
        AF25: { id: 'AF25', code: 'A03', name: 'A-Future 25', year: '2025', type: 'av', url: 'AF25_detail.html', thumb: 'image/vehicle/AF25.webp', sibling: 'EF25', prevGen: 'AF24', nextGen: 'AF26' },
        EF24: { id: 'EF24', code: 'E18', name: 'E-Future 24', year: '2024', type: 'ev', url: 'EF24_detail.html', thumb: 'image/vehicle/EF24.webp', sibling: 'AF24', prevGen: null, nextGen: 'EF25' },
        AF24: { id: 'AF24', code: 'A04', name: 'A-Future 24', year: '2024', type: 'av', url: 'AF24_detail.html', thumb: 'image/vehicle/AF24.webp', sibling: 'EF24', prevGen: null, nextGen: 'AF25' }
    };
    var CAR_ORDER = ['EF26', 'AF26', 'EF25', 'AF25', 'EF24', 'AF24'];
    var CAR_SEASONS = [
        { year: '2026', cars: ['EF26', 'AF26'] },
        { year: '2025', cars: ['EF25', 'AF25'] },
        { year: '2024', cars: ['EF24', 'AF24'] }
    ];

    function typeKey(car) {
        return car && car.type === 'av' ? 'detail.switcher.typeAv' : 'detail.switcher.typeEv';
    }

    function typeClass(car) {
        return car && car.type === 'av' ? 'is-av' : 'is-ev';
    }

    function buildSocialLinks() {
        var html = '<div class="social-links">';
        SOCIAL_LINKS.forEach(function (item) {
            html += '<a href="' + item.href + '" target="_blank" rel="noopener" title="' + item.title + '" aria-label="' + item.title + '"><i class="' + item.icon + '"></i></a>';
        });
        html += '</div>';
        return html;
    }

    /* ---------- 页脚：品牌 / 站内导航 / 联系与社媒 三栏 ---------- */
    function buildFooter(isHomePage) {
        var base = isHomePage ? '' : '/';
        var html = '';
        html += '<footer>';
        html += '<div class="container">';
        html += '<div class="footer-grid">';

        /* 第一栏：品牌与学院归属 */
        html += '<div class="footer-brand">';
        html += '<img src="image/logo/logo.png" alt="Formax" class="footer-logo" width="770" height="149" data-i18n-alt="common.logoAlt">';
        html += '<img src="image/logo/scut-smae-white.png" alt="华南理工大学机械与汽车工程学院" class="footer-college-logo" width="1280" height="248" loading="lazy" decoding="async" data-i18n-alt="footer.affiliation">';
        html += '<p class="footer-slogan" data-i18n="footer.slogan">敢拼敢赢，精益求精</p>';
        html += '</div>';

        /* 第二栏：站内快速导航 */
        html += '<div class="footer-nav">';
        html += '<h4 data-i18n="footer.quickLinks">快速导航</h4>';
        html += '<nav class="footer-nav-links">';
        FOOTER_LINKS.forEach(function (item) {
            html += '<a href="' + base + item.href + '" data-i18n="' + item.key + '">' + item.label + '</a>';
        });
        html += '</nav>';
        html += '</div>';

        /* 第三栏：基地地址、官方邮箱与社媒矩阵 */
        html += '<div class="footer-contact">';
        html += '<h4 data-i18n="footer.contactTitle">联系与关注</h4>';
        html += '<p class="footer-meta"><i class="fas fa-map-marker-alt"></i> <span class="footer-address"><span data-i18n="footer.addressLine1">广州市天河区华南理工大学（五山校区）</span><span data-i18n="footer.addressLine2">汽车科技大楼 1 楼</span></span></p>';
        html += '<p class="footer-meta"><i class="fas fa-envelope"></i> <a href="mailto:formax@scutracing.com">formax@scutracing.com</a></p>';
        html += buildSocialLinks();
        html += '</div>';

        html += '</div>';
        html += '<div class="footer-bottom">';
        html += '<p><span data-i18n="footer.copyright">&copy; 2009-2026 Formax Racing</span> <span data-i18n="footer.rights">All rights reserved.</span></p>';
        html += '</div>';
        html += '</div>';
        html += '</footer>';
        return html;
    }

    /* ---------- 详情页跨车型快速导航 ---------- */

    /* 当前车辆：优先取传入 id，其次按 pathname（EF26_detail.html…），最后按页面标题兜底 */
    function detectCarId() {
        var path = '';
        try { path = decodeURIComponent(window.location.pathname || ''); } catch (e) { path = window.location.pathname || ''; }
        var m = path.match(/([AE])F(2[4-6])_detail\.html?$/i);
        if (m) {
            var id = m[1].toUpperCase() + 'F' + m[2];
            if (CARS[id]) return id;
        }
        var t = (document.title || '').match(/([AE])[-\s]?Future\s*(2[4-6])/i);
        if (t) {
            var tid = t[1].toUpperCase() + 'F' + t[2];
            if (CARS[tid]) return tid;
        }
        return null;
    }

    function buildSwitcherCard(labelKey, labelText, car) {
        if (!car) return '';
        var html = '';
        html += '<a class="car-switcher-card ' + typeClass(car) + '" href="' + car.url + '">';
        html += '<div class="car-switcher-thumb"><img src="' + car.thumb + '" alt="' + car.name + '" width="300" height="200" loading="lazy" decoding="async"></div>';
        html += '<div class="car-switcher-body">';
        html += '<span class="car-switcher-label" data-i18n="' + labelKey + '">' + labelText + '</span>';
        html += '<strong class="car-switcher-name">' + car.name + '</strong>';
        html += '<span class="car-switcher-meta">';
        html += '<span class="car-switcher-tag" data-i18n="' + typeKey(car) + '">' + (car.type === 'av' ? '无人车' : '电车') + '</span>';
        html += '<span class="car-switcher-year">' + car.year + '</span>';
        html += '</span>';
        html += '</div>';
        html += '<span class="car-switcher-arrow" aria-hidden="true"><i class="fas fa-arrow-right"></i></span>';
        html += '</a>';
        return html;
    }

    function buildCarSwitcher(currentId) {
        var car = CARS[currentId];
        if (!car) return '';
        var sibling = CARS[car.sibling] || null;
        var prevGen = car.prevGen ? CARS[car.prevGen] : null;
        var nextGen = car.nextGen ? CARS[car.nextGen] : null;

        var html = '';
        html += '<section class="car-switcher" aria-label="Car navigation">';
        html += '<div class="car-switcher-head">';
        html += '<h2 class="car-switcher-title" data-i18n="detail.switcher.title">探索其他赛车</h2>';
        html += '<div class="car-switcher-all">';
        html += '<span class="car-switcher-all-label" data-i18n="detail.switcher.allCars">全部车型</span>';
        html += '<div class="car-switcher-seasons">';
        CAR_SEASONS.forEach(function (group) {
            html += '<div class="car-switcher-season">';
            html += '<span class="season-badge">' + group.year + '</span>';
            group.cars.forEach(function (id) {
                var item = CARS[id];
                var isCurrent = id === currentId;
                html += '<a class="car-switcher-pill ' + typeClass(item) + (isCurrent ? ' is-current' : '') + '" href="' + item.url + '"'
                    + (isCurrent ? ' aria-current="page"' : '') + '>'
                    + '<span class="pill-id">' + item.id + '</span>'
                    + '</a>';
            });
            html += '</div>';
        });
        html += '</div>';
        html += '</div>';
        html += '</div>';

        html += '<div class="car-switcher-links">';
        if (sibling) {
            var sibKey = sibling.type === 'av' ? 'detail.switcher.sameSeasonAv' : 'detail.switcher.sameSeasonEv';
            var sibText = sibling.type === 'av' ? '同赛季无人车' : '同赛季电车';
            html += buildSwitcherCard(sibKey, sibText, sibling);
        }
        html += buildSwitcherCard('detail.switcher.prevGen', '上一代赛车', prevGen);
        html += buildSwitcherCard('detail.switcher.nextGen', '下一代赛车', nextGen);
        html += '</div>';
        html += '</section>';
        return html;
    }

    function renderCarSwitcher(currentCarId) {
        var id = currentCarId || detectCarId();
        if (!id || !CARS[id]) return false;
        /* 只在 6 个赛车详情页注入（具备详情页结构） */
        var awards = document.querySelector('.awards-section');
        if (!awards && !document.querySelector('.car-detail-header')) return false;
        if (document.querySelector('.car-switcher')) return false;

        var container = (awards && awards.parentElement && awards.parentElement.classList.contains('container'))
            ? awards.parentElement
            : document.querySelector('.container');
        if (!container) return false;

        var wrapper = document.createElement('div');
        wrapper.innerHTML = buildCarSwitcher(id);
        var node = wrapper.firstChild;
        if (!node) return false;
        if (awards && awards.parentNode === container) {
            container.insertBefore(node, awards.nextSibling);
        } else {
            container.appendChild(node);
        }
        return true;
    }

    return {
        injectHeader: function (isHomePage) {
            var navHtml = buildNav(isHomePage === true);
            var body = document.body;
            var placeholder = document.getElementById('nav-placeholder') || document.createElement('div');
            if (!placeholder.id) {
                placeholder.id = 'nav-placeholder';
                body.insertBefore(placeholder, body.firstChild);
            }
            placeholder.outerHTML = navHtml;
        },

        injectFooter: function (isHomePage) {
            var footerHtml = buildFooter(isHomePage === true);
            var body = document.body;
            var placeholder = document.getElementById('footer-placeholder') || document.createElement('div');
            if (!placeholder.id) {
                placeholder.id = 'footer-placeholder';
                body.appendChild(placeholder);
            }
            placeholder.outerHTML = footerHtml;
        },

        /* 详情页跨车型快速导航：传 id 则强制渲染，否则按当前页面自动识别 6 辆车之一 */
        injectCarSwitcher: function (currentCarId) {
            return renderCarSwitcher(currentCarId);
        },

        injectAll: function (isHomePage) {
            this.injectHeader(isHomePage);
            this.injectFooter(isHomePage);
            this.injectCarSwitcher();
        }
    };
})();
