(() => {
'use strict';
const P=window.Plataforma, $=id=>document.getElementById(id), esc=x=>P.esc(String(x??'')), TZ='America/Manaus';
const brl=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const day=t=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const today=()=>day(Date.now()), fmt=t=>new Date(t).toLocaleString('pt-BR',{timeZone:TZ}), hr=n=>Math.floor(n/3600000)+'h '+String(Math.floor(n/60000)%60).padStart(2,'0')+'min';
const labels={entrada:'Entrada',intervalo_inicio:'Início do intervalo',intervalo_fim:'Fim do intervalo',saida:'Saída'};
const status={entrada:'Em atividade',intervalo_inicio:'Em intervalo',intervalo_fim:'Em atividade',saida:'Jornada encerrada'};
let ctx,db,emp,uid,manager,selected,month=today().slice(0,7),members=[],staff=[],points=[],cancelledPoints=[],photoIds=new Set(),scales=[],entries=[],teamToday=[],teamScales=[],reviews=[],nearScales=[],todayScale=null,last=null,busy=false,version=0;
function ok(r){if(r.error)throw r.error;return r.data}
function note(s){$('notice').textContent=s||''}
function fail(e){note('Não foi possível concluir: '+(e.message||e))}
const key=()=>({empresa_id:emp,usuario_id:selected});
const dateBr=d=>String(d).split('-').reverse().join('/');
function range(){let a=new Date(month+'-01T00:00:00-04:00'),b=new Date(a);b.setUTCMonth(b.getUTCMonth()+1);return [a.getTime(),b.getTime()]}
async function all(query){let data=[];for(let i=0;;i+=500){let r=ok(await query().range(i,i+499));data.push(...r);if(r.length<500)return data}}
function scoped(t){return db.from(t).select('*').eq('empresa_id',emp).eq('usuario_id',selected)}
function who(id){return members.find(m=>m.id===id)?.nome||'Colaborador'}

const reviewFor=d=>reviews.find(x=>x.dia===d);
const isOutside=(p,d)=>p.fora_escala===true||(p.fora_escala==null&&!nearScales.some(x=>x.dia===d&&x.tipo==='trabalho'));
function calc(){const [a,b]=range(),days=new Set(),pendingDays=new Set(),actualDays=new Set(),pending=new Map(),pointFlags=new Map();let open=null,journey=null,issues=0,ms=0,pendingMs=0,actualMs=0;
 function flag(p,j){let d=j?.d||p.jornada_dia||day(p.registrado_em),outside=j?.outside??isOutside(p,d);if(p.fora_escala===true)outside=true;let approved=!!reviewFor(d);pointFlags.set(p.id,{d,outside,approved});if(outside&&!approved&&d.startsWith(month)){if(!pending.has(d))pending.set(d,{d,ms:0,count:0});pending.get(d).count++;}return {d,outside,approved}}
 for(const p of points){let t=Date.parse(p.registrado_em),inMonth=t>=a&&t<b;
  if(p.tipo==='entrada'){if(open!==null){if(inMonth)issues++;continue}journey={d:p.jornada_dia||day(t),outside:isOutside(p,p.jornada_dia||day(t))};let f=flag(p,journey);if(inMonth){actualDays.add(f.d);if(f.outside&&!f.approved)pendingDays.add(f.d);else days.add(f.d);}open={t,...f};}
  else if(p.tipo==='intervalo_fim'){let f=flag(p,journey);if(open!==null){if(inMonth)issues++;}else open={t,...f};}
  else{let f=flag(p,journey);if(open!==null){let duration=t-open.t<=86400000?Math.max(0,Math.min(t,b)-Math.max(open.t,a)):0;if(!duration&&inMonth&&t-open.t>86400000)issues++;actualMs+=duration;let outside=open.outside||f.outside,approved=!!reviewFor(open.d);
     if(outside&&!approved){pendingMs+=duration;if(duration&&pending.has(open.d))pending.get(open.d).ms+=duration;}else ms+=duration;open=null;
   }else if(inMonth)issues++;if(p.tipo==='saida')journey=null;}
 }
 if(open!==null&&open.t<b&&open.t>=a)issues++;return {ms,days:days.size,issues,pendingDays:pendingDays.size,pendingMs,actualMs,actualDays:actualDays.size,pending:[...pending.values()],pointFlags};}
function metrics(c){const x=calc(),v=Number(c.valor),base=c.regime==='mensal'?v:c.regime==='diaria'?v*x.days:v*x.ms/3600000;
 const plus=entries.filter(e=>!e.cancelado&&e.natureza==='acrescimo').reduce((s,e)=>s+Number(e.valor),0),minus=entries.filter(e=>!e.cancelado&&e.natureza==='desconto').reduce((s,e)=>s+Number(e.valor),0);
 return {...x,base,plus,minus,total:base+plus-minus,pendingValue:c.regime==='hora'?v*x.pendingMs/3600000:c.regime==='diaria'?v*x.pendingDays:0};}
function metric(t,v,s=''){return '<div class="card"><small>'+esc(t)+'</small><div class="metric">'+esc(v)+'</div><small>'+esc(s)+'</small></div>'}
function table(head,rows){return '<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.join(''):'<tr><td colspan="'+head.length+'">Nenhum registro nesta competência.</td></tr>')+'</tbody></table></div>'}
function row(cells){return '<tr>'+cells.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>'}
function options(list,v){return list.map(([a,b])=>'<option value="'+esc(a)+'" '+(a===v?'selected':'')+'>'+esc(b)+'</option>').join('')}
async function refreshStaff(){if(manager){let m=ok(await db.from('core_membros').select('usuario_id,papel').eq('empresa_id',emp));let ids=m.map(x=>x.usuario_id);members=ids.length?ok(await db.from('core_perfis').select('id,nome').in('id',ids)):[];staff=await all(()=>db.from('rh_colaboradores').select('*').eq('empresa_id',emp).order('usuario_id'));if(!selected||!staff.some(c=>c.usuario_id===selected))selected=staff[0]?.usuario_id||'';teamToday=await all(()=>db.from('rh_pontos').select('usuario_id,tipo,registrado_em,id,fora_escala,jornada_dia').eq('empresa_id',emp).eq('cancelado',false).gte('registrado_em',new Date(today()+'T00:00:00-04:00').toISOString()).order('registrado_em',{ascending:false}).order('id',{ascending:false}));teamScales=await all(()=>db.from('rh_escalas').select('usuario_id,tipo,dia').eq('empresa_id',emp).eq('dia',today()).order('usuario_id'));}
 else{members=ok(await db.from('core_perfis').select('id,nome').eq('id',uid));staff=ok(await db.from('rh_colaboradores').select('*').eq('empresa_id',emp).eq('usuario_id',uid));selected=uid;}}
async function load(){let v=++version;if(!staff.find(c=>c.usuario_id===selected)){points=[];cancelledPoints=[];photoIds=new Set();scales=[];entries=[];reviews=[];nearScales=[];todayScale=null;last=null;render();return}const [a,b]=range();
 let r=await Promise.all([all(()=>scoped('rh_pontos').gte('registrado_em',new Date(a-86400000).toISOString()).lt('registrado_em',new Date(b+86400000).toISOString()).order('registrado_em').order('id')),all(()=>scoped('rh_escalas').gte('dia',month+'-01').lt('dia',day(b)).order('dia')),all(()=>scoped('rh_lancamentos').eq('competencia',month+'-01').order('criado_em')),scoped('rh_pontos').eq('cancelado',false).order('registrado_em',{ascending:false}).order('id',{ascending:false}).limit(1),scoped('rh_escalas').eq('dia',today()).maybeSingle(),all(()=>scoped('rh_revisao_jornada').gte('dia',day(a-86400000)).lt('dia',day(b+86400000)).order('dia')),all(()=>scoped('rh_escalas').gte('dia',day(a-86400000)).lt('dia',day(b+86400000)).order('dia'))]);
 let ids=r[0].map(p=>p.id),photoRows=[];for(let i=0;i<ids.length;i+=100){let pr=await db.from('rh_ponto_fotos').select('ponto_id').in('ponto_id',ids.slice(i,i+100));if(pr.error){note('Não foi possível consultar as evidências fotográficas.');break}photoRows.push(...pr.data)}if(v!==version)return;photoIds=new Set(photoRows.map(x=>x.ponto_id));[points,scales,entries]=r;cancelledPoints=points.filter(p=>p.cancelado);points=points.filter(p=>!p.cancelado);last=ok(r[3])[0]||null;todayScale=ok(r[4]);reviews=r[5];nearScales=r[6];render();}
function employeeForm(){let c=staff.find(x=>x.usuario_id===selected),m=members.filter(x=>!staff.some(y=>y.usuario_id===x.id));return '<section class="card"><h2>Equipe e remuneração</h2><p class="muted">Vincule contas já cadastradas na equipe desta empresa.</p><form id="profile" class="line"><label>Colaborador<select name="usuario_id" required><option value="">Selecione</option>'+options(members.map(x=>[x.id,x.nome||x.id]),c?.usuario_id)+'</select></label><label>Cargo<input name="cargo" value="'+esc(c?.cargo)+'"></label><label>Local base<input name="local_base" value="'+esc(c?.local_base)+'"></label><label>Regime<select name="regime">'+options([['mensal','Mensal'],['diaria','Por diária'],['hora','Por hora']],c?.regime||'mensal')+'</select></label><label>Valor base (R$)<input name="valor" type="number" min="0" max="9999999999" step=".01" required value="'+esc(c?.valor??'')+'"></label><label>Situação<select name="ativo">'+options([['true','Ativo'],['false','Inativo']],String(c?.ativo??true))+'</select></label><button class="primary">Salvar cadastro</button></form><small>'+staff.length+' vinculado(s) · '+m.length+' conta(s) ainda sem RH. Novas contas são adicionadas em Início → Equipe.</small></section>'}

const namesDay=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const types={trabalho:'Trabalho',folga:'Folga',ferias:'Férias'};
const time5=x=>x?x.slice(0,5):'';
const minTime=x=>{let [h,m]=x.split(':').map(Number);return h*60+m};
const delta=(a,b)=>(minTime(b)-minTime(a)+1440)%1440;
function monthDays(){const [y,m]=month.split('-').map(Number);return Array.from({length:new Date(Date.UTC(y,m,0)).getUTCDate()},(_,i)=>month+'-'+String(i+1).padStart(2,'0'))}
function weekday(d){return new Date(d+'T12:00:00Z').getUTCDay()}
function workDuration(s){if(s.tipo!=='trabalho'||!s.inicio||!s.fim)return 0;return delta(s.inicio,s.fim)-(s.tem_intervalo&&s.intervalo_inicio&&s.intervalo_fim?delta(s.intervalo_inicio,s.intervalo_fim):0)}
function calendar(c){
 const days=monthDays(),lookup=new Map(scales.map(x=>[x.dia,x])),tot=scales.reduce((a,x)=>a+workDuration(x),0);
 let h='<section class="card calendar-card"><div class="cal-top"><div><h2>Escala de trabalho</h2><p class="muted">'+(manager?'Selecione um dia para editar ou vários para aplicar a mesma escala.':'Consulte seus dias de trabalho, horários e folgas.')+'</p></div><div class="line"><button id="prevMonth" type="button" aria-label="Mês anterior">‹</button><b>'+esc(new Date(month+'-15T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:TZ}))+'</b><button id="nextMonth" type="button" aria-label="Próximo mês">›</button><button id="thisMonth" type="button">Hoje</button></div></div>';
 h+='<div class="cal-stats"><span><b>'+scales.filter(x=>x.tipo==='trabalho').length+'</b> trabalho</span><span><b>'+scales.filter(x=>x.tipo==='folga').length+'</b> folgas</span><span><b>'+scales.filter(x=>x.tipo==='ferias').length+'</b> férias</span><span><b>'+hr(tot*60000)+'</b> previstas</span></div>';
 if(manager)h+='<div class="line cal-tools"><button id="selectWeekdays" type="button">Seg–Sex</button><button id="selectSaturday" type="button">Sábados</button><button id="selectSunday" type="button">Domingos</button><button id="selectAll" type="button">Mês inteiro</button><button id="clearDays" type="button">Limpar seleção</button></div>';
 h+='<div class="calendar-grid">'+namesDay.map(n=>'<div class="cal-weekday">'+n+'</div>').join('')+Array.from({length:weekday(days[0])},()=>'<div class="cal-empty"></div>').join('');
 for(const d of days){const x=lookup.get(d),cl=x?.tipo||'vazio',content='<b>'+Number(d.slice(-2))+'</b>'+(d===today()?'<span class="cal-today">Hoje</span>':'')+'<span class="cal-type">'+esc(x?types[x.tipo]:'Sem escala')+'</span>'+(x?.tipo==='trabalho'?'<span>'+esc(time5(x.inicio)+'–'+time5(x.fim))+'</span><span class="cal-detail">'+(x.flexivel?'Flex':'Fixo')+(x.tem_intervalo===false?' · sem pausa':x.intervalo_inicio?' · pausa '+esc(time5(x.intervalo_inicio)):'')+'</span>':'')+(x?.local?'<span class="cal-detail">'+esc(x.local)+'</span>':'');
 h+=manager?'<button type="button" data-calday="'+d+'" aria-pressed="false" class="cal-day '+cl+'">'+content+'</button>':'<div class="cal-day '+cl+'">'+content+'</div>';}
 h+='</div><div class="cal-legend"><span>● Trabalho</span><span>● Folga</span><span>● Férias</span><span>○ Sem escala</span></div>';
 if(manager)h+='<form id="schedule" class="cal-editor"><h3 id="selectionTitle">Nenhum dia selecionado</h3><p class="muted" id="selectionDates">Clique em um dia ou use os atalhos acima.</p><div class="line"><label>Tipo<select name="tipo" id="stype">'+options([['trabalho','Trabalho'],['folga','Folga'],['ferias','Férias']],'trabalho')+'</select></label><label id="flexLabel">Jornada<select name="flexivel"><option value="false">Horário fixo</option><option value="true">Horário flexível</option></select></label></div><div class="line" id="times"><label>Entrada de referência<input type="time" name="inicio" value="08:00"></label><label>Saída de referência<input type="time" name="fim" value="17:00"></label></div><div id="intervalArea"><label class="check"><input type="checkbox" name="tem_intervalo" id="hasBreak" checked> Incluir intervalo na jornada e mostrar botões de intervalo no ponto</label><div class="line" id="breakTimes"><label>Início do intervalo<input type="time" name="intervalo_inicio" value="12:00"></label><label>Fim do intervalo<input type="time" name="intervalo_fim" value="13:00"></label></div></div><div class="line"><label>Local<input name="local" value="'+esc(c.local_base)+'"></label><label>Observação<input name="observacao"></label></div><p class="muted" id="planned"></p><div class="line"><button class="primary" id="saveSchedule" type="submit" disabled>Salvar escala</button><button id="deleteSchedule" class="danger" type="button" disabled>Remover escala selecionada</button></div><small>Horário flexível mantém a referência planejada, mas não altera a hora real registrada. Revise os intervalos conforme as regras de jornada aplicáveis.</small></form>';

 return h+'</section>';
}
function bindCalendar(){
 const move=n=>{if(busy)return;let [y,m]=month.split('-').map(Number);let d=new Date(Date.UTC(y,m-1+n,1));month=d.toISOString().slice(0,7);load().catch(fail)};
 if(!$('prevMonth'))return;
 $('prevMonth').onclick=()=>move(-1);$('nextMonth').onclick=()=>move(1);$('thisMonth').onclick=()=>{if(!busy){month=today().slice(0,7);load().catch(fail)}};
 let form=$('schedule');if(!form)return;
 let dates=new Set(),f=form.elements,lookup=new Map(scales.map(x=>[x.dia,x])),c=staff.find(x=>x.usuario_id===selected),days=monthDays(),scope={...key()},scopeMonth=month;
 function sync(){
  let work=f.tipo.value==='trabalho',br=work&&f.tem_intervalo.checked;
  $('times').hidden=!work;$('flexLabel').hidden=!work;$('intervalArea').hidden=!work;$('breakTimes').hidden=!br;
  let ds=[...dates].sort();$('selectionTitle').textContent=ds.length?ds.length+' dia(s) selecionado(s)':'Nenhum dia selecionado';
  $('selectionDates').textContent=ds.length?ds.map(dateBr).join(' · '):'Clique em um dia ou use os atalhos acima.';
  $('saveSchedule').disabled=!dates.size||busy;$('deleteSchedule').disabled=!ds.some(d=>lookup.has(d))||busy;
  document.querySelectorAll('[data-calday]').forEach(b=>{let on=dates.has(b.dataset.calday);b.classList.toggle('chosen',on);b.setAttribute('aria-pressed',String(on))});
  let val=work&&f.inicio.value&&f.fim.value?workDuration({tipo:'trabalho',inicio:f.inicio.value,fim:f.fim.value,tem_intervalo:br,intervalo_inicio:f.intervalo_inicio.value,intervalo_fim:f.intervalo_fim.value}):0;
  $('planned').textContent=work?'Jornada prevista por dia: '+hr(Math.max(0,val)*60000):'Sem jornada prevista.';
 }
 function fill(x){if(!x)return;f.tipo.value=x.tipo;f.flexivel.value=String(!!x.flexivel);f.inicio.value=time5(x.inicio)||'08:00';f.fim.value=time5(x.fim)||'17:00';f.tem_intervalo.checked=x.tem_intervalo!==false;f.intervalo_inicio.value=time5(x.intervalo_inicio)||'12:00';f.intervalo_fim.value=time5(x.intervalo_fim)||'13:00';f.local.value=x.local||'';f.observacao.value=x.observacao||'';}
 document.querySelectorAll('[data-calday]').forEach(b=>b.onclick=()=>{if(busy)return;let d=b.dataset.calday;if(dates.has(d))dates.delete(d);else{if(!dates.size&&lookup.has(d))fill(lookup.get(d));dates.add(d)}sync()});
 for(const [id,fn] of [['selectWeekdays',d=>weekday(d)>=1&&weekday(d)<=5],['selectSaturday',d=>weekday(d)===6],['selectSunday',d=>weekday(d)===0],['selectAll',()=>true],['clearDays',()=>false]])$(id).onclick=()=>{if(!busy){dates=new Set(days.filter(fn));sync()}};
 form.addEventListener('input',sync);form.addEventListener('change',sync);
 async function save(remove){if(busy||!dates.size||scope.usuario_id!==selected||scopeMonth!==month)return;let ds=[...dates].sort();
  if(remove){ds=ds.filter(d=>lookup.has(d));if(!ds.length||!confirm('Remover a escala de '+ds.length+' dia(s)? Os pontos já registrados não serão afetados.'))return;}
  else if(ds.length>1&&ds.some(d=>lookup.has(d))&&!confirm('Aplicar a mesma escala a '+ds.length+' dias, substituindo os horários existentes nos dias selecionados?'))return;
  busy=true;sync();
  try{if(remove){let removed=ok(await db.from('rh_escalas').delete().eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).in('dia',ds).select('dia'));if(removed.length!==ds.length)throw Error('Nem todas as escalas foram removidas. Atualize a página.');}
  else{let work=f.tipo.value==='trabalho',br=work&&f.tem_intervalo.checked,ini=f.inicio.value,fim=f.fim.value,bi=f.intervalo_inicio.value,bf=f.intervalo_fim.value;
   if(work&&(!ini||!fim||ini===fim))throw Error('Informe entrada e saída diferentes.');
   if(br&&(!bi||!bf||delta(ini,bi)<=0||delta(ini,bf)<=delta(ini,bi)||delta(ini,bf)>=delta(ini,fim)))throw Error('O intervalo deve começar e terminar dentro da jornada.');
   let data=ds.map(d=>({...scope,dia:d,tipo:f.tipo.value,inicio:work?ini:null,fim:work?fim:null,flexivel:work&&f.flexivel.value==='true',tem_intervalo:br,intervalo_inicio:br?bi:null,intervalo_fim:br?bf:null,local:f.local.value.trim(),observacao:f.observacao.value.trim()}));
   ok(await db.from('rh_escalas').upsert(data,{onConflict:'empresa_id,usuario_id,dia'}));}
   note(ds.length+' escala(s) '+(remove?'removida(s).':'salva(s).'));await load();
  }catch(e){fail(e)}finally{busy=false;if($('schedule')===form)sync();else if($('saveSchedule')){$('saveSchedule').disabled=true;$('deleteSchedule').disabled=true}}
 }
 form.onsubmit=e=>{e.preventDefault();save(false)};$('deleteSchedule').onclick=()=>save(true);
 sync();
}


const payNames={mensal:'Mensal',diaria:'Por diária',hora:'Por hora'};
const payUnits={mensal:'mês',diaria:'diária',hora:'hora'};
function payment(c,m){
 let active=entries.filter(e=>!e.cancelado),archived=entries.filter(e=>e.cancelado);
 let planned=c.regime==='mensal'?Number(c.valor):c.regime==='diaria'?Number(c.valor)*scales.filter(x=>x.tipo==='trabalho').length:Number(c.valor)*scales.reduce((a,x)=>a+workDuration(x),0)/60;
 let h='<section class="card pay-card" id="payment"><div class="pay-header"><div><small>FINANCEIRO · '+esc(month)+'</small><h2>Demonstrativo de pagamento</h2><p class="muted">'+esc(who(c.usuario_id))+' · '+esc(payNames[c.regime])+'</p></div><div class="pay-net"><small>Saldo estimado sem pendências</small><strong id="payTotal">'+brl(m.total)+'</strong></div></div>';
 h+='<div class="pay-metrics"><div><small>Base registrada</small><b>'+brl(m.base)+'</b><span>'+esc(c.regime==='hora'?hr(m.ms):c.regime==='diaria'?m.days+' dia(s)':'Valor mensal')+'</span></div><div><small>Acréscimos</small><b class="pay-positive">+'+brl(m.plus)+'</b></div><div><small>Descontos</small><b class="pay-negative">−'+brl(m.minus)+'</b></div><div><small>Previsão pela escala</small><b>'+brl(planned+m.plus-m.minus)+'</b><span>Estimativa do mês planejado</span></div></div>';
 if(m.pending.length||m.pendingMs)h+='<div class="warn"><b>Jornadas fora da escala em conferência</b><p>'+m.pending.length+' dia(s) pendente(s) · '+hr(m.pendingMs)+' registradas'+(c.regime==='mensal'?' · revisar eventuais adicionais':' · '+brl(m.pendingValue)+' fora da estimativa provisória')+'. Não representa perda do direito ao pagamento de trabalho efetivamente realizado.</p></div>';h+='<div class="pay-rate"><div><h3>Remuneração contratada</h3><p class="muted">'+brl(c.valor)+' / '+payUnits[c.regime]+'</p></div>';
 if(manager)h+='<form id="payRate"><div class="line"><label>Forma de pagamento<select name="regime" id="payRegime">'+options([['mensal','Mensal'],['diaria','Por diária'],['hora','Por hora']],c.regime)+'</select></label><label><span id="payRateLabel">Valor por '+payUnits[c.regime]+' (R$)</span><input name="valor" type="number" min="0" max="9999999999" step=".01" required value="'+esc(c.valor)+'"></label><button type="submit" class="primary">Salvar remuneração</button></div></form>';
 h+='</div><p class="muted pay-disclaimer">Estimativa interna, sem cálculo automático de tributos. A remuneração cadastrada vale para todas as competências enquanto não for alterada.</p>';
 if(manager)h+='<form id="adjust" class="pay-editor"><div class="pay-editor-head"><h3 id="adjustTitle">Novo lançamento</h3><button type="button" id="cancelEdit" hidden>Cancelar edição</button></div><input type="hidden" name="natureza" value="acrescimo"><div class="pay-choice"><button type="button" data-nature="acrescimo" class="chosen">+ Acréscimo</button><button type="button" data-nature="desconto">− Desconto</button></div><div class="line"><label>Descrição<input name="descricao" required maxlength="300" placeholder="Ex.: bonificação, vale, adiantamento"></label><label>Valor (R$)<input name="valor" type="number" min=".01" max="9999999999" step=".01" required placeholder="0,00"></label></div><div class="pay-editor-foot"><div><small>Saldo após lançamento</small><b id="adjustPreview">'+brl(m.total)+'</b></div><button class="primary" id="saveAdjust" type="submit">Adicionar lançamento</button></div></form>';
 h+='<div class="pay-list-head"><h3>Lançamentos</h3><small>'+active.length+' registro(s)</small></div><div class="pay-list">';
 if(!active.length)h+='<p class="muted pay-empty">Nenhum lançamento nesta competência.</p>';
 for(const e of active.slice().reverse()){h+='<article class="pay-item"><span class="pay-sign '+(e.natureza==='acrescimo'?'plus':'minus')+'">'+(e.natureza==='acrescimo'?'+':'−')+'</span><div class="pay-item-info"><b>'+esc(e.descricao)+'</b><small>'+esc(fmt(e.criado_em))+' · '+(e.natureza==='acrescimo'?'Acréscimo':'Desconto')+'</small></div><strong class="'+(e.natureza==='acrescimo'?'pay-positive':'pay-negative')+'">'+(e.natureza==='acrescimo'?'+':'−')+brl(e.valor)+'</strong>'+(manager?'<div class="pay-actions"><button type="button" data-edit-entry="'+esc(e.id)+'">Editar</button><button type="button" class="danger" data-cancel-entry="'+esc(e.id)+'">Excluir</button></div>':'')+'</article>';}
 h+='</div>';
 if(manager&&archived.length)h+='<details class="pay-archive"><summary>Histórico de cancelamentos ('+archived.length+')</summary>'+archived.slice().reverse().map(e=>'<div class="line"><span>'+esc(e.descricao)+' · '+brl(e.valor)+'</span><small>Cancelado em '+esc(fmt(e.cancelado_em))+'</small></div>').join('')+'</details>';
 return h+'</section>';
}
function bindPayment(){
 let rate=$('payRate'),form=$('adjust');if(!rate||!form)return;
 let scope={...key()},comp=month+'-01',c=staff.find(x=>x.usuario_id===selected),m=metrics(c),editing=null;
 let validScope=()=>scope.usuario_id===selected&&scope.empresa_id===emp&&comp===month+'-01';
 $('payRegime').onchange=()=>{$('payRateLabel').textContent='Valor por '+payUnits[$('payRegime').value]+' (R$)'};
 async function run(button,action,msg){if(busy||!validScope())return;busy=true;button.disabled=true;try{await action();note(msg);await refreshStaff();await load()}catch(e){fail(e)}finally{busy=false;button.disabled=false}}
 rate.onsubmit=e=>{e.preventDefault();let f=Object.fromEntries(new FormData(rate));if(!Number.isFinite(Number(f.valor))||Number(f.valor)<0)return;run(rate.querySelector('button'),async()=>{let x=ok(await db.from('rh_colaboradores').update({regime:f.regime,valor:Number(f.valor)}).eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).select('usuario_id'));if(x.length!==1)throw Error('Remuneração não atualizada.');},'Remuneração atualizada.')};
 function preview(){let f=form.elements,v=Number(f.valor.value)||0,sign=f.natureza.value==='acrescimo'?1:-1,old=editing?(editing.natureza==='acrescimo'?1:-1)*Number(editing.valor):0;$('adjustPreview').textContent=brl(m.total-old+sign*v);form.querySelectorAll('[data-nature]').forEach(b=>{let on=b.dataset.nature===f.natureza.value;b.classList.toggle('chosen',on);b.setAttribute('aria-pressed',String(on))})}
 form.querySelectorAll('[data-nature]').forEach(b=>b.onclick=()=>{form.elements.natureza.value=b.dataset.nature;preview()});form.oninput=preview;
 $('cancelEdit').onclick=()=>{editing=null;form.reset();form.elements.natureza.value='acrescimo';$('adjustTitle').textContent='Novo lançamento';$('saveAdjust').textContent='Adicionar lançamento';$('cancelEdit').hidden=true;preview()};
 document.querySelectorAll('[data-edit-entry]').forEach(b=>b.onclick=()=>{if(busy)return;editing=entries.find(e=>e.id===b.dataset.editEntry&&!e.cancelado);if(!editing)return;form.elements.natureza.value=editing.natureza;form.elements.descricao.value=editing.descricao;form.elements.valor.value=editing.valor;$('adjustTitle').textContent='Editar lançamento';$('saveAdjust').textContent='Salvar alterações';$('cancelEdit').hidden=false;preview();form.scrollIntoView({block:'center',behavior:'smooth'});form.elements.descricao.focus()});
 document.querySelectorAll('[data-cancel-entry]').forEach(b=>b.onclick=()=>{if(busy)return;let x=entries.find(e=>e.id===b.dataset.cancelEntry&&!e.cancelado);if(!x||!confirm('Excluir "'+x.descricao+'" ('+brl(x.valor)+') do demonstrativo? O valor sairá do cálculo e ficará somente no histórico de cancelamentos.'))return;run(b,async()=>{let rows=ok(await db.from('rh_lancamentos').update({cancelado:true}).eq('id',x.id).eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).eq('competencia',comp).eq('cancelado',false).select('id'));if(rows.length!==1)throw Error('Lançamento não encontrado ou já cancelado.');},'Lançamento excluído do demonstrativo.')});
 form.onsubmit=e=>{e.preventDefault();let f=Object.fromEntries(new FormData(form)),data={natureza:f.natureza,descricao:f.descricao.trim(),valor:Number(f.valor)};if(!data.descricao||!Number.isFinite(data.valor)||data.valor<=0){note('Informe descrição e valor válido.');return}let x=editing;run($('saveAdjust'),async()=>{if(x){let rows=ok(await db.from('rh_lancamentos').update(data).eq('id',x.id).eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).eq('competencia',comp).eq('cancelado',false).select('id'));if(rows.length!==1)throw Error('Lançamento não atualizado.');}else ok(await db.from('rh_lancamentos').insert({...scope,competencia:comp,...data}));},x?'Lançamento atualizado.':'Lançamento adicionado.')};preview();
}



function photoBadge(p){return photoIds.has(p.id)?'<button type="button" class="photo-link" data-view-photo="'+esc(p.id)+'">Ver selfie</button>':'<small class="muted">Sem selfie</small>'}
function closePhotoDialog(d){if(d.open)d.close();d.remove()}
function showCamera(){return new Promise(resolve=>{
 let d=document.createElement('dialog');d.className='camera-dialog';d.innerHTML='<div class="camera-heading"><div><h2>Selfie do ponto</h2><small>Capture seu rosto para anexar à marcação. A imagem é acessível a você e aos gestores autorizados.</small></div><button type="button" data-close aria-label="Fechar">×</button></div><div class="camera-stage"><video autoplay playsinline muted></video><canvas hidden></canvas><div class="camera-guide"></div></div><p class="muted" data-message role="status">Solicitando acesso à câmera...</p><div class="line"><button type="button" data-capture class="primary" disabled>Capturar selfie</button><button type="button" data-retake hidden>Refazer</button><button type="button" data-confirm class="primary" hidden>Confirmar e bater ponto</button><button type="button" data-skip>Registrar sem selfie</button></div>';
 document.body.append(d);let video=d.querySelector('video'),canvas=d.querySelector('canvas'),msg=d.querySelector('[data-message]'),cap=d.querySelector('[data-capture]'),ret=d.querySelector('[data-retake]'),yes=d.querySelector('[data-confirm]'),guide=d.querySelector('.camera-guide'),stream=null,done=false,image=null;
 const finish=value=>{if(done)return;done=true;stream?.getTracks().forEach(t=>t.stop());closePhotoDialog(d);resolve(value)};
 d.querySelector('[data-close]').onclick=()=>finish({aborted:true});d.addEventListener('cancel',e=>{e.preventDefault();finish({aborted:true})});
 d.querySelector('[data-skip]').onclick=()=>{if(confirm('Registrar esta batida sem evidência fotográfica?'))finish({image:null})};
 cap.onclick=()=>{if(!video.videoWidth||!video.videoHeight){msg.textContent='A câmera ainda não está pronta.';return}let w=Math.min(video.videoWidth,640),h=Math.round(w*video.videoHeight/video.videoWidth);canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(video,0,0,w,h);image=canvas.toDataURL('image/jpeg',.65);if(image.length>400000){image=canvas.toDataURL('image/jpeg',.4)}if(image.length>400000){msg.textContent='Imagem muito grande. Tente novamente.';return}video.hidden=true;canvas.hidden=false;guide.hidden=true;cap.hidden=true;ret.hidden=false;yes.hidden=false;msg.textContent='Confira a foto. A confirmação registra o ponto.'};
 ret.onclick=()=>{image=null;video.hidden=false;canvas.hidden=true;guide.hidden=false;cap.hidden=false;ret.hidden=true;yes.hidden=true;msg.textContent='Posicione o rosto e capture novamente.'};
 yes.onclick=()=>{if(image)finish({image})};d.showModal();
 if(!navigator.mediaDevices?.getUserMedia){msg.textContent='Câmera indisponível neste navegador. Você pode registrar sem selfie.';return}
 navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false}).then(async st=>{if(done){st.getTracks().forEach(t=>t.stop());return}stream=st;video.srcObject=st;await video.play();if(done)return;cap.disabled=false;msg.textContent='Posicione seu rosto na área central, com boa iluminação.'}).catch(()=>{if(!done)msg.textContent='Não foi possível abrir a câmera. Verifique as permissões ou registre sem selfie.'});
})}
function bindPhotos(){
 let toggle=$('selfieToggle');
 if(toggle)toggle.onchange=async()=>{if(busy)return;let scope={...key()},on=toggle.checked;busy=true;toggle.disabled=true;try{let rows=ok(await db.from('rh_colaboradores').update({selfie_ativa:on}).eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).select('usuario_id'));if(rows.length!==1)throw Error('Configuração não atualizada.');await refreshStaff();await load();note(on?'Selfie ativada para este colaborador.':'Selfie desativada para este colaborador.')}catch(e){toggle.checked=!on;fail(e)}finally{busy=false;toggle.disabled=false}};
 document.querySelectorAll('[data-view-photo]').forEach(b=>b.onclick=async()=>{if(busy)return;let id=b.dataset.viewPhoto,scope={...key()},comp=month;busy=true;b.disabled=true;try{let result=ok(await db.from('rh_ponto_fotos').select('imagem,criado_em').eq('ponto_id',id).maybeSingle());if(!result){note('A foto não está mais disponível.');await load();return}if(scope.usuario_id!==selected||comp!==month)return;let d=document.createElement('dialog');d.className='camera-dialog';d.innerHTML='<div class="camera-heading"><div><h2>Evidência da batida</h2><small>Foto anexada; não houve reconhecimento automático de identidade.</small></div><button type="button" data-close>×</button></div><img class="captured-photo" alt="Selfie anexada ao registro de ponto"><p class="muted">Anexada em '+esc(fmt(result.criado_em))+'</p><div class="line"><button type="button" data-done>Fechar</button>'+(manager?'<button type="button" class="point-danger" data-remove>Remover foto</button>':'')+'</div>';d.querySelector('img').src=result.imagem;document.body.append(d);let close=()=>closePhotoDialog(d);d.querySelector('[data-close]').onclick=close;d.querySelector('[data-done]').onclick=close;d.addEventListener('cancel',e=>{e.preventDefault();close()});let rem=d.querySelector('[data-remove]');if(rem)rem.onclick=async()=>{if(busy||!confirm('Remover somente esta foto? A batida de ponto permanecerá intacta.'))return;busy=true;rem.disabled=true;try{let rows=ok(await db.from('rh_ponto_fotos').delete().eq('ponto_id',id).select('ponto_id'));if(rows.length!==1)throw Error('Foto não removida.');close();await load();note('Foto removida. Ponto preservado.')}catch(e){fail(e)}finally{busy=false;rem.disabled=false}};d.showModal()}catch(e){fail(e)}finally{busy=false;b.disabled=false}});
}

