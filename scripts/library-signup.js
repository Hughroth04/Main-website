/**
 * Library hub signup toggle
 * Expands/collapses the inline subscribe form under the hub CTA.
 * Form submit handling is provided by newsletter-subscribe.js via [data-newsletter-form].
 */
(function () {
  'use strict';

  function init() {
    var toggle = document.getElementById('library-signup-toggle');
    var panel = document.getElementById('library-signup-panel');
    if (!toggle || !panel) return;

    var emailInput = panel.querySelector('input[type="email"]');
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var isOpen = false;
    var closingTimer = null;

    function openPanel() {
      if (closingTimer) {
        clearTimeout(closingTimer);
        closingTimer = null;
      }

      isOpen = true;
      toggle.setAttribute('aria-expanded', 'true');
      panel.removeAttribute('inert');
      panel.setAttribute('aria-hidden', 'false');

      // Force reflow so the open transition runs after inert/aria updates
      void panel.offsetHeight;
      panel.classList.add('is-open');

      if (emailInput) {
        window.requestAnimationFrame(function () {
          emailInput.focus();
        });
      }
    }

    function closePanel() {
      if (!isOpen) return;

      isOpen = false;
      toggle.setAttribute('aria-expanded', 'false');
      panel.classList.remove('is-open');
      panel.setAttribute('aria-hidden', 'true');

      function finalizeClose() {
        panel.setAttribute('inert', '');
        closingTimer = null;
      }

      if (reduceMotion) {
        finalizeClose();
        return;
      }

      closingTimer = window.setTimeout(finalizeClose, 380);
    }

    toggle.addEventListener('click', function () {
      if (isOpen) {
        closePanel();
      } else {
        openPanel();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
