// Offline regression and integration checks. All data and endpoints are stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const src = read('assets/clavia-ga4-lead.js');
const tracker = read('assets/clavia-tracking.js');
const formScript = [...read('consulta/index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const ENDPOINT ='));
const thanksScripts = [...read('consulta/gracias.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const legacyScript = [...read('gracias.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('window.dataLayer='));
const ids = { lead: 'test-opaque-lead', token: 'test-private-token' };
const fakeContact = 'synthetic@example.test';
function store(initial={}) {
  const values = new Map(Object.entries(initial));
  return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),values};
}
function browserLocation(url) {
  const location = new URL(url);
  const href = Object.getOwnPropertyDescriptor(URL.prototype,'href');
  Object.defineProperty(location,'href',{
    get:()=>href.get.call(location),
    set:value=>href.set.call(location,new URL(value,href.get.call(location)).href)
  });
  return location;
}
function load({consent='accepted',session=store(),mode='callback',status=201,body={},url='https://clavia.es/consulta/?gclid=synthetic',failConfirm=false,malformed=false}={}) {
  const calls=[], requests=[];
  const location=browserLocation(url);
  const localStorage=store({clavia_consent:consent});
  const form={reportValidity:()=>true,addEventListener:(event,handler)=>form.submit=handler};
  const button={disabled:false}, result={};
  const document={referrer:'https://example.test/secret?private=value',getElementById:id=>({'consulta-form':form,submit:button,result}[id]||{})};
  const fetch=async (target,options)=>{
    requests.push({target,options});
    if(target.endsWith('/confirm')){
      if(failConfirm) throw new Error('test network failure');
      // Confirmation body can contain hashed user data; it must not even be read.
      return {ok:true,json(){throw Error('confirmation response must not be read')}};
    }
    return {status,json:async()=>malformed?Promise.reject(new Error('invalid JSON')):({lead_id:ids.lead,conversion_token:ids.token,...body})};
  };
  const window={location,localStorage,sessionStorage:session,fetch};
  if(mode!=='missing')window.gtag=(...args)=>{
    if(mode==='throw')throw Error('offline');
    calls.push(args);
    if(mode==='callback')args[2].event_callback();
  };
  const context={window,document,URL,URLSearchParams,Set,Promise,Number,JSON,setTimeout,clearTimeout,fetch,FormData:function(){return{get:()=>fakeContact}}};
  vm.createContext(context);
  vm.runInContext(src,context);
  return {window,context,api:window.ClaviaLeadMeasurement,calls,requests,session,form,button,result};
}
test('Ads and GA4 record an accepted consultation separately, without user data',async()=>{
  const v=load(); assert.equal(await v.api.report(201,ids.lead),true); assert.equal(await v.api.reportAds(201,ids.lead),true);
  assert.deepEqual(v.calls.map(c=>[c[1],c[2].send_to]),[['generate_lead','G-JMYYM5NKN8'],['conversion','AW-17976955492/2yR3CIi4m-gcEOSkivxC']]);
  for(const [, ,p] of v.calls){assert.equal(p.page_location,'https://clavia.es/consulta/'); assert.equal(p.page_referrer,'https://example.test'); assert.equal(JSON.stringify(p.user_data),'{}'); assert.equal(p.transaction_id,undefined);}
  assert(!JSON.stringify(v.calls).includes(ids.lead)); assert(!JSON.stringify(v.calls).includes(ids.token)); assert(!JSON.stringify(v.calls).includes('synthetic'));
});
test('Ads replay and concurrent dispatch deduplicate across same-tab navigation; GA4 unaffected',async()=>{
  const shared=store(); const v=load({session:shared}); const results=await Promise.all([v.api.reportAds(201,ids.lead),v.api.reportAds(200,ids.lead)]);
  assert.deepEqual(results,[true,false]); assert.equal(await load({session:shared}).api.reportAds(200,ids.lead),false);
  assert.equal(await v.api.report(200,ids.lead),true); assert.equal(await v.api.reportAds(200,'test-other'),true);
  assert.equal(v.calls.filter(c=>c[1]==='conversion').length,2);
});
test('Ads never records rejected, undecided, failed or unidentified consultations',async()=>{
  for(const consent of ['rejected','']){const v=load({consent}); assert.equal(await v.api.reportAds(201,ids.lead),false); assert.equal(v.calls.length,0); assert.equal(v.session.values.size,0);}
  const v=load(); for(const [status,id] of [[400,ids.lead],[500,ids.lead],[201,''],[201,undefined],[201,null],[201,NaN]])assert.equal(await v.api.reportAds(status,id),false);
  assert.equal(v.calls.length,0);
});
test('First-party confirmation needs a success and valid pair, never forwards response to Google',async()=>{
  const v=load({consent:'rejected'});
  assert.equal(await v.api.confirm(400,ids.lead,ids.token),false);
  assert.equal(await v.api.confirm(201,ids.lead,''),false);
  assert.equal(await v.api.confirm(201,ids.lead,ids.token),true);
  assert.equal(v.requests.length,1);
  const r=v.requests[0]; assert(r.target.endsWith('/api/leads/confirm')); assert.equal(r.options.keepalive,true); assert.equal(r.options.referrerPolicy,'no-referrer'); assert.deepEqual(JSON.parse(r.options.body),{lead_id:ids.lead,conversion_token:ids.token});
  assert.equal(v.calls.length,0);
});
test('Actual consultation submit handler reports success once, confirms and redirects without identifiers',async()=>{
  const v=load(); vm.runInContext(formScript,v.context); await v.form.submit({preventDefault(){}});
  assert.equal(v.window.location.pathname,'/consulta/gracias.html'); assert.equal(v.window.location.search,'');
  assert.equal(v.requests.length,2); assert(v.requests[0].target.endsWith('/api/leads')); assert(v.requests[1].target.endsWith('/api/leads/confirm'));
  assert.equal(JSON.parse(v.requests[0].options.body).attribution.ad_user_data_consent,'denied');
  assert.equal(v.calls.filter(c=>c[1]==='conversion').length,1); assert.equal(v.calls.filter(c=>c[1]==='generate_lead').length,1); assert(!JSON.stringify(v.calls).includes(fakeContact));
});
test('Actual consultation keeps first-party confirmation on denied consent and emits no hits',async()=>{
  const v=load({consent:'rejected'}); vm.runInContext(formScript,v.context); await v.form.submit({preventDefault(){}});
  assert.equal(v.window.location.pathname,'/consulta/gracias.html'); assert.equal(v.calls.length,0); assert.equal(v.requests.length,2);
});
test('Actual consultation does not emit or redirect on failed/malformed Worker response',async()=>{
  for (const opts of [{status:400,body:{error:'test error'}},{malformed:true}]){
    const v=load(opts); vm.runInContext(formScript,v.context); await v.form.submit({preventDefault(){}});
    assert.equal(v.window.location.pathname,'/consulta/'); assert.equal(v.calls.length,0); assert.equal(v.requests.length,1); assert.equal(v.button.disabled,false); assert.equal(v.result.className,'result error');
  }
});
test('Worker confirmation failure and ad blocker must not break successful form UX',async()=>{
  for(const opts of [{failConfirm:true},{mode:'missing'},{mode:'throw'}]){
    const v=load(opts); vm.runInContext(formScript,v.context); await v.form.submit({preventDefault(){}});
    assert.equal(v.window.location.pathname,'/consulta/gracias.html'); assert.equal(v.window.location.search,'');
  }
});
test('Missing conversion callback does not block actual submit for more than the bounded wait',async()=>{
  const v=load({mode:'no-callback'}); vm.runInContext(formScript,v.context); const t=Date.now(); await v.form.submit({preventDefault(){}});
  assert(Date.now()-t<1500); assert.equal(v.window.location.pathname,'/consulta/gracias.html'); assert.equal(v.calls.length,2);
});
test('Legacy consultation thanks scrubs confidential query before tracker and never emits a conversion',async()=>{
  const v=load({url:'https://clavia.es/consulta/gracias.html?lead_id='+ids.lead+'&conversion_token='+ids.token+'#old'});
  v.window.history={replaceState:(state,title,p)=>{v.window.location.href=p}};
  let init;
  v.window.ClaviaTracking={init:options=>{init=options; assert.equal(v.window.location.search,''); assert.equal(v.window.location.hash,'')}};
  vm.runInContext(thanksScripts[0],v.context); vm.runInContext(thanksScripts[1],v.context);
  assert.equal(init.allowEnhancedConversions,false); assert.equal(v.requests.length,1); assert.equal(v.calls.length,0);
  // Failure to remove the query prevents analytics initialization.
  const failed=load({url:'https://clavia.es/consulta/gracias.html?lead_id='+ids.lead+'&conversion_token='+ids.token});
  failed.window.history={replaceState(){throw Error('test')}}; failed.window.ClaviaTracking={init(){throw Error('must not initialize')}};
  vm.runInContext(thanksScripts[0],failed.context); vm.runInContext(thanksScripts[1],failed.context);
  assert.equal(failed.calls.length,0);
});
test('Normal and repeated thanks entry never emits or confirms without a token',()=>{
  const v=load({url:'https://clavia.es/consulta/gracias.html'});
  v.window.history={replaceState(){throw Error('no rewrite expected')}};
  let count=0; v.window.ClaviaTracking={init:()=>{count++}};
  for(let i=0;i<2;i++){vm.runInContext(thanksScripts[0],v.context); vm.runInContext(thanksScripts[1],v.context);}
  assert.equal(count,2); assert.equal(v.calls.length,0); assert.equal(v.requests.length,0);
});
test('Archived root thanks page emits no conversion or GA4 lead and always scrubs URL',()=>{
  const location=browserLocation('https://clavia.es/gracias.html?conversion_token=test-private-token');
  const window={location,history:{replaceState:(state,title,p)=>{location.href=p}}};
  const document={createElement:()=>({}),head:{appendChild:()=>{assert.equal(location.search,'')}}};
  const c={window,document,localStorage:store({clavia_consent:'accepted'}),get dataLayer(){return window.dataLayer},Date};
  vm.runInNewContext(legacyScript,c);
  assert(!window.dataLayer.some(a=>a[0]==='event')); assert.equal(location.search,'');
});
test('Consultation Google configuration explicitly disables enhanced conversions',()=>{
  const location=new URL('https://clavia.es/consulta/');
  const window={location};
  const document={referrer:'',readyState:'complete',querySelector:()=>null,createElement:()=>({}),head:{appendChild(){}},querySelectorAll:()=>[],addEventListener(){}};
  const c={window,document,localStorage:store({clavia_consent:'accepted'}),sessionStorage:store(),URL,URLSearchParams,Date,Math,get gtag(){return window.gtag}};
  vm.runInNewContext(tracker,c); window.ClaviaTracking.init({allowEnhancedConversions:false});
  const cfg=window.dataLayer.find(a=>a[0]==='config'&&a[1]==='AW-17976955492');
  assert.equal(cfg[2].allow_enhanced_conversions,false);
  const defaults=window.dataLayer.find(a=>a[0]==='consent'&&a[1]==='default')[2];
  assert.equal(defaults.ad_user_data,'denied'); assert.equal(defaults.analytics_storage,'granted'); assert.equal(defaults.ad_storage,'granted');
  const empty=window.dataLayer.find(a=>a[0]==='set'&&a[1]==='user_data');
  assert.equal(JSON.stringify(empty[2]),'{}');
  assert(window.dataLayer.indexOf(empty)<window.dataLayer.indexOf(cfg));
  assert.equal(window.ClaviaTracking.attribution().ad_user_data_consent,'denied');
  window.ClaviaTracking.track('test_event',{}); assert.equal(JSON.stringify(window.dataLayer.at(-1)[2].user_data),'{}');
  window.ClaviaTracking.init(); assert.equal(window.ClaviaTracking.attribution().ad_user_data_consent,'denied');
});