function pointHistory(visible){const flags=calc().pointFlags;
 let h='<div class="line"><button id="export">Exportar registros ativos CSV</button>'+(manager&&visible.length?'<button id="pointSelectAll" type="button">Selecionar todos</button><button id="pointCancelSelected" type="button" disabled class="point-danger">Excluir selecionados (0)</button>':'')+'</div>';
 if(manager&&visible.length)h+='<p class="muted">Para limpar testes, selecione as batidas e exclua. As batidas originais ficam preservadas no histórico.</p>';
 h+='<div class="point-list">';
 if(!visible.length)h+='<p class="muted">Nenhuma batida ativa nesta competência.</p>';
 for(const p of visible.slice().reverse())h+='<div class="point-item">'+(manager?'<input type="checkbox" data-point-check="'+esc(p.id)+'" aria-label="Selecionar '+esc(labels[p.tipo]+' '+fmt(p.registrado_em))+'">':'')+'<div class="point-info"><b>'+esc(labels[p.tipo])+'</b><small>'+esc(fmt(p.registrado_em))+'</small><small>'+esc(p.latitude==null?'Localização não informada':p.latitude.toFixed(5)+', '+p.longitude.toFixed(5)+' (±'+Math.round(p.precisao)+' m)')+'</small>'+((flags.get(p.id)?.outside)?'<span class="shift-chip '+(flags.get(p.id).approved?'shift-approved':'shift-pending')+'">'+(flags.get(p.id).approved?'Fora da escala · conferida':'Fora da escala · pendente')+'</span>':'')+photoBadge(p)+'</div><details class="point-id"><summary>ID</summary><small>'+esc(p.id)+'</small></details>'+(manager?'<button type="button" class="point-danger" data-cancel-point="'+esc(p.id)+'">Excluir</button>':'')+'</div>';
 h+='</div>';
 let archived=cancelledPoints.filter(p=>day(p.registrado_em).startsWith(month));
 if(archived.length)h+='<details class="point-archive"><summary>Batidas canceladas ('+archived.length+')</summary>'+archived.slice().reverse().map(p=>'<div class="point-item"><div class="point-info"><b>'+esc(labels[p.tipo])+' · '+esc(fmt(p.registrado_em))+'</b><small>Cancelada em '+esc(fmt(p.cancelado_em))+'</small><small>Motivo: '+esc(p.motivo_cancelamento)+'</small>'+photoBadge(p)+(manager?'<small>Responsável: '+esc(members.find(x=>x.id===p.cancelado_por)?.nome||p.cancelado_por)+'</small>':'')+'<details class="point-id"><summary>ID original</summary><small>'+esc(p.id)+'</small></details></div></div>').join('')+'</details>';
 return h;
}
function bindPointHistory(){
 if(!manager||!$('pointCancelSelected'))return;
 let checks=[...document.querySelectorAll('[data-point-check]')],scope={...key()},comp=month;
 const chosen=()=>checks.filter(b=>b.checked).map(b=>b.dataset.pointCheck);
 const sync=()=>{let n=chosen().length;$('pointCancelSelected').disabled=!n||busy;$('pointCancelSelected').textContent='Excluir selecionados ('+n+')';$('pointSelectAll').textContent=n===checks.length?'Limpar seleção':'Selecionar todos'};
 checks.forEach(b=>b.onchange=sync);$('pointSelectAll').onclick=()=>{if(busy)return;let on=chosen().length!==checks.length;checks.forEach(b=>b.checked=on);sync()};
 async function cancel(ids){
  if(busy||scope.usuario_id!==selected||comp!==month||!ids.length)return;
  let motivo=prompt('Informe o motivo para excluir '+ids.length+' batida(s) dos cálculos. O registro original será preservado.','Registro de teste');
  if(motivo===null)return;motivo=motivo.trim();if(!motivo||motivo.length>500){note('Informe um motivo válido de até 500 caracteres.');return;}
  if(!confirm('Confirmar cancelamento de '+ids.length+' batida(s)? As horas e valores serão recalculados. Confira se nenhuma jornada real será afetada.'))return;
  busy=true;let buttons=[...document.querySelectorAll('[data-cancel-point]'),$('pointCancelSelected'),$('pointSelectAll')];buttons.forEach(b=>b.disabled=true);checks.forEach(b=>b.disabled=true);
  try{let rows=ok(await db.from('rh_pontos').update({cancelado:true,motivo_cancelamento:motivo}).eq('empresa_id',scope.empresa_id).eq('usuario_id',scope.usuario_id).eq('cancelado',false).in('id',ids).select('id'));await refreshStaff();await load();note(rows.length+' batida(s) cancelada(s). '+(rows.length!==ids.length?'Algumas já não estavam disponíveis. ':'')+'Horas e demonstrativo atualizados.')}
  catch(e){fail(e)}finally{busy=false;buttons.forEach(b=>b.disabled=false);checks.forEach(b=>b.disabled=false);if($('pointCancelSelected')){if(checks[0]?.isConnected)sync();else $('pointCancelSelected').disabled=true;if($('pointSelectAll'))$('pointSelectAll').disabled=false}}
 }
 $('pointCancelSelected').onclick=()=>cancel(chosen());document.querySelectorAll('[data-cancel-point]').forEach(b=>b.onclick=()=>cancel([b.dataset.cancelPoint]));sync();
}


