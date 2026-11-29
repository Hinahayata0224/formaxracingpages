/* ============================================
   Formax Racing Website - Advanced Effects
   ============================================ */

(function () {
    'use strict';

    /* Skip all animations if user prefers reduced motion */
    var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ---------- Scroll Reveal + Counter (combined Observer) ---------- */
    /*
     * 动态渲染的区块（赞助商墙、新闻列表、赛场卡片、人物故事等）在 DOMContentLoaded
     * 之后才被 fetch 回调插入。若只在 init 时做一次性 querySelectorAll，这些后插入的
     * [data-reveal-stagger] 永远拿不到 .revealed，其子元素会被 css/effects.css 的
     * `[data-reveal-stagger] > * { opacity: 0 }` 永久隐藏。
     *
     * 这里做三重防御：
     *   1) MutationObserver 监听 document.body 的 childList + subtree，自动接管后插入的节点；
     *   2) 已存在的 [data-reveal*] 容器内部后插入子节点时，重新接管该容器；
     *   3) 暴露 window.FormaxEffects.observeReveal(root) 供数据模块渲染完毕后主动调用；
     * 并且在不支持 IntersectionObserver（或用户开启「减少动态效果」）时直接加 .revealed，
     * 保证任何环境下都不会留下 opacity: 0 的隐形内容。
     */
    var REVEAL_SELECTOR = '[data-reveal], [data-reveal-left], [data-reveal-right], [data-reveal-stagger], .count-up';
    var REVEAL_ATTRS = ['data-reveal', 'data-reveal-left', 'data-reveal-right', 'data-reveal-stagger'];
    var REVEAL_ROOT_MARGIN = '0px 0px -30px 0px';
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };

    var revealObserver = null;
    var revealMutationObserver = null;
    var revealReady = false;
    var revealTracked = (typeof window.WeakSet === 'function') ? new WeakSet() : null;

    function isRevealContainer(el) {
        if (!el || el.nodeType !== 1) return false;
        for (var i = 0; i < REVEAL_ATTRS.length; i++) {
            if (el.hasAttribute(REVEAL_ATTRS[i])) return true;
        }
        return false;
    }

    function runCounter(el) {
        if (!el.classList.contains('count-up') || el.dataset.animated) return;
        el.dataset.animated = '1';

        var target = parseInt(el.getAttribute('data-count'), 10) || 0;
        var suffix = el.getAttribute('data-suffix') || '';
        var duration = prefersReducedMotion ? 0 : 1200;
        var startTime = null;

        function animate(now) {
            if (!startTime) startTime = now;
            var progress = Math.min((now - startTime) / duration, 1);
            var eased = 1 - Math.pow(1 - progress, 3);
            if (progress < 1) {
                el.textContent = Math.floor(eased * target) + suffix;
                raf(animate);
            } else {
                el.textContent = target + suffix;
            }
        }

        if (prefersReducedMotion) {
            el.textContent = target + suffix;
        } else {
            raf(animate);
        }
    }

    function revealElement(el) {
        if (isRevealContainer(el)) {
            el.classList.add('revealed');
            if (prefersReducedMotion) {
                el.style.opacity = '1';
                el.style.transform = 'none';
            }
        }
        runCounter(el);
    }

    function onRevealIntersect(entries) {
        for (var i = 0; i < entries.length; i++) {
            var entry = entries[i];
            if (!entry.isIntersecting) continue;
            revealElement(entry.target);
            if (revealObserver) revealObserver.unobserve(entry.target);
        }
    }

    /* 接管 root（含 root 自身及其后代）中所有尚未 reveal 的节点 */
    function observeReveal(root) {
        var scope = root || document;
        var nodes = [];

        if (scope.nodeType === 1 && isRevealContainer(scope)) nodes.push(scope);
        if (typeof scope.querySelectorAll === 'function') {
            var found = scope.querySelectorAll(REVEAL_SELECTOR);
            for (var i = 0; i < found.length; i++) nodes.push(found[i]);
        }
        if (!nodes.length) return;

        for (var j = 0; j < nodes.length; j++) {
            var el = nodes[j];

            /* 不支持 IntersectionObserver 或减少动效：立刻显示，绝不留下隐形内容 */
            if (!revealObserver || prefersReducedMotion) {
                revealElement(el);
                continue;
            }

            if (revealTracked && revealTracked.has(el)) continue;
            if (el.classList.contains('revealed') && !el.classList.contains('count-up')) continue;

            if (revealTracked) revealTracked.add(el);
            revealObserver.observe(el);
        }
    }

    /* 后插入的子节点落在「已存在但尚未 reveal」的容器内时，重新接管该容器 */
    function observeRevealAncestors(node) {
        var parent = node ? node.parentNode : null;
        var depth = 0;
        while (parent && parent.nodeType === 1 && parent !== document.body && depth < 4) {
            if (isRevealContainer(parent)) observeReveal(parent);
            parent = parent.parentNode;
            depth++;
        }
    }

    function startRevealMutationObserver() {
        if (typeof window.MutationObserver !== 'function') return;
        if (!document.body) {
            /* 脚本在 <head> 里提前调用时，等 body 就绪再挂 */
            document.addEventListener('DOMContentLoaded', startRevealMutationObserver);
            return;
        }
        if (revealMutationObserver) return;

        var queue = [];
        var scheduled = false;

        function flush() {
            scheduled = false;
            var batch = queue;
            queue = [];
            for (var i = 0; i < batch.length; i++) {
                observeReveal(batch[i]);
                observeRevealAncestors(batch[i]);
            }
        }

        function scheduleFlush() {
            if (scheduled) return;
            scheduled = true;
            raf(flush);
            /* rAF 在后台标签页会被节流/暂停，用定时器兜底，保证动态内容不会长期停在 opacity: 0 */
            setTimeout(flush, 120);
        }

        revealMutationObserver = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                if (!added || !added.length) continue;
                for (var j = 0; j < added.length; j++) {
                    if (added[j] && added[j].nodeType === 1) queue.push(added[j]);
                }
            }
            if (!queue.length) return;
            scheduleFlush();
        });

        revealMutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    function initScrollReveal() {
        if (revealReady) return;
        revealReady = true;

        if (typeof window.IntersectionObserver === 'function' && !prefersReducedMotion) {
            revealObserver = new IntersectionObserver(onRevealIntersect, {
                threshold: 0.1,
                rootMargin: REVEAL_ROOT_MARGIN
            });
        }

        observeReveal(document);
        startRevealMutationObserver();
    }

    /* 供外部（数据驱动模块）主动调用：渲染完成后 FormaxEffects.observeReveal(容器) */
    window.FormaxEffects = {
        observeReveal: function (root) {
            if (!revealReady) initScrollReveal();
            observeReveal(root);
        },
        revealAll: function () {
            var els = document.querySelectorAll(REVEAL_SELECTOR);
            for (var i = 0; i < els.length; i++) revealElement(els[i]);
        }
    };

    /* ---------- Parallax Effect ---------- */
    function initParallax() {
        if (prefersReducedMotion) return;

        var heroEls = document.querySelectorAll('[data-parallax]');
        if (!heroEls.length) return;

        var ticking = false;

        function updateParallax() {
            var scrollY = window.pageYOffset;
            heroEls.forEach(function (el) {
                var speed = parseFloat(el.getAttribute('data-parallax')) || 0.3;
                var rect = el.getBoundingClientRect();
                var windowH = window.innerHeight;
                if (rect.bottom > 0 && rect.top < windowH) {
                    el.style.transform = 'translateY(' + (scrollY * speed) + 'px)';
                }
            });
            ticking = false;
        }

        window.addEventListener('scroll', function () {
            if (!ticking) {
                requestAnimationFrame(updateParallax);
                ticking = true;
            }
        }, { passive: true });

        updateParallax();
    }

    /* ---------- Nav Scroll Effect ---------- */
    function initNavScroll() {
        var header = document.querySelector('header');
        if (!header) return;

        var ticking = false;

        window.addEventListener('scroll', function () {
            if (!ticking) {
                requestAnimationFrame(function () {
                    if (window.pageYOffset > 60) {
                        header.classList.add('nav-scrolled');
                    } else {
                        header.classList.remove('nav-scrolled');
                    }
                    ticking = false;
                });
                ticking = true;
            }
        }, { passive: true });
    }

    /* ---------- Init All ---------- */
    function init() {
        initScrollReveal();
        initParallax();
        initNavScroll();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
