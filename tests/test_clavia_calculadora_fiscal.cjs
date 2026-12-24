const {test}=require('node:test');
const assert=require('node:assert/strict');
const c=require('../assets/clavia-calculadora-fiscal.js');
test('European decimal inputs use exact cents; ambiguous separators fail',()=>{
 assert.equal(c.money('1250,50','x'),125050);
 assert.equal(c.money('1250.5','x'),125050);
 assert.equal(c.money('-12,03','x',{signed:true}),-1203);
 for(const x of ['1.234,56','1,234','1e3','Infinity','-5','0.001','1000000001'])assert.throws(()=>c.money(x,'x'));
 assert.throws(()=>c.money('','x'));assert.equal(c.money('','x',{optional:true}),0);
});
test('303 standard example and separate reduced VAT rates',()=>{
 assert.equal(c.iva({b21:500000,deductible:21000}).payable,84000);
 assert.equal(c.iva({b21:100000,b10:100000,b4:100000,other:1000}).accrued,36000);
});
test('303 prior credit capped at positive current result',()=>{
 const r=c.iva({b21:100000,carry:30000});
 assert.equal(r.used,21000);assert.equal(r.earlierLeft,9000);assert.equal(r.payable,0);
});
test('303 negative quarter does not consume prior compensation',()=>{
 const r=c.iva({b21:100000,deductible:30000,carry:12000});
 assert.equal(r.result,-9000);assert.equal(r.used,0);assert.equal(r.totalCredit,21000);
});
test('303 rounding to cents by rate',()=>assert.equal(c.iva({b21:1,b10:5,b4:13}).accrued,2));
test('2026 Q4 10% cap 3000, Q1–Q3 and 2027 general 5% cap 2000',()=>{
 assert.equal(c.difficulty(2026,4,2800000,'simplified').deduction,280000);
 assert.equal(c.difficulty(2026,4,4000000,'simplified').deduction,300000);
 assert.equal(c.difficulty(2026,3,4000000,'simplified').deduction,200000);
 assert.equal(c.difficulty(2027,4,2800000,'simplified').deduction,140000);
 assert.equal(c.difficulty(2027,4,-10000,'simplified').deduction,0);
 assert.equal(c.difficulty(2026,4,2800000,'none').deduction,0);
});
test('2027 rate selection uses reference, unknown gives two conditional estimates',()=>{
 assert.deepEqual(c.rateOptions(2026,'under'),[20]);
 assert.deepEqual(c.rateOptions(2027,'under'),[19]);
 assert.deepEqual(c.rateOptions(2027,'none'),[19]);
 assert.deepEqual(c.rateOptions(2027,'over'),[20]);
 assert.deepEqual(c.rateOptions(2027,'unknown'),[19,20]);
});
test('130 complete 2026 example accumulated income, expenses, difficult expenses and previous quarters',()=>{
 const r=c.irpf({year:2026,quarter:4,income:2000000,expenses:800000,mode:'simplified',prior:100000,withheld:50000,previousNet:1400000});
 assert.equal(r.net,1080000);assert.equal(r.variants[0].gross,216000);assert.equal(r.variants[0].payable,66000);
});
test('130 2027 19% vs 20% without choosing a reference',()=>{
 const r=c.irpf({year:2027,quarter:1,income:500000,expenses:0});
 assert.deepEqual(r.variants.map(v=>v.payable),[95000,100000]);assert.equal(r.knownMinor,false);
});
test('130 c13 low-income deduction thresholds and negative prior-year activity income',()=>{
 assert.deepEqual([0,900000,900001,1000000,1000001,1100000,1100001,1200000,1200001,-1].map(c.minoracion),[10000,10000,7500,7500,5000,5000,2500,2500,0,10000]);
});
test('130 negative prior results only to available positive box 14',()=>{
 const r=c.irpf({year:2027,quarter:2,reference:'under',income:100000,expenses:0,previousNet:0,negatives:50000});
 assert.equal(r.variants[0].usedNegative,9000);assert.equal(r.variants[0].payable,0);
});
test('130 negative fiscal net and c13 negative result do not create cash refund',()=>{
 const r=c.irpf({year:2026,quarter:4,income:10000,expenses:20000,previousNet:0,negatives:50000});
 assert.equal(r.variants[0].gross,0);assert.equal(r.variants[0].usedNegative,0);assert.equal(r.variants[0].result,-10000);assert.equal(r.variants[0].payable,0);
});
test('130 first quarter rejects previous payments',()=>assert.throws(()=>c.irpf({year:2027,quarter:1,income:10000,expenses:0,prior:100})));
test('130 different statuses are not zero-tax statements',()=>{
 assert.equal(c.irpf({year:2027,quarter:1,income:1000,expenses:0,obligation:'exempt2027'}).status,'exempt');
 assert.equal(c.irpf({year:2027,quarter:1,income:1000,expenses:0,obligation:'aeat2027'}).status,'automatic');
 assert.throws(()=>c.irpf({year:2026,quarter:4,income:1000,expenses:0,obligation:'aeat2027'}));
});
test('REDA 3 quarters and annual balancing from actual reference',()=>{
 assert.deepEqual(c.reda({reference:400000,annual:450000}),{each:100000,advances:300000,balance:150000,payable:150000,credit:0});
 assert.equal(c.reda({reference:400000,annual:230000}).credit,70000);
});
test('REDA start activity or non-positive reference means no advance',()=>{
 assert.equal(c.reda({reference:-400000,annual:450000}).each,0);
 assert.equal(c.reda({reference:400000,annual:450000,start:true}).each,0);
});
test('invalid inputs never yield NaN or infinity',()=>{
 assert.throws(()=>c.iva({b21:NaN}));assert.throws(()=>c.irpf({year:2028,quarter:4,income:0,expenses:0}));assert.throws(()=>c.reda({reference:Infinity,annual:0}));
});