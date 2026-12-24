/* Record a genuine accepted website consultation in GA4 only.
 * Never emit from the thank-you URL or send contact fields, lead ID or token.
 */
(function () {
  'use strict';
  const GA4_ID = 'G-JMYYM5NKN8';
  const SESSION_KEY = 'clavia_ga4_leads_sent';
  const WAIT_MS = 700;
  const seen = new Set();

  function consentAccepted() {
    try { return window.localStorage.getItem('clavia_consent') === 'accepted'; }
    catch (_) { return false; }
  }

  function alreadyReported(id) {
    if (seen.has(id)) return true;
    try {
      const previous = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) || '[]');
      return Array.isArray(previous) && previous.includes(id);
    } catch (_) { return false; }
  }

  function remember(id) {
    // Opaque ID stays in this browser session; it is never passed to Google.
    seen.add(id);
    try {
      const previous = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) || '[]');
      const ids = Array.isArray(previous) ? previous : [];
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(ids.concat(id).slice(-100)));
    } catch (_) { /* Measurement must not break the consultation. */ }
  }

  function cleanReferrer() {
    try { return new URL(document.referrer).origin; }
    catch (_) { return ''; }
  }

  function report(status, id) {
    if ((status !== 200 && status !== 201) ||
        (typeof id !== 'string' && typeof id !== 'number') ||
        !String(id).trim() || (typeof id === 'number' && !Number.isFinite(id)) ||
        !consentAccepted() || typeof window.gtag !== 'function') {
      return Promise.resolve(false);
    }
    id = String(id);
    if (alreadyReported(id)) return Promise.resolve(false);
    // Mark before dispatch to avoid concurrent duplicate callbacks.
    remember(id);
    return new Promise(resolve => {
      let done = false;
      let timer;
      const finish = (sent) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(sent);
      };
      timer = setTimeout(() => finish(false), WAIT_MS + 50);
      try {
        window.gtag('event', 'generate_lead', {
          send_to: GA4_ID,
          form_name: 'consulta',
          page_location: window.location.origin + window.location.pathname,
          page_referrer: cleanReferrer(),
          event_callback: () => finish(true),
          event_timeout: WAIT_MS
        });
      } catch (_) { finish(false); }
    });
  }

  window.ClaviaLeadMeasurement = { report };
})();