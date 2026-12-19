(function() {
  'use strict';

  var TRACK_ENDPOINT = '/api/track';
  var PAGE = window.location.pathname.replace(/^\//, '').replace(/\.html$/, '') || 'index';

  function sendTrack(linkType) {
    if (!linkType) return;

    var data = JSON.stringify({ linkType: linkType, page: PAGE });

    if (navigator.sendBeacon) {
      var blob = new Blob([data], { type: 'application/json' });
      navigator.sendBeacon(TRACK_ENDPOINT, blob);
    } else {
      fetch(TRACK_ENDPOINT, {
        method: 'POST',
        body: data,
        headers: { 'Content-Type': 'application/json' },
        keepalive: true
      }).catch(function() {});
    }
  }

  // Exported for newsletter-subscribe.js (signup tracked once on success only)
  window.trackClick = sendTrack;

  function isGiveLink(href) {
    return href && href.indexOf('alvinmbc.com/give') !== -1;
  }

  function isEventsLink(href) {
    if (!href) return false;
    var lower = href.toLowerCase();
    return lower.indexOf('theobp.com/events') !== -1;
  }

  function isNewsletterPdfLink(href) {
    return href && href.indexOf('mailchi.mp/') !== -1;
  }

  function isYoutubeLink(href) {
    if (!href) return false;
    var lower = href.toLowerCase();
    return lower.indexOf('youtube.com/') !== -1 || lower.indexOf('youtu.be/') !== -1;
  }

  function handleClick(e) {
    var target = e.target;
    while (target && target !== document.body) {
      if (target.tagName === 'A' && target.href) {
        // Prefer explicit data-track (newsletter_card, newsletter_latest, etc.)
        var tracked = target.getAttribute('data-track');
        if (tracked) {
          sendTrack(tracked);
          return;
        }

        var href = target.href;
        if (isGiveLink(href)) {
          sendTrack('give');
          return;
        }
        if (isEventsLink(href)) {
          sendTrack('events');
          return;
        }
        if (isNewsletterPdfLink(href)) {
          sendTrack('newsletter_pdf');
          return;
        }
        if (isYoutubeLink(href)) {
          sendTrack('youtube');
          return;
        }
      }
      target = target.parentElement;
    }
  }

  document.addEventListener('click', handleClick, true);
  // newsletter_signup is recorded once from newsletter-subscribe.js on successful subscribe
})();
