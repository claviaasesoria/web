/* Record a genuine accepted website consultation in GA4 and Google Ads.
 * Conversion events never emit from the thank-you URL and never send contact
 * fields, lead IDs or confirmation tokens to Google.
 */
(function () {
  'use strict';
  const GA4_ID = 'G-JMYYM5NKN8';
  const ADS_SEND_TO = 'AW-17976955492/2yR3CIi4m-gcEOSkivxC';
  const CONFIRM_ENDPOINT = 'https://clavia-leads-api.noisy-sea-21c2.workers.dev/api/leads/confirm';
  const GA4_SESSION_KEY = 'clavia_ga4_leads_sent';
  const ADS_SESSION_KEY = 'clavia_ads_leads_sent';
  const WAIT_MS = 700;
  const ga4Seen = new Set();
  const adsSeen = new Set();

  function consentAccepted() {
    try { return window.localStorage.getItem('clavia_consent') === 'accepted'; }
    catch (_) { return false; }
  }

  function alreadyReported(id, sessionKey, seen) {
    if (seen.has(id)) return true;
    try {
      const previous = JSON.parse(window.sessionStorage.getItem(sessionKey) || '[]');
      return Array.isArray(previous) && previous.includes(id);
    } catch (_) { return false; }
  }

  function remember(id, sessionKey, seen) {
    // Opaque ID stays in this browser session; it is never passed to Google.
    seen.add(id);
    try {
      const previous = JSON.parse(window.sessionStorage.getItem(sessionKey) || '[]');
      const ids = Array.isArray(previous) ? previous : [];
      window.sessionStorage.setItem(sessionKey, JSON.stringify(ids.concat(id).slice(-100)));
    } catch (_) { /* Measurement must not break the consultation. */ }
  }

  function cleanReferrer() {
    try { return new URL(document.referrer).origin; }
    catch (_) { return ''; }
  }

  function validAcceptedLead(status, id) {
    return (status === 200 || status === 201) &&
      (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) &&
      !!String(id).trim();
  }

  function reportEvent(status, id, event, sendTo, sessionKey, seen, extra) {
    if (!validAcceptedLead(status, id) ||
        !consentAccepted() || typeof window.gtag !== 'function') {
      return Promise.resolve(false);
    }
    id = String(id);
    if (alreadyReported(id, sessionKey, seen)) return Promise.resolve(false);
    // Mark before dispatch to avoid concurrent duplicate callbacks.
    remember(id, sessionKey, seen);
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
        window.gtag('event', event, Object.assign({
          send_to: sendTo,
          page_location: window.location.origin + window.location.pathname,
          page_referrer: cleanReferrer(),
          event_callback: () => finish(true),
          event_timeout: WAIT_MS,
          // Explicit event-level opt-out from automatic user-provided data.
          // An empty object is intentional, never populated with identity fields.
          user_data: {}
        }, extra));
      } catch (_) { finish(false); }
    });
  }

  // Keep the existing GA4 reporting interface and its dedupe state intact.
  function report(status, id) {
    return reportEvent(status, id, 'generate_lead', GA4_ID, GA4_SESSION_KEY, ga4Seen,
      { form_name: 'consulta' });
  }

  function reportAds(status, id) {
    return reportEvent(status, id, 'conversion', ADS_SEND_TO, ADS_SESSION_KEY, adsSeen, {});
  }

  // This is a first-party Clavia Worker confirmation, not a Google conversion.
  // Never send the Worker response (including any enhanced conversion data) to
  // Google. The token exists only in this request, not in any new redirect URL.
  function confirm(status, id, token) {
    if (!validAcceptedLead(status, id) || typeof token !== 'string' ||
        !token.trim() || typeof window.fetch !== 'function') {
      return Promise.resolve(false);
    }
    return new Promise(resolve => {
      let done = false;
      const timer = setTimeout(() => finish(false), WAIT_MS + 50);
      function finish(ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(ok);
      }
      try {
        Promise.resolve(window.fetch(CONFIRM_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lead_id: String(id), conversion_token: token }),
          referrerPolicy: 'no-referrer',
          keepalive: true
        })).then(response => finish(response.ok === true), () => finish(false));
      } catch (_) { finish(false); }
    });
  }

  window.ClaviaLeadMeasurement = { report, reportAds, confirm };
})();