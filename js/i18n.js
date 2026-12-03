/* ============================================
   Formax Racing Website - i18n Translation Engine
   ============================================ */

var I18n = (function () {
    'use strict';

    var currentLocale = 'zh';
    var translations = {};
    var fallbackLocale = 'zh';
    var supportedLocales = ['zh', 'en'];
    var localeNames = { zh: '中', en: 'EN' };

    // ---------- 获取当前语言 ----------
    function detectLocale() {
        // 1) Check localStorage
        var stored = localStorage.getItem('formax-lang');
        if (stored && supportedLocales.indexOf(stored) !== -1) {
            return stored;
        }
        // 2) Check URL parameter
        var params = new URLSearchParams(window.location.search);
        var urlLang = params.get('lang');
        if (urlLang && supportedLocales.indexOf(urlLang) !== -1) {
            return urlLang;
        }
        // 3) Check browser language
        var browserLang = (navigator.language || navigator.userLanguage || '').split('-')[0];
        if (browserLang === 'zh') return 'zh';
        if (browserLang === 'en') return 'en';
        // 4) Default
        return fallbackLocale;
    }

    // ---------- 加载翻译文件 ----------
    function loadLocale(locale) {
        return fetch('locales/' + locale + '.json')
            .then(function (resp) {
                if (!resp.ok) throw new Error('Failed to load locale: ' + locale);
                return resp.json();
            })
            .then(function (data) {
                translations[locale] = data;
                return data;
            });
    }

    // ---------- 获取嵌套翻译 ----------
    function getTranslation(locale, key) {
        var parts = key.split('.');
        var obj = translations[locale];
        if (!obj) return null;
        for (var i = 0; i < parts.length; i++) {
            if (obj[parts[i]] === undefined) return null;
            obj = obj[parts[i]];
        }
        return typeof obj === 'string' ? obj : null;
    }

    // ---------- 翻译单个元素 ----------
    function translateElement(el, locale) {
        // data-i18n (textContent)
        var key = el.getAttribute('data-i18n');
        if (key) {
            var text = getTranslation(locale, key);
            if (!text) text = getTranslation(fallbackLocale, key);
            if (text) el.textContent = text;
        }

        // data-i18n-placeholder
        var phKey = el.getAttribute('data-i18n-placeholder');
        if (phKey) {
            var phText = getTranslation(locale, phKey);
            if (!phText) phText = getTranslation(fallbackLocale, phKey);
            if (phText) el.setAttribute('placeholder', phText);
        }

        // data-i18n-alt
        var altKey = el.getAttribute('data-i18n-alt');
        if (altKey) {
            var altText = getTranslation(locale, altKey);
            if (!altText) altText = getTranslation(fallbackLocale, altKey);
            if (altText) el.setAttribute('alt', altText);
        }

        // data-i18n-title
        var titleKey = el.getAttribute('data-i18n-title');
        if (titleKey) {
            var titleText = getTranslation(locale, titleKey);
            if (!titleText) titleText = getTranslation(fallbackLocale, titleKey);
            if (titleText) el.setAttribute('title', titleText);
        }

        // data-i18n-content (meta description 等使用 content 属性的标签)
        var contentKey = el.getAttribute('data-i18n-content');
        if (contentKey) {
            var contentText = getTranslation(locale, contentKey);
            if (!contentText) contentText = getTranslation(fallbackLocale, contentKey);
            if (contentText) el.setAttribute('content', contentText);
        }

        // data-i18n-html (innerHTML)
        var htmlKey = el.getAttribute('data-i18n-html');
        if (htmlKey) {
            var htmlText = getTranslation(locale, htmlKey);
            if (!htmlText) htmlText = getTranslation(fallbackLocale, htmlKey);
            if (htmlText) el.innerHTML = htmlText;
        }
    }

    // ---------- 翻译整个页面 ----------
    function translatePage(locale) {
        var all = document.querySelectorAll('[data-i18n], [data-i18n-placeholder], [data-i18n-alt], [data-i18n-title], [data-i18n-content], [data-i18n-html]');
        all.forEach(function (el) {
            translateElement(el, locale);
        });

        // Update <html lang>
        document.documentElement.setAttribute('lang', locale === 'zh' ? 'zh-CN' : 'en');

        // Update language switcher
        updateSwitcherUI(locale);

        // 通知订阅者（数据驱动的区块，如新闻列表，需要按新语言重渲染）
        changeHandlers.forEach(function (fn) {
            try { fn(locale); } catch (e) { /* 单个订阅者出错不影响翻译 */ }
        });
    }

    // ---------- 语言变化订阅 ----------
    var changeHandlers = [];

    function onChange(fn) {
        if (typeof fn === 'function') changeHandlers.push(fn);
    }

    // ---------- 更新语言切换器 UI ----------
    function updateSwitcherUI(locale) {
        var links = document.querySelectorAll('.lang-switch a, .lang-float a');
        links.forEach(function (link) {
            var linkLang = link.getAttribute('data-lang');
            if (linkLang === locale) {
                link.classList.add('active');
            } else {
                link.classList.remove('active');
            }
        });
    }

    // ---------- 构建语言切换器 HTML ----------
    function buildSwitcher(inNav) {
        var html = '';
        if (inNav) {
            html += '<div class="lang-switch">';
            supportedLocales.forEach(function (loc, i) {
                if (i > 0) html += '<span class="lang-sep">|</span>';
                html += '<a href="javascript:void(0)" data-lang="' + loc + '">' + localeNames[loc] + '</a>';
            });
            html += '</div>';
        } else {
            html += '<div class="lang-float">';
            supportedLocales.forEach(function (loc) {
                html += '<a href="javascript:void(0)" data-lang="' + loc + '">' + localeNames[loc] + '</a>';
            });
            html += '</div>';
        }
        return html;
    }

    // ---------- 注入语言切换器 ----------
    function injectSwitcher() {
        // Inject into nav
        var navLinks = document.querySelector('.nav-links');
        if (navLinks) {
            var switcherContainer = document.createElement('li');
            switcherContainer.innerHTML = buildSwitcher(true);
            var switcherDiv = switcherContainer.firstChild;
            navLinks.appendChild(switcherDiv);
        }

        /*
         * 移动端切换器：注入到顶部导航栏内（汉堡按钮左侧），不再固定在视口右下角。
         * 原来的右下角双圆球会常驻压住正文段落、赛车卡规格数字与详情页规格卡，
         * 属于永久遮挡内容的控件；放进导航栏后既不遮挡正文，又始终可见可点。
         * 找不到 nav 时（极少数页面未注入 header）回退到 body，保持功能可用。
         */
        var floatDiv = document.createElement('div');
        floatDiv.innerHTML = buildSwitcher(false);
        var floatNode = floatDiv.firstChild;
        var nav = document.querySelector('header nav');
        var hamburger = document.querySelector('header nav .hamburger');
        if (nav && hamburger && hamburger.parentNode === nav) {
            nav.insertBefore(floatNode, hamburger);
        } else if (nav) {
            nav.appendChild(floatNode);
        } else {
            document.body.appendChild(floatNode);
        }
    }

    // ---------- 绑定语言切换事件 ----------
    function bindSwitcherEvents() {
        document.addEventListener('click', function (e) {
            var target = e.target;
            if (target.hasAttribute('data-lang') || (target.parentElement && target.parentElement.hasAttribute('data-lang'))) {
                var link = target.hasAttribute('data-lang') ? target : target.parentElement;
                var newLocale = link.getAttribute('data-lang');
                if (newLocale && supportedLocales.indexOf(newLocale) !== -1 && newLocale !== currentLocale) {
                    setLocale(newLocale);
                }
            }
        });
    }

    // ---------- 设置语言 ----------
    /*
     * 不再对 document.body 做 opacity: 0 的淡出/淡入：
     *   1) 顶部导航栏是 position: fixed，挂在 body 上的透明度会把它一起隐藏 → 整页闪白/闪黑；
     *   2) translatePage() 的文本替换完全在内存中同步完成（翻译文件已预加载），
     *      本来就不需要先把页面隐藏 150ms 再显示；
     *   3) body 上的 transition 还会和页面自身样式互相干扰，导致掉帧。
     * 现在直接同步切换文案：切换立即生效、导航栏稳定不闪。
     * （instant 参数保留以兼容既有调用，两种模式现在都是即时切换。）
     */
    function setLocale(locale, instant) {
        if (supportedLocales.indexOf(locale) === -1) return;

        var prev = currentLocale;
        currentLocale = locale;
        localStorage.setItem('formax-lang', locale);

        // Load translation if not loaded yet
        var promise;
        if (translations[locale]) {
            promise = Promise.resolve(translations[locale]);
        } else {
            promise = loadLocale(locale);
        }

        return promise.then(function () {
            translatePage(locale);

            // 兼容旧接口：除 onChange 订阅外，再派发一次 DOM 事件，方便页面级脚本监听
            try {
                document.dispatchEvent(new CustomEvent('i18n:change', {
                    detail: { locale: locale, previous: prev }
                }));
            } catch (e) { /* 老浏览器不支持 CustomEvent 构造器时忽略 */ }
        }, function (err) {
            // 仅当翻译文件加载失败时回滚：避免 <html lang> 与文案不一致
            currentLocale = prev;
            localStorage.setItem('formax-lang', prev);
            console.warn('[i18n] 切换语言失败：', err && err.message);
        });
    }

    // ---------- 公共 API: t() ----------
    function t(key, locale) {
        var loc = locale || currentLocale;
        var text = getTranslation(loc, key);
        if (!text) text = getTranslation(fallbackLocale, key);
        return text || key;
    }

    // ---------- 初始化 ----------
    function init() {
        var detected = detectLocale();
        currentLocale = detected;

        // Inject language switcher
        injectSwitcher();
        bindSwitcherEvents();

        // Load default locale and translate
        return loadLocale(detected).then(function () {
            // Also preload the other locale in background
            var other = supportedLocales.filter(function (l) { return l !== detected; })[0];
            loadLocale(other).catch(function () {});

            // Set html lang
            document.documentElement.setAttribute('lang', detected === 'zh' ? 'zh-CN' : 'en');

            return detected;
        });
    }

    // ---------- 导出公共 API ----------
    return {
        init: init,
        setLocale: setLocale,
        getLocale: function () { return currentLocale; },
        t: t,
        translatePage: function () { translatePage(currentLocale); },
        onChange: onChange,
        supported: supportedLocales,
        localeNames: localeNames
    };
})();
