const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../assets/clavia-ga4-lead.js'), 'utf8');
function store(initial={}) {
  const values = new Map(Object.entries(initial));
  return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)), values};
}
function load({consent='accepted',session=store(),mode='callback'}={}) {
  const calls=[];
  const window={localStorage:store({clavia_consent:consent}),sessionStorage:session,location:new URL('https://clavia.es/consulta/?example=secret')};
  if(mode!=='missing')window.gtag=(...args)=>{
    if(mode==='throw')throw Error('offline');
    calls.push(args);
    if(mode==='callback')args[2].event_callback();
  };
  vm.runInNewContext(src,{window,document:{referrer:'https://chatgpt.com/a/secret?x=secret'},URL,Set,Promise,Number,JSON,setTimeout,clearTimeout});
  return {api:window.ClaviaLeadMeasurement,calls,session,window};
}
test('emits generate_lead only to GA4 on accepted success and strips identifiers/query',async()=>{
  const v=load(); assert.equal(await v.api.report(201,'test-id'),true);
  assert.equal(v.calls.length,1);const [kind,event,params]=v.calls[0];
  assert.equal(kind,'event');assert.equal(event,'generate_lead');assert.equal(params.send_to,'G-JMYYM5NKN8');
  assert.equal(params.page_location,'https://clavia.es/consulta/');
  assert.equal(params.page_referrer,'https://chatgpt.com');
  assert(!JSON.stringify(params).includes('test-id'));
  assert(!JSON.stringify(params).includes('secret'));
  assert.equal(params.value,undefined);
});
test('deduplicates replayed accepted lead even after a new form visit in same session',async()=>{
  const session=store();const v=load({session});
  assert.equal(await v.api.report(201,'one'),true);
  assert.equal(await v.api.report(200,'one'),false);
  assert.equal(await load({session}).api.report(200,'one'),false);
  assert.equal(await v.api.report(201,'two'),true);
  assert.equal(v.calls.length,2);
});
test('no events without consent, no local dedup storage',async()=>{
  for(const consent of ['rejected','']){const v=load({consent});
    assert.equal(await v.api.report(201,'one'),false);
    assert.equal(v.calls.length,0);assert.equal(v.session.values.size,0);
  }
});
test('failed response or absent lead ID never emits',async()=>{
  const v=load();
  for(const [status,id] of [[400,'x'],[500,'x'],[201,''],[201,undefined],[201,null],[201,NaN]])assert.equal(await v.api.report(status,id),false);
  assert.equal(v.calls.length,0);
});
test('missing or throwing tag never blocks a consultation redirect',async()=>{
  for(const mode of ['missing','throw'])assert.equal(await load({mode}).api.report(201,'one'),false);
});
test('tag callback timeout has a bounded fallback',async()=>{
  const v=load({mode:'no-callback'}); const t=Date.now();
  assert.equal(await v.api.report(201,'one'),false);
  assert(Date.now()-t<1500);
  assert.equal(v.calls.length,1);
});