function shiftState(current){
 const now=Date.now(),d=today(),fresh=last&&now-Date.parse(last.registrado_em)<86400000,open=fresh&&last.tipo!=='saida',same=last&&day(last.registrado_em)===d;
 let actions=[],message='';
 if(open&&last.tipo==='intervalo_inicio'){actions=['intervalo_fim'];message='Em intervalo';}
 else if(open){actions=current?.tem_intervalo===false?['saida']:['intervalo_inicio','saida'];message='Em atividade';}
 else if(same&&last.tipo==='saida'){message='Jornada encerrada hoje';}
 else{actions=['entrada'];message='Aguardando entrada';}
 return {actions,message,closed:!!(same&&last.tipo==='saida'),open};
}
function todayPanel(current){
 let work=current?.tipo==='trabalho',state=shiftState(current),label=work?'TRABALHO PREVISTO':current?.tipo==='folga'?'FOLGA PROGRAMADA':current?.tipo==='ferias'?'FÉRIAS':'SEM ESCALA PARA HOJE';
 let h='<div class="shift-banner '+(work?'shift-work':'shift-off')+'"><div><small>'+esc(dateBr(today()))+' · '+label+'</small><h3>'+esc(work?time5(current.inicio)+' às '+time5(current.fim):'Não há jornada de trabalho prevista hoje')+'</h3><p>'+esc(work?(current.flexivel?'Horário flexível':'Horário fixo')+(current.local?' · '+current.local:''):'Se houver trabalho real, registre como exceção. O gestor deverá conferir.')+'</p></div><div><span class="shift-status">'+esc(state.message)+'</span></div></div>';
 return h;
}
function pointControls(c,current){
 let state=shiftState(current),work=current?.tipo==='trabalho',exception=!work&&!state.open;
 const button=(k,extra=false)=>'<button class="'+(extra?'shift-exception':'primary')+'" data-point="'+k+'"'+(extra?' data-exception="true"':'')+'>'+esc(extra?'Registrar '+labels[k].toLowerCase()+' fora da rotina':labels[k])+(c.selfie_ativa?' · selfie':'')+'</button>';
 let h='<div class="buttons">'+state.actions.map(k=>button(k,exception&&k==='entrada')).join('')+'</div>';
 if(state.closed)h+='<div class="shift-complete">✓ Entrada e saída já registradas. Jornada encerrada.</div><details class="shift-extra"><summary>Trabalhou novamente? Registrar jornada adicional</summary>'+button('entrada',true)+'</details>';
 if(state.open&&last?.tipo==='intervalo_inicio')h+='<details class="shift-extra"><summary>Precisa registrar saída sem retorno do intervalo?</summary>'+button('saida',true)+'</details>';
 if(!state.open&&!state.closed)h+='<details class="shift-extra"><summary>Outra marcação excepcional</summary>'+button('saida',true)+'</details>';
 return h+'<label class="check"><input type="checkbox" id="geo"> Anexar localização somente nesta batida (opcional)</label><small>Horário do servidor. Não repita uma marcação já efetuada.</small>';
}
function reviewPanel(m){
 if(!m.pending.length)return '';
 return '<section class="card shift-review"><h2>Jornadas fora da escala</h2><p class="muted">Batidas reais são preservadas. Confira se houve trabalho e apure os valores devidos antes de concluir o pagamento.</p>'+m.pending.map(x=>'<div class="shift-review-row"><div><b>'+dateBr(x.d)+'</b><small>'+x.count+' marcação(ões) · '+hr(x.ms)+' em pares registrados</small></div><span class="shift-chip shift-pending">Pendente</span>'+(manager?'<button type="button" class="primary" data-review-day="'+x.d+'">Conferir e incluir</button>':'')+'</div>').join('')+'</section>';
}
function bindReviews(){
 document.querySelectorAll('[data-review-day]').forEach(b=>b.onclick=async()=>{if(busy)return;let d=b.dataset.reviewDay,scope={...key()},reason=prompt('Confirme o trabalho efetivamente realizado neste dia. Informe a justificativa:','');if(reason===null)return;reason=reason.trim();if(!reason||reason.length>500){note('Informe uma justificativa válida.');return;}if(!confirm('Incluir a jornada de '+dateBr(d)+' na estimativa? Confira os pontos e os adicionais devidos.'))return;busy=true;b.disabled=true;try{ok(await db.from('rh_revisao_jornada').insert({...scope,dia:d,motivo:reason}));await load();note('Jornada conferida. Estimativa recalculada.')}catch(e){fail(e)}finally{busy=false;b.disabled=false}});
}