test('Google storage consent is separate from UPD on each consultation and thanks banner',()=>{
  for(const name of ['consulta/index.html','consulta/gracias.html','gracias.html']){
    const bannerScript=[...read(name).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('function acceptCookies()'));
    const calls=[];
    const c={localStorage:store(),document:{getElementById:()=>({classList:{add(){}}})},gtag:(...args)=>calls.push(args)};
    vm.createContext(c); vm.runInContext(bannerScript,c); c.acceptCookies(); c.rejectCookies();
    assert.equal(calls.length,2); assert(calls.every(a=>a[2].ad_user_data==='denied'));
    for(const key of ['ad_storage','analytics_storage']){
      assert.equal(calls[0][2][key],'granted'); assert.equal(calls[1][2][key],'denied');
    }
  }
});
test('Google configuration honors denied and undecided storage while always excluding contact data',()=>{
  for(const choice of ['rejected','']){
    const location=new URL('https://clavia.es/consulta/');
    const window={location};
    const document={referrer:'',readyState:'complete',querySelector:()=>null,createElement:()=>({}),head:{appendChild(){}},querySelectorAll:()=>[],addEventListener(){}};
    const c={window,document,localStorage:store({clavia_consent:choice}),sessionStorage:store(),URL,URLSearchParams,Date,Math,get gtag(){return window.gtag}};
    vm.runInNewContext(tracker,c); window.ClaviaTracking.init({allowEnhancedConversions:false});
    const consent=window.dataLayer.find(a=>a[0]==='consent'&&a[1]==='default')[2];
    for(const k of ['ad_user_data','analytics_storage','ad_storage'])assert.equal(consent[k],'denied');
    assert.equal(window.ClaviaTracking.attribution().ad_user_data_consent,'denied');
  }
});
test('First-party campaign attribution stays intact but contact-data consent is denied on submit',async()=>{
  const v=load(); v.window.ClaviaTracking={attribution:()=>({source_inferred:'google_ads',gclid:'fake-campaign-click',ad_user_data_consent:'granted'})};
  vm.runInContext(formScript,v.context); await v.form.submit({preventDefault(){}});
  const data=JSON.parse(v.requests[0].options.body).attribution;
  assert.equal(data.source_inferred,'google_ads'); assert.equal(data.gclid,'fake-campaign-click'); assert.equal(data.ad_user_data_consent,'denied');
});
