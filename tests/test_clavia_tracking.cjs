// Offline regression tests for attribution; no requests or real lead data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../assets/clavia-tracking.js'), 'utf8');
function store(initial={}) {
  const values = new Map(Object.entries(initial));
  return { getItem:k=>values.has(k)?values.get(k):null, setItem:(k,v)=>values.set(k,String(v)), removeItem:k=>values.delete(k), values };
}
function visit(url, ref, local, session=store()) {
  const listeners={};
  const window={location:new URL(url)};
  const document={referrer:ref, readyState:'complete', querySelectorAll:()=>[], addEventListener:(name,fn)=>{listeners[name]=fn}};
  vm.runInNewContext(src,{window,document,localStorage:local,sessionStorage:session,URL,URLSearchParams,Date,Math});
  window.ClaviaTracking.init({gtag:false});
  return {api:window.ClaviaTracking,listeners,local,session};
}
test('Direct visit stays direct after internal click and keeps originally empty query',()=>{
  const local=store({clavia_consent:'accepted'}),session=store();
  const first=visit('https://clavia.es/','',local,session).api.attribution();
  const second=visit('https://clavia.es/consulta/?foo=1','https://clavia.es/',local,session).api.attribution();
  assert.equal(first.source_inferred,'direct_or_unknown');
  assert.equal(second.source_inferred,'direct_or_unknown');
  assert.equal(second.landing_page,'/');
  assert.equal(second.landing_query,undefined);
  assert.equal(first.clavia_session_id,second.clavia_session_id);
});
test('Google organic is preserved via internal and cross-subdomain pages',()=>{
  const local=store({clavia_consent:'accepted'}),session=store();
  visit('https://clavia.es/blog/','https://www.google.es/',local,session);
  const a=visit('https://clavia.es/consulta/','https://portal.clavia.es/foo',local,session).api.attribution();
  assert.equal(a.source_inferred,'google_organic_or_unknown');
  assert.equal(a.first_referrer,'https://www.google.es/');
  assert.equal(a.landing_page,'/blog/');
});
test('ChatGPT UTM and landing remain attributable',()=>{
  const local=store({clavia_consent:'accepted'}),session=store();
  visit('https://clavia.es/especialidades/nomadas-digitales?utm_source=chatgpt.com','https://chatgpt.com/',local,session);
  const a=visit('https://clavia.es/consulta/','https://clavia.es/especialidades/nomadas-digitales',local,session).api.attribution();
  assert.equal(a.utm_source,'chatgpt.com');
  assert.equal(a.source_inferred,'chatgpt.com/unknown');
  assert.equal(a.landing_page,'/especialidades/nomadas-digitales');
});
test('New paid click creates new attribution instead of mixing sources',()=>{
  const local=store({clavia_consent:'accepted'}),session=store();
  const a=visit('https://clavia.es/?utm_source=chatgpt.com','https://chatgpt.com/',local,session).api.attribution();
  const b=visit('https://clavia.es/autonomos?gclid=synthetic-paid','https://www.google.es/',local,session).api.attribution();
  assert.equal(b.source_inferred,'google_ads');
  assert.equal(b.utm_source,undefined);
  assert.equal(b.landing_page,'/autonomos');
  assert.notEqual(a.clavia_session_id,b.clavia_session_id);
});
test('Legacy own-domain referrer is unknown, never reclassified as external',()=>{
  const local=store({clavia_consent:'accepted',clavia_attribution:JSON.stringify({captured_at:new Date().toISOString(),landing_page:'/',first_referrer:'https://clavia.es/old'})});
  assert.equal(visit('https://clavia.es/consulta/','https://clavia.es/',local).api.attribution().source_inferred,'direct_or_unknown');
});
test('Denied or undecided consent: no identifiers or attribution storage; plan selection still works',()=>{
  for (const choice of ['rejected','']) {
    const local=store(choice?{clavia_consent:choice}:{}),session=store();
    const a=visit('https://clavia.es/?gclid=synthetic','https://www.google.es/',local,session).api;
    assert.equal(local.getItem('clavia_attribution'),null);
    assert.equal(session.getItem('clavia_attribution'),null);
    assert.equal(local.getItem('clavia_session_id'),null);
    assert.equal(a.attribution().gclid,undefined);
    assert.equal(a.attribution().ad_user_data_consent,'denied');
    const link=new URL(a.withTracking('/contratar',{plan:'completo'}));
    assert.equal(link.searchParams.get('plan'),'completo');
    assert.equal(link.searchParams.get('gclid'),null);
  }
});
test('Accepting the cookie banner on the landing page captures only then',()=>{
  const local=store(),session=store();
  const v=visit('https://clavia.es/?utm_source=chatgpt.com','https://chatgpt.com/',local,session);
  assert.equal(local.getItem('clavia_attribution'),null);
  local.setItem('clavia_consent','accepted');
  v.listeners.click({target:{closest:()=>({})}});
  assert.equal(v.api.attribution().utm_source,'chatgpt.com');
});