function render(){let c=staff.find(x=>x.usuario_id===selected);$('heading').textContent=manager?'Recursos Humanos':'Meu RH';$('welcome').textContent=manager?'Gestão de pessoas':'Olá, '+who(uid);$('subtitle').textContent=manager?'Ponto, escalas e previsão de pagamento':'Sua jornada, escala e pagamentos em um só lugar';
 let h='<div class="line">'+(manager?'<label>Colaborador<select id="person"><option value="">Selecione</option>'+options(staff.map(x=>[x.usuario_id,who(x.usuario_id)+(x.ativo?'':' (inativo)')]),selected)+'</select></label>':'')+'<label>Competência<input id="month" type="month" value="'+esc(month)+'" min="2000-01" max="2100-12"></label><button id="refresh">Atualizar dados</button></div>';
 if(manager){const latest=new Map();for(const p of teamToday)if(!latest.has(p.usuario_id))latest.set(p.usuario_id,p);
h+='<section class="card"><h2>Equipe hoje</h2><p class="muted">Situação baseada na última batida do dia. Use Atualizar dados para consultar novos registros.</p>'+table(['Colaborador','Cargo','Escala hoje','Situação','Última batida'],staff.map(c=>{let p=latest.get(c.usuario_id);let sch=teamScales.find(x=>x.usuario_id===c.usuario_id),planned=sch?.tipo==='trabalho',outside=p&&(p.fora_escala===true||(p.fora_escala==null&&!planned));return row([who(c.usuario_id),c.cargo,planned?'Trabalho previsto':sch?.tipo==='folga'?'Folga':sch?.tipo==='ferias'?'Férias':'Sem escala',!c.ativo?'Inativo':p?status[p.tipo]+(outside?' · FORA DA ESCALA':''):'Sem registro hoje',p?fmt(p.registrado_em):'—'])}))+'</section>'+employeeForm();}
 if(!c){$('app').innerHTML=h+'<div class="card">Nenhum vínculo de RH disponível. '+(manager?'Cadastre um colaborador acima.':'Peça ao responsável para configurar seu cadastro.')+'</div>';bind();return;}
 let m=metrics(c),visible=points.filter(p=>day(p.registrado_em).startsWith(month)),next=scales.find(s=>s.dia>=today()&&s.tipo==='folga'),current=todayScale,lastLabel=last?(status[last.tipo]+' · '+fmt(last.registrado_em)):'Sem registros';
 h+='<div class="grid">'+metric('Previsão de pagamento',brl(m.total),'Não é folha fechada')+metric('Dias com entrada',m.actualDays,m.pendingDays?m.pendingDays+' fora da escala · pendentes':'Nesta competência')+metric('Horas registradas',hr(m.actualMs),m.pendingMs?hr(m.pendingMs)+' em conferência':'Não inclui períodos em aberto')+metric('Próxima folga no mês',next?dateBr(next.dia):'Não definida')+'</div>';
 h+=todayPanel(current);h+='<section class="card"><h2>Registro de ponto</h2><p class="line"><span class="tag">'+esc(lastLabel)+'</span> <small>Última marcação, não comprova atividade contínua.</small></p><p>Local de trabalho: <b>'+esc(current?.local||c.local_base||'Não definido')+'</b></p>'+(current?.tipo==='trabalho'?'<p class="muted">'+esc(current.flexivel?'Horário flexível · referência: ':'Horário fixo · ')+esc(current.inicio.slice(0,5)+'–'+current.fim.slice(0,5))+(current.tem_intervalo===false?' · Sem intervalo':current.intervalo_inicio?' · Intervalo '+esc(current.intervalo_inicio.slice(0,5)+'–'+current.intervalo_fim.slice(0,5)):'')+'</p>':'');
 if(manager)h+='<div class="selfie-settings"><label class="check"><input type="checkbox" id="selfieToggle" '+(c.selfie_ativa?'checked':'')+'> Solicitar selfie nas batidas deste colaborador</label><small>Ative após informar o colaborador sobre a finalidade e o tratamento da imagem. A batida sem câmera continua disponível.</small></div>';if(selected===uid&&c.ativo)h+=pointControls(c,current);
 h+=(m.issues?'<div class="warn">'+m.issues+' ocorrência(s) de pares incompletos ou inconsistentes. Confira antes de calcular pagamentos.</div>':'')+pointHistory(visible)+'</section>';
 h+=reviewPanel(m);h+=payment(c,m);h+=calendar(c);
 $('app').innerHTML=h;bind();}
