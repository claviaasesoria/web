/* Clavia | Estimaciones fiscales locales (sin persistir ni transmitir importes).
 * Fuentes: AEAT modelo 130 (casillas 01–07, 12–16), 303 (110/78/87),
 * RDL 43/2026 arts. 2–4 y DA 67 LIRPF. Revisión: 2026-12-24.
 * Solo territorio común y actividad ordinaria, sin regímenes especiales.
 */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else if(root&&root.document)api.mount(root.document);
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const MAX=100000000000; // 1.000 millones de euros expresados en céntimos
  const euros=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'});
  function money(raw,label,{signed=false,optional=false}={}){
    const text=String(raw??'').trim();
    if(!text){if(optional)return 0;throw new Error('Introduce '+label+'.');}
    if(!/^-?\d+(?:[.,]\d{1,2})?$/.test(text))throw new Error(label+': escribe un importe sin separador de miles, con hasta dos decimales (ej. 1250,50).');
    const neg=text.startsWith('-');
    if(neg&&!signed)throw new Error(label+': debe ser positivo o cero.');
    const [whole,dec='']=text.replace('-','').replace(',','.').split('.');
    const c=Number(whole)*100+Number(dec.padEnd(2,'0'));
    if(!Number.isSafeInteger(c)||c>MAX)throw new Error(label+': importe fuera del intervalo admitido.');
    return neg?-c:c;
  }
  function cents(n,label,{signed=false}={}){
    if(!Number.isSafeInteger(n)||Math.abs(n)>MAX||(!signed&&n<0))throw new Error('Importe inválido: '+label+'.');
    return n;
  }
  const pct=(c,n)=>Math.round(c*n/100);
  function iva({b21=0,b10=0,b4=0,other=0,deductible=0,carry=0}){
    [b21,b10,b4,other,deductible,carry].forEach((n,i)=>cents(n,['base 21%','base 10%','base 4%','otras cuotas','IVA deducible','saldo previo'][i]));
    const accrued=pct(b21,21)+pct(b10,10)+pct(b4,4)+other;
    const before=accrued-deductible;
    const used=Math.min(carry,Math.max(0,before));
    const result=before-used;
    return {accrued, deductible, before, used, result, earlierLeft:carry-used, currentCredit:Math.max(0,-result), totalCredit:carry-used+Math.max(0,-result), payable:Math.max(0,result)};
  }
  function difficulty(year,quarter,net,mode){
    if(![2026,2027].includes(year)||![1,2,3,4].includes(quarter))throw new Error('Ejercicio o trimestre no contemplado.');
    cents(net,'rendimiento previo',{signed:true});
    if(!['none','simplified'].includes(mode))throw new Error('Selecciona el tratamiento de gastos de difícil justificación.');
    const rate=year===2026&&quarter===4?10:5,cap=year===2026&&quarter===4?300000:200000;
    return {rate,cap,deduction:mode==='simplified'?Math.min(cap,pct(Math.max(0,net),rate)):0};
  }
  function rateOptions(year,reference){
    if(year===2026)return [20];
    if(year!==2027)throw new Error('Ejercicio no contemplado.');
    if(reference==='under'||reference==='none')return [19];
    if(reference==='over')return [20];
    if(reference==='unknown')return [19,20];
    throw new Error('Selecciona el volumen de referencia.');
  }
  function minoracion(previousNet){
    cents(previousNet,'rendimiento anterior',{signed:true});
    return previousNet<=900000?10000:previousNet<=1000000?7500:previousNet<=1100000?5000:previousNet<=1200000?2500:0;
  }
  function irpf({year,quarter,reference='unknown',obligation='unknown',income,expenses,mode='none',prior=0,withheld=0,previousNet=null,negatives=0}){
    if(!['unknown','yes','ret70','exempt2027','aeat2027'].includes(obligation))throw new Error('Selecciona la situación de obligación.');
    if(year===2026&&['exempt2027','aeat2027'].includes(obligation))throw new Error('Esa modalidad solo se contempla desde 2027.');
    [income,expenses,prior,withheld,negatives].forEach((n,i)=>cents(n,['ingresos','gastos','casilla 05','retenciones','negativos anteriores'][i]));
    if(quarter===1&&(prior!==0||negatives!==0))throw new Error('En el primer trimestre no hay importes de trimestres anteriores del mismo ejercicio.');
    const pre=income-expenses;
    const diff=difficulty(year,quarter,pre,mode);
    const net=pre-diff.deduction;
    const minor=previousNet===null?0:minoracion(previousNet);
    const variants=rateOptions(year,reference).map(rate=>{
      const gross=pct(Math.max(0,net),rate); // casilla 04
      const box07=gross-prior-withheld;
      const box12=Math.max(0,box07);
      const box14=box12-minor;
      const usedNegative=Math.min(Math.max(0,box14),negatives);
      const result=box14-usedNegative; // sin casilla 16 ni rectificativas
      return {rate,gross,box07,box12,minor,usedNegative,result,payable:Math.max(0,result)};
    });
    let status='estimate';
    if(obligation==='ret70'||obligation==='exempt2027')status='exempt';
    if(obligation==='aeat2027')status='automatic';
    return {status,net,pre,diff,variants,knownMinor:previousNet!==null};
  }
  function reda({reference,annual,start=false}){
    cents(reference,'cuota de referencia',{signed:true});cents(annual,'cuota anual estimada',{signed:true});
    const each=start?0:Math.round(Math.max(0,reference)/4),advances=each*3;
    return {each,advances,balance:annual-advances,payable:Math.max(0,annual-advances),credit:Math.max(0,advances-annual)};
  }
  function mount(doc){
    const $=id=>doc.getElementById(id);
    const cards=['iva','irpf','reda'];
    if(!$('calc-tools'))return;
    const fmt=n=>euros.format(n/100);
    const result=(id,lines)=>{$(id+'-result').replaceChildren();for(const line of lines){const p=doc.createElement('p');p.textContent=line;$(id+'-result').append(p);}};
    const val=(id,label,opts)=>money($(id).value,label,opts);
    const opt=(id,label)=>val(id,label,{optional:true});
    const set=(id,value)=>{$(id).value=value;};
    const year=()=>Number($('exercise').value);
    const quarter=()=>Number($('quarter').value);
    const clear=id=>result(id,['Introduce tus datos y pulsa «Calcular».']);
    const sync=()=>{
      const y=year(),q=quarter();
      const advanced=$('irpf-advanced');
      $('reference-wrap').hidden=y!==2027;
      for(const o of $('obligation').options){if(['exempt2027','aeat2027'].includes(o.value))o.disabled=y!==2027;}
      if(y===2026&&['exempt2027','aeat2027'].includes($('obligation').value))set('obligation','unknown');
      $('prior-wrap').hidden=q===1;
      if(q===1){set('prior','');set('negatives','');}
      const month=['marzo','junio','septiembre','diciembre'][q-1];
      $('period-phrase').textContent='Ejercicio '+y+' · '+q+'T. IRPF acumulado del 1 de enero al último día de '+month+'.';
      $('difficulty-note').textContent=y===2026&&q===4?'4T 2026: 10% y máximo 3.000 € (régimen general estatal).':'Regla general: 5% y máximo 2.000 €.';
      const dates={'2026-1':'20 de abril de 2026','2026-2':'20 de julio de 2026','2026-3':'20 de octubre de 2026','2026-4':'1 de febrero de 2027 (domiciliación hasta 27 de enero)','2027-1':'20 de abril de 2027 (domiciliación hasta 15 de abril)','2027-2':'20 de julio de 2027 (domiciliación hasta 15 de julio)','2027-3':'20 de octubre de 2027 (domiciliación hasta 15 de octubre)','2027-4':'enero de 2028, calendario oficial cuando esté publicado'};
      $('deadline').textContent='Plazo general de 303 y 130 ordinarios: '+dates[y+'-'+q]+'.';
      $('reda-note').textContent='Simulación REDA para el ejercicio 2027, independiente del trimestre seleccionado.';
      cards.forEach(clear);
    };
    $('exercise').addEventListener('change',sync);$('quarter').addEventListener('change',sync);
    for(const id of cards){
      $(id+'-fields').addEventListener('input',()=>clear(id));
      $(id+'-fields').addEventListener('change',()=>clear(id));
      $(id+'-clear').addEventListener('click',()=>{for(const inp of $(id+'-fields').querySelectorAll('input')){if(inp.type==='checkbox')inp.checked=false;else inp.value='';}for(const sel of $(id+'-fields').querySelectorAll('select'))sel.selectedIndex=0;clear(id);});
    }
    $('iva-calc').addEventListener('click',()=>{
      try{
        const r=iva({b21:opt('b21','base al 21%'),b10:opt('b10','base al 10%'),b4:opt('b4','base al 4%'),other:opt('other','otras cuotas devengadas'),deductible:opt('deductible','IVA soportado deducible'),carry:opt('carry','IVA a compensar previo')});
        if(!['b21','b10','b4','other','deductible','carry'].some(id=>$(id).value.trim()))throw new Error('Introduce al menos un importe del trimestre, incluso si es cero.');
        const lines=[r.payable>0?'IVA estimado a ingresar: '+fmt(r.payable):r.result<0?'IVA negativo del trimestre: '+fmt(r.currentCredit):'IVA estimado a ingresar: 0,00 €',
          'IVA devengado: '+fmt(r.accrued)+' · IVA soportado deducible: '+fmt(r.deductible)+'.',
          'Resultado antes de compensar: '+fmt(r.before)+'.',
          'Saldo anterior aplicado: '+fmt(r.used)+' · Saldo anterior pendiente: '+fmt(r.earlierLeft)+'.'];
        if(r.totalCredit>0)lines.push('Saldo total potencial a compensar: '+fmt(r.totalCredit)+'. '+(quarter()===4?'En el último período, comprueba los requisitos de devolución o compensación.':'Normalmente queda para otros períodos; no es una devolución automática.'));
        lines.push('Estimación ordinaria, no autoliquidación válida.');result('iva',lines);
      }catch(e){result('iva',[e.message]);}
    });
    $('irpf-calc').addEventListener('click',()=>{
      try{
        const obligation=$('obligation').value;
        if(obligation==='ret70'||obligation==='exempt2027'){result('irpf',['Según la situación que has confirmado, no correspondería el pago fraccionado de estas actividades. No confundir con no pagar el IRPF anual. Comprueba los requisitos y el alta censal.']);return;}
        if(obligation==='aeat2027'){result('irpf',['Has indicado que optaste por el cálculo de la AEAT. El modelo 130 ordinario no es la referencia: consulta los anticipos comunicados por Hacienda.']);return;}
        const r=irpf({year:year(),quarter:quarter(),reference:$('reference').value,obligation,
          income:val('income','ingresos acumulados'),expenses:val('expenses','gastos acumulados'),
          mode:$('difficulty').value,prior:opt('prior','casilla 05'),withheld:opt('withheld','retenciones acumuladas'),
          previousNet:$('previous-net').value.trim()?val('previous-net','rendimiento neto del año anterior',{signed:true}):null,
          negatives:opt('negatives','resultados negativos anteriores pendientes')});
        const lines=r.variants.map(v=>'Tipo '+v.rate+'%: pago estimado '+fmt(v.payable)+(v.result<0?' (resultado negativo '+fmt(v.result)+')':'')+'.');
        lines.push('Rendimiento previo: '+fmt(r.pre)+' · Gastos de difícil justificación aplicados: '+fmt(r.diff.deduction)+' · Rendimiento fiscal estimado: '+fmt(r.net)+'.');
        for(const v of r.variants)lines.push('Al '+v.rate+'%: importe inicial '+fmt(v.gross)+'; minoración '+fmt(v.minor)+'; saldo negativo anterior aplicado '+fmt(v.usedNegative)+'.');
        if(r.variants.length===2)lines.push('Todavía no sabemos qué tasa de 2027 te corresponde: compara ambos escenarios y verifica tu cifra de negocios de 2025.');
        if(obligation==='unknown')lines.push('Obligación no verificada: los resultados solo aplican si debes presentar el 130 ordinario.');
        if(!r.knownMinor)lines.push('No se ha aplicado la minoración por rendimientos bajos del año anterior, porque no se indicó el dato.');
        lines.push('Si el importe es cero, presenta el modelo cuando exista obligación. El pago es un anticipo, no el IRPF anual definitivo.');
        result('irpf',lines);
      }catch(e){result('irpf',[e.message]);}
    });
    $('reda-calc').addEventListener('click',()=>{
      try{
        const start=$('reda-start').checked;
        const r=reda({reference:start?0:val('reda-reference','cuota de referencia 2026',{signed:true}),annual:val('reda-annual','cuota anual estimada 2027',{signed:true}),start});
        result('reda',['Anticipo estimado: '+fmt(r.each)+' en cada uno de los tres vencimientos (20 abril, 20 julio y 20 octubre de 2027).',
          'Total adelantado: '+fmt(r.advances)+'.',r.balance>=0?'Saldo anual estimado a ingresar: '+fmt(r.payable)+'.':'Saldo anual estimado a compensar o devolver: '+fmt(r.credit)+'.',
          'No es una exención de IVA ni un ahorro de impuesto. La cuota anual real y los requisitos de devolución pueden cambiar. Los anticipos no son aplazables. Confirma la elegibilidad y opción censal antes de utilizar el régimen.']);
      }catch(e){result('reda',[e.message]);}
    });
    $('load-example').addEventListener('click',()=>{
      set('exercise','2026');set('quarter','4');sync();
      Object.entries({b21:'5000',b10:'0',b4:'0',other:'0',deductible:'210',carry:'0',income:'20000',expenses:'8000',difficulty:'simplified',prior:'1000',withheld:'500',negatives:'0','previous-net':'14000',obligation:'yes','reda-reference':'4000','reda-annual':'4500'}).forEach(([id,value])=>set(id,value));
      $('reda-start').checked=false;
      for(const id of cards)$(id+'-calc').click();
    });
    sync();
  }
  return {money,iva,difficulty,rateOptions,minoracion,irpf,reda,mount};
});