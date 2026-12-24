(function(){
  var STORAGE_KEY = 'clavia_attribution';
  var SESSION_KEY = 'clavia_session_id';
  var META_KEYS = [
    'clavia_session_id','landing_page','landing_query','first_referrer',
    'page_before_tally','captured_at','source_inferred'
  ];
  var TRACKING_KEYS = [
    'gclid','gbraid','wbraid',
    'utm_source','utm_medium','utm_campaign','utm_term','utm_content',
    'gad_campaignid','gad_adgroupid','gad_creative','gad_keyword','gad_matchtype','gad_device','gad_network'
  ];
  var GA_ID = 'G-JMYYM5NKN8';
  var ADS_ID = 'AW-17976955492';
  var ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  // Consultation and its confirmation pages opt out of all Google UPD. A
  // subsequent init() on the same page must not reverse the opt-out.
  var allowEnhancedConversions = true;

  function parseStored(){
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
    catch(e){ return {}; }
  }

  function sessionId(){
    var id = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    if(!id){
      var rand = Math.random().toString(36).slice(2, 10);
      id = 'clv_' + Date.now().toString(36) + '_' + rand;
      localStorage.setItem(SESSION_KEY, id);
    }
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  }

  function rotateSessionId(){
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    return sessionId();
  }

  function attributionExpired(data){
    var capturedAt = Date.parse((data || {}).captured_at || '');
    return !capturedAt || (Date.now() - capturedAt) > ATTRIBUTION_TTL_MS;
  }

  function hasNewPaidClick(current, stored){
    return ['gclid','gbraid','wbraid'].some(function(key){
      return current[key] && current[key] !== stored[key];
    });
  }

  function consentGranted(){
    return localStorage.getItem('clavia_consent') === 'accepted';
  }

  function externalReferrer(ref){
    if(!ref) return '';
    try {
      var u = new URL(ref);
      if(u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      var h = u.hostname.toLowerCase();
      if(h === 'clavia.es' || h.endsWith('.clavia.es') || h === window.location.hostname.toLowerCase()) return '';
      return ref;
    } catch(e){ return ''; }
  }

  function inferSource(data){
    if(data.gclid || data.gbraid || data.wbraid) return 'google_ads';
    if(data.utm_source || data.utm_medium) return [data.utm_source || 'unknown', data.utm_medium || 'unknown'].join('/');
    // Never use the current document.referrer as a fallback for an existing first touch.
    var ref = externalReferrer(data.first_referrer);
    if(ref && /(^|\.)google\.[a-z.]+$/i.test(new URL(ref).hostname)) return 'google_organic_or_unknown';
    if(ref) {
      try { return 'referral:' + new URL(ref).hostname; }
      catch(e){ return 'referral'; }
    }
    return 'direct_or_unknown';
  }

  function clean(obj){
    var out = {};
    Object.keys(obj || {}).forEach(function(key){
      if(obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== '') out[key] = String(obj[key]);
    });
    return out;
  }

  function saveAttribution(){
    if(!consentGranted()) return;
    var params = new URLSearchParams(window.location.search);
    var current = {};
    TRACKING_KEYS.forEach(function(key){
      var value = params.get(key);
      if(value) current[key] = value;
    });
    var stored = parseStored();
    // Never mix an old first-touch record into a newer paid click. The previous
    // implementation kept the first landing page and referrer indefinitely,
    // which made a later lead look like a hybrid of unrelated visits.
    if(attributionExpired(stored) || hasNewPaidClick(current, stored)){
      stored = {};
      rotateSessionId();
    }
    var merged = Object.assign({}, stored, current);
    merged.clavia_session_id = stored.clavia_session_id || sessionId();
    merged.landing_page = stored.landing_page || window.location.pathname;
    merged.landing_query = Object.prototype.hasOwnProperty.call(stored,'landing_query') ? stored.landing_query : window.location.search;
    // Deliberately preserve an empty first referrer. A same-site navigation isn't acquisition.
    merged.first_referrer = Object.prototype.hasOwnProperty.call(stored,'first_referrer') ? externalReferrer(stored.first_referrer) : externalReferrer(document.referrer);
    merged.captured_at = stored.captured_at || new Date().toISOString();
    merged.source_inferred = inferSource(merged);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  }

  function attribution(){
    if(!consentGranted()) return {source_inferred:'consent_denied_or_unknown',ad_user_data_consent:'denied',ad_personalization_consent:'denied'};
    // Consent may have been accepted after init, on this same page.
    if(attributionExpired(parseStored())) saveAttribution();
    var stored = parseStored();
    try {
      var sessionStored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}');
      stored = Object.assign({}, stored, sessionStored);
    } catch(e){}
    stored.first_referrer = externalReferrer(stored.first_referrer);
    stored.source_inferred = inferSource(stored);
    stored.ad_user_data_consent = allowEnhancedConversions ? 'granted' : 'denied';
    stored.ad_personalization_consent = 'granted';
    return clean(stored);
  }

  function withTracking(url, extra){
    var data = attribution();
    var filtered = {};
    if(consentGranted()){
      META_KEYS.concat(TRACKING_KEYS).forEach(function(key){
        if(data[key]) filtered[key] = data[key];
      });
      filtered.page_before_tally = window.location.pathname + window.location.search;
      filtered.source_inferred = inferSource(Object.assign({}, data, filtered));
    }
    var merged = Object.assign({}, filtered, clean(extra || {}));
    var target;
    try { target = new URL(url, window.location.origin); }
    catch(e){ return url; }
    Object.keys(merged).forEach(function(key){
      if(!target.searchParams.has(key)) target.searchParams.set(key, merged[key]);
    });
    return target.toString();
  }

  function decorateLinks(){
    if(!consentGranted()) return;
    var selector = [
      'a[href^="/empezar"]',
      'a[href^="/contratar"]',
      'a[href^="/tramites"]',
      'a[href^="/consulta"]'
    ].join(',');
    document.querySelectorAll(selector).forEach(function(link){
      link.href = withTracking(link.getAttribute('href'), {});
    });
  }

  function ensureGtag(){
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
    if(!window.__claviaConsentDefault){
      var granted = localStorage.getItem('clavia_consent') === 'accepted';
      gtag('consent','default', granted ? {
        analytics_storage:'granted',
        ad_storage:'granted',
        ad_user_data:allowEnhancedConversions ? 'granted' : 'denied',
        ad_personalization:'granted'
      } : {
        analytics_storage:'denied',
        ad_storage:'denied',
        ad_user_data:'denied',
        ad_personalization:'denied',
        wait_for_update:500
      });
      gtag('set', 'url_passthrough', true);
      window.__claviaConsentDefault = true;
    }
    if(!allowEnhancedConversions){
      // Deny advertiser use of contact data even when storage is consented;
      // clear any tag-wide UPD before the Google script/configuration runs.
      gtag('consent','update',{ad_user_data:'denied'});
      gtag('set','user_data',{});
    }
    if(!document.querySelector('script[src*="googletagmanager.com/gtag/js?id=' + GA_ID + '"]')){
      var script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
      document.head.appendChild(script);
    }
    if(!window.__claviaGtagStarted){
      gtag('js', new Date());
      window.__claviaGtagStarted = true;
    }
    window.__claviaConfiguredIds = window.__claviaConfiguredIds || {};
    [GA_ID, ADS_ID].forEach(function(id){
      if(!window.__claviaConfiguredIds[id]){
        if(id === ADS_ID){
          gtag('config', id, {'allow_enhanced_conversions': allowEnhancedConversions});
        } else {
          gtag('config', id);
        }
        window.__claviaConfiguredIds[id] = true;
      }
    });
  }

  function track(name, params){
    if(typeof window.gtag === 'function') gtag('event', name, allowEnhancedConversions ? (params || {}) : Object.assign({}, params || {}, {user_data:{}}));
  }

  function trackClicks(){
    document.addEventListener('click', function(e){
      var el = e.target.closest('[data-track], a, button');
      if(!el) return;
      var label = el.getAttribute('data-track') || el.id || el.textContent.trim().slice(0,80);
      if(label) track('click_cta', {event_category:'CTA', event_label:label});
    });
  }

  function applyFormAttribution(formId){
    var form = document.getElementById(formId);
    if(!form) return;
    var data = attribution();
    Object.keys(data).forEach(function(key){
      var input = form.querySelector('[name="' + key + '"]');
      if(!input){
        input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        form.appendChild(input);
      }
      input.value = data[key];
    });
    var redirect = form.querySelector('[name="redirect"]');
    if(redirect) redirect.value = withTracking('https://clavia.es/gracias', {lead_source:'web3forms'});
  }

  var consentListenerAdded = false;
  function init(options){
    options = options || {};
    if(options.allowEnhancedConversions === false) allowEnhancedConversions = false;
    saveAttribution();
    if(options.gtag !== false) ensureGtag();
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded',decorateLinks,{once:true});
    else decorateLinks();
    if(!consentListenerAdded){
      // Cookie-banner inline handlers update the preference before the click bubbles.
      document.addEventListener('click',function(e){
        if(e.target.closest && e.target.closest('#cookieBanner button, .cookie-banner button') && consentGranted()){
          saveAttribution();
          decorateLinks();
        }
      });
      consentListenerAdded = true;
    }
    if(options.trackClicks) trackClicks();
    if(options.formId) applyFormAttribution(options.formId);
  }

  window.ClaviaTracking = {
    init:init,
    withTracking:withTracking,
    open:function(url, target, extra){ window.open(withTracking(url, extra), target || '_self'); },
    track:track,
    applyFormAttribution:applyFormAttribution,
    attribution:attribution
  };
})();