function handle(id,fn){let e=$(id);if(!e)return;e.onsubmit=async ev=>{ev.preventDefault();if(busy)return;busy=true;let btn=e.querySelector('button[type="submit"],button:not([type])');btn.disabled=true;try{await fn(Object.fromEntries(new FormData(e)));note('Registro salvo.');await refreshStaff();await load()}catch(x){fail(x)}finally{busy=false;btn.disabled=false}}}
function bind(){if($('person'))$('person').onchange=()=>{if(busy){$('person').value=selected;return}selected=$('person').value;load().catch(fail)};$('month').onchange=()=>{if(!busy&&/^\d{4}-\d{2}$/.test($('month').value)){month=$('month').value;load().catch(fail)}};$('refresh').onclick=async()=>{if(busy)return;try{await refreshStaff();await load();note('Dados atualizados.')}catch(e){fail(e)}};
 if($('profile')){$('profile').elements.usuario_id.onchange=e=>{let f=$('profile').elements,c=staff.find(x=>x.usuario_id===e.target.value);f.cargo.value=c?.cargo||'';f.local_base.value=c?.local_base||'';f.regime.value=c?.regime||'mensal';f.valor.value=c?.valor??'';f.ativo.value=String(c?.ativo??true)}}
 handle('profile',async f=>{let data={...f,empresa_id:emp,valor:Number(f.valor),ativo:f.ativo==='true'};ok(await db.from('rh_colaboradores').upsert(data,{onConflict:'empresa_id,usuario_id'}));selected=f.usuario_id});
 bindCalendar();
 bindPayment();bindPointHistory();bindPhotos();bindReviews();
 document.querySelectorAll('[data-point]').forEach(b=>b.onclick=()=>mark(b.dataset.point,b.dataset.exception==='true'));
 if($('export'))$('export').onclick=()=>{let cells=[['ID','Data e hora (Manaus)','Tipo','Latitude','Longitude','Precisão (m)'],...points.filter(p=>day(p.registrado_em).startsWith(month)).map(p=>[p.id,fmt(p.registrado_em),labels[p.tipo],p.latitude,p.longitude,p.precisao])];let blob=new Blob(['\ufeff'+cells.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});let u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='ponto-'+month+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
}
async function mark(tipo,exception=false){if(busy||selected!==uid)return;if(!exception&&!shiftState(todayScale).actions.includes(tipo)){note('A jornada mudou. Atualize os dados.');await load();return}if(!confirm((exception?'Marcação excepcional. Confirme somente se houve trabalho real. ':'')+'Confirmar '+labels[tipo]+' agora?'))return;busy=true;let btns=[...document.querySelectorAll('[data-point]')];btns.forEach(x=>x.disabled=true);
 try{let evidence=null;if(staff.find(c=>c.usuario_id===uid)?.selfie_ativa){let captured=await showCamera();if(captured.aborted)return;evidence=captured.image;}let geo={};if($('geo')?.checked&&navigator.geolocation){note('Obtendo localização opcional...');let g=await new Promise(resolve=>navigator.geolocation.getCurrentPosition(resolve,()=>resolve(null),{timeout:7000,maximumAge:0,enableHighAccuracy:true}));if(g)geo={latitude:g.coords.latitude,longitude:g.coords.longitude,precisao:g.coords.accuracy};}
 let p=ok(await db.from('rh_pontos').insert({empresa_id:emp,usuario_id:uid,tipo,...geo}).select('id,registrado_em,fora_escala').single());let photoMsg='';if(evidence){try{ok(await db.from('rh_ponto_fotos').insert({ponto_id:p.id,imagem:evidence}));photoMsg=' · Selfie anexada';}catch(e){photoMsg=' · Ponto salvo, mas a selfie não foi anexada: '+(e.message||e)}}else if(staff.find(c=>c.usuario_id===uid)?.selfie_ativa)photoMsg=' · Sem selfie';note('Ponto registrado: '+fmt(p.registrado_em)+'\nID: '+p.id+($('geo')?.checked&&geo.latitude==null?' (sem localização)':'')+photoMsg+(p.fora_escala?' · Fora da escala: pendente de conferência':''));if(manager)await refreshStaff();await load();}catch(e){fail(e);try{await load()}catch(_){}}finally{busy=false;btns.forEach(x=>x.disabled=false)}}
async function init(){ctx=await P.exigirModulo('rh');if(!ctx)return;db=ctx.db;emp=ctx.empresa.empresa_id;uid=ctx.usuario.id;manager=ctx.admin||['dono','gerente'].includes(ctx.empresa.papel);$('company').textContent=ctx.empresa.empresa_nome;await refreshStaff();await load();
 setInterval(()=>{if(!manager&&!busy&&!document.hidden&&!$('geo')?.checked&&!['INPUT','SELECT','BUTTON'].includes(document.activeElement?.tagName)){refreshStaff().then(load).catch(fail)}},30000);
}
function tick(){$('clock').textContent=new Date().toLocaleTimeString('pt-BR',{timeZone:TZ})}tick();setInterval(tick,1000);init().catch(fail);
})();