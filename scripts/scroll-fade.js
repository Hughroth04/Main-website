/**
 * Scroll-Triggered Fade-In Animation
 * 
 * Applies a scroll-triggered opacity fade to elements within containers
 * marked with [data-scroll-fade]. Matches Squarespace 7.1 Global Animations
 * "fade" behavior: pure opacity transition, 0.9s linear, individual elements.
 * 
 * Features:
 * - Pure opacity fade (0 to 1) with no translate/scale
 * - 0.9s linear transition
 * - Individual elements fade (headings, paragraphs, images, list items, etc.)
 * - Triggers once when element enters viewport from bottom
 * - Elements visible on initial load appear immediately (no flash)
 * - Subtle stagger (~0.6s max) when multiple elements enter together
 * - Respects prefers-reduced-motion
 * - Opt-out via data-scroll-fade="none" on specific elements
 * 
 * Usage:
 *   <section data-scroll-fade>
 *     <h1>Fades in when scrolled into view</h1>
 *     <p>This too</p>
 *     <img src="..." data-scroll-fade="none"> <!-- Opt-out -->
 *   </section>
 */
(function() {
  'use strict';

  var FADE_DURATION = 900;
  var STAGGER_DELAY = 50;
  var MAX_STAGGER = 600;

  var FADE_SELECTORS = [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p',
    'img',
    'figure',
    'li',
    'blockquote',
    'time',
    'button',
    'a.btn',
    '.newsletter-video',
    'iframe',
    '.newsletter-card',
    '.blog-card',
    '.library-card',
    '.evangelism-jump-link',
    '.evangelism-section-title',
    '.evangelism-section-subtitle',
    '.evangelism-latest-link',
    '.newsletter-nav-link:not(.newsletter-nav-disabled)',
    '.newsletter-signup-form',
    'form',
    'hr'
  ].join(', ');

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  if (typeof IntersectionObserver === 'undefined') {
    return;
  }

  function getViewportTop() {
    return window.pageYOffset || document.documentElement.scrollTop || 0;
  }

  function getViewportHeight() {
    return window.innerHeight || document.documentElement.clientHeight || 0;
  }

  function isElementInOrAboveViewport(el) {
    var rect = el.getBoundingClientRect();
    return rect.top < getViewportHeight();
  }

  function setupScrollFade() {
    var containers = document.querySelectorAll('[data-scroll-fade]');
    if (!containers.length) return;

    var elementsToFade = [];
    var elementsAlreadyVisible = [];

    containers.forEach(function(container) {
      if (container.getAttribute('data-scroll-fade') === 'none') return;

      var candidates = container.querySelectorAll(FADE_SELECTORS);
      candidates.forEach(function(el) {
        if (el.getAttribute('data-scroll-fade') === 'none') return;
        if (el.closest('[data-scroll-fade="none"]')) return;

        if (el.tagName === 'LI' && el.closest('ul, ol')) {
          var list = el.closest('ul, ol');
          if (list && list.closest('[data-scroll-fade]') === container) {
            // ok
          }
        }

        if (el.tagName === 'IMG' && el.closest('figure.gallery-item')) {
          return;
        }
        if (el.tagName === 'FIGURE' && el.classList.contains('gallery-item')) {
          // ok - fade the figure
        }

        if (isElementInOrAboveViewport(el)) {
          elementsAlreadyVisible.push(el);
        } else {
          elementsToFade.push(el);
        }
      });
    });

    elementsAlreadyVisible.forEach(function(el) {
      el.classList.add('scroll-fade-visible');
    });

    elementsToFade.forEach(function(el) {
      el.classList.add('scroll-fade-ready');
    });

    var pendingBatch = [];
    var batchTimeout = null;

    function processBatch() {
      var batch = pendingBatch.slice();
      pendingBatch = [];
      batchTimeout = null;

      batch.sort(function(a, b) {
        return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
      });

      var delay = 0;
      batch.forEach(function(el, index) {
        var stagger = Math.min(index * STAGGER_DELAY, MAX_STAGGER);
        setTimeout(function() {
          el.classList.remove('scroll-fade-ready');
          el.classList.add('scroll-fade-visible');
        }, stagger);
      });
    }

    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting && entry.target.classList.contains('scroll-fade-ready')) {
          pendingBatch.push(entry.target);
          observer.unobserve(entry.target);

          if (batchTimeout) clearTimeout(batchTimeout);
          batchTimeout = setTimeout(processBatch, 16);
        }
      });
    }, {
      rootMargin: '0px 0px -50px 0px',
      threshold: 0
    });

    elementsToFade.forEach(function(el) {
      observer.observe(el);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupScrollFade);
  } else {
    setupScrollFade();
  }
})();
