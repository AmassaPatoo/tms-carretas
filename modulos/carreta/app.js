/* TMS CARRETAS — módulo da Plataforma KE (navegador + Supabase, sem chave secreta)
   Tabelas car_* separadas por empresa; login e empresa vêm da plataforma. */
(()=>{'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const main=$('#main'), modal=$('#modal');
const state={db:null,user:null,profile:null,empresaId:null,ctx:null,usuarios:[],page:'dashboard',vehicles:[],drivers:[],trips:[],selected:null,detail:null,tab:'despesas',ctes:[]};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const n=v=>Number(v||0);
async function copiar(txt){txt=String(txt||'');try{await navigator.clipboard.writeText(txt);return true}catch(e){}try{const ta=document.createElement('textarea');ta.value=txt;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(ta);ta.focus();ta.select();ta.setSelectionRange(0,txt.length);const ok=document.execCommand('copy');ta.remove();return ok}catch(e){return false}}
const fdate=d=>d?new Date(d).toLocaleString('pt-BR'):'—';
const dtlocal=d=>{let a=d?new Date(d):new Date();return new Date(a.getTime()-a.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const iso=v=>v?new Date(v).toISOString():null;
const gestor=()=>state.profile?.role==='gestor';
const error=e=>{console.error(e);toast((e?.message||String(e)).slice(0,350));};
let toastTimer;function toast(m){const x=$('#toast');x.textContent=m;x.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>x.classList.remove('show'),6500)}
function title(t,desc='',btn=''){return `<div class="page-head"><div><h2>${esc(t)}</h2><p>${esc(desc)}</p></div><div class="toolbar">${btn}</div></div>`}
function formData(form){return Object.fromEntries(new FormData(form).entries())}
function opts(rows,label,placeholder='Selecione...'){return `<option value="">${placeholder}</option>`+rows.map(r=>`<option value="${esc(r.id)}">${esc(label(r))}</option>`).join('')}
function statusTag(s){return `<span class="tag ${s==='Em Aberto'?'open':s==='Finalizada'?'done':'cancel'}">${esc(s)}</span>`}
function tripTitle(v){return `${vehicle(v.veiculo_id)?.placa||'Carreta'} · ${esc(v.origens)} → ${esc(v.destinos)}`}
function vehicle(id){return state.vehicles.find(x=>x.id===id)}
function driver(id){return state.drivers.find(x=>x.id===id)}
function safeName(s){return String(s||'arquivo').replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100)}
function showModal(html){$('#modal-content').innerHTML=html;modal.showModal()}
function closeModal(){modal.close();$('#modal-content').innerHTML=''}
/* Nomes das tabelas e funções na plataforma (padrão car_, separadas por empresa) */
const TAB={veiculos:'car_veiculos',funcionarios:'car_funcionarios',viagens:'car_viagens',despesas_viagem:'car_despesas',abastecimentos:'car_abastecimentos',adiantamentos:'car_adiantamentos',receitas_frete:'car_receitas',tms_ctes:'car_ctes'};
const RPCS={resumo_viagem:'car_resumo_viagem',finalizar_viagem:'car_finalizar_viagem',tms_registrar_cte:'car_registrar_cte',tms_excluir_cte:'car_excluir_cte',tms_excluir_viagem:'car_excluir_viagem'};
async function query(table,columns='*',filters){let q=state.db.from(TAB[table]||table).select(columns);if(TAB[table])q=q.eq('empresa_id',state.empresaId);if(filters)q=filters(q);const {data,error:e}=await q;if(e)throw e;return data||[]}
async function rpc(name,args){const {data,error:e}=await state.db.rpc(RPCS[name]||name,args);if(e)throw e;return data}
async function insert(table,values){const comEmpresa=v=>TAB[table]?{...v,empresa_id:state.empresaId}:v;const {error:e}=await state.db.from(TAB[table]||table).insert(Array.isArray(values)?values.map(comEmpresa):comEmpresa(values));if(e)throw e;toast('Registro salvo com sucesso.');}
async function update(table,values,id){const {error:e}=await state.db.from(TAB[table]||table).update(values).eq('id',id);if(e)throw e;toast('Registro atualizado.');}
async function upload(file,trip){if(!file||!file.size)return null;if(file.size>10*1024*1024)throw Error('Comprovante acima de 10 MB.');
 const allowed=['image/jpeg','image/png','image/webp','application/pdf','application/xml','text/xml'];
 if(!allowed.includes(file.type)&&!(/\.xml$/i.test(file.name)))throw Error('Formato de arquivo não aceito.');
 const path=`${state.user.id}/${trip}/${crypto.randomUUID()}_${safeName(file.name)}`;
 const {error:e}=await state.db.storage.from('tms-comprovantes').upload(path,file,{upsert:false,contentType:file.type||'application/xml'});if(e)throw e;return path;
}
async function openFile(path){if(!path)return;const {data,error:e}=await state.db.storage.from('tms-comprovantes').createSignedUrl(path,120);if(e)throw e;window.open(data.signedUrl,'_blank','noopener,noreferrer')}
async function refresh(){const [v,d,t,c]=await Promise.all([query('veiculos'),query('funcionarios'),query('viagens','*',q=>q.order('data_saida',{ascending:false})),query('tms_ctes','*',q=>q.order('created_at',{ascending:false}))]);state.vehicles=v;state.drivers=d;state.trips=gestor()?t:t.filter(x=>x.funcionario_id===state.profile?.funcionario_id);state.ctes=gestor()?c:c.filter(x=>state.trips.some(v=>v.id===x.viagem_id))}
function goto(p){if(!gestor()&&!['motorista','motorista-historico'].includes(p))p='motorista';if(gestor()&&['motorista','motorista-historico'].includes(p))p='dashboard';state.page=p;$$('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===p));render();window.scrollTo({top:0,behavior:'instant'})}
function render(){switch(state.page){case 'dashboard':return dashboard();case 'viagens':return viagens();case 'despesas':return gastos();case 'fechamento':return fechamento();case 'cadastros':return cadastros();case 'usuarios':return usuarios();case 'motorista':return motoristaHome();case 'motorista-historico':return motoristaHistorico();}}
function dashboard(){let abertas=state.trips.filter(v=>v.status==='Em Aberto');let fim=state.trips.filter(v=>v.status==='Finalizada');
 main.innerHTML=title('Painel de transportes','Viagens, frota e lançamentos em um só lugar.',gestor()?'<button class="primary" id="new-trip">+ Abrir viagem</button>':'')+
 `<div class="grid"><div class="card"><div class="metric-label">Viagens em aberto</div><div class="metric">${abertas.length}</div><div class="metric-note">Em execução</div></div><div class="card"><div class="metric-label">Viagens finalizadas</div><div class="metric">${fim.length}</div><div class="metric-note">No histórico</div></div><div class="card"><div class="metric-label">Carretas disponíveis</div><div class="metric">${state.vehicles.filter(v=>v.status==='Disponível').length}</div><div class="metric-note">Prontas para sair</div></div><div class="card"><div class="metric-label">Frota em manutenção</div><div class="metric">${state.vehicles.filter(v=>v.status==='Manutenção').length}</div></div></div>`+
 `<div class="section card"><div class="row"><h3>Viagens recentes</h3><button class="outline" data-action="navigate" data-target="viagens">Ver todas</button></div>${tripTable(state.trips.slice(0,10))}</div>`;
}
function tripTable(arr){if(!arr.length)return '<div class="empty">Nenhuma viagem cadastrada.</div>';
 return `<div class="tablewrap"><table><thead><tr><th>Carreta</th><th>Motorista</th><th>Rota</th><th>Saída</th><th>Status</th><th></th></tr></thead><tbody>${arr.map(v=>`<tr><td><b>${esc(vehicle(v.veiculo_id)?.placa||'—')}</b></td><td>${esc(driver(v.funcionario_id)?.nome||'—')}</td><td class="wrap">${esc(v.origens)} → ${esc(v.destinos)}</td><td>${fdate(v.data_saida)}</td><td>${statusTag(v.status)}</td><td><button class="outline" data-action="trip" data-id="${v.id}">Detalhes</button>${gestor()?` <button class="danger outline" data-action="trip-del" data-id="${v.id}" title="Excluir viagem">Excluir</button>`:''}</td></tr>`).join('')}</tbody></table></div>`}
function viagens(){main.innerHTML=title('Viagens','Abertura, acompanhamento e fechamento de percursos.',gestor()?'<button class="primary" id="new-trip">+ Abrir viagem</button>':'')+tripTable(state.trips)}
// ===== SEFAZ (função "sefaz" no Supabase, com o certificado A1 da empresa) =====
// A SEFAZ bloqueia por ~1 hora quem consulta a mesma chave muitas vezes (cStat 656, "Consumo Indevido"):
// cada chave é consultada no máximo a cada 15 min (2 min ao pedir "Verificar de novo").
const SZ_CACHE=new Map();
async function sefazConsultar(nfe,cte,forcar=false){
 const agora=Date.now(),fresco=k=>{const c=SZ_CACHE.get(k);return c&&agora-c.t<(forcar?2:15)*60000};
 const nQ=nfe.filter(k=>!fresco(k)),cQ=cte.filter(k=>!fresco(k));
 if(nQ.length||cQ.length){const r=await sefazChamar(nQ,cQ);if(!r.configurado)return r;
  for(const [k,v] of Object.entries(r.nfe||{}))SZ_CACHE.set(k,{t:agora,em:r.consultado_em,v});
  for(const [k,v] of Object.entries(r.cte||{}))SZ_CACHE.set(k,{t:agora,em:r.consultado_em,v})}
 const de=ks=>Object.fromEntries(ks.filter(k=>SZ_CACHE.has(k)).map(k=>[k,SZ_CACHE.get(k).v]));
 const ems=[...nfe,...cte].map(k=>SZ_CACHE.get(k)?.em).filter(Boolean).sort();
 return {configurado:true,consultado_em:ems[0]||new Date().toISOString(),nfe:de(nfe),cte:de(cte)};
}
async function sefazChamar(nfe,cte){
 try{const {data,error:e}=await state.db.functions.invoke('sefaz',{body:{empresa:state.empresaId,nfe,cte}});
  if(e){let b=null;try{b=await e.context?.json?.()}catch{}
   if(b?.erro)return {configurado:!!b.configurado,codigo:b.codigo||'erro',erro:b.erro};
   const m=(e.name||'')+' '+(e.message||'');
   if(/FunctionsFetchError|FunctionsRelayError|404|not found|Failed to send/i.test(m))return {configurado:false,codigo:'sem_funcao',erro:'A verificação na SEFAZ ainda não foi instalada no Supabase.'};
   return {configurado:false,codigo:'erro',erro:e.message||String(e)}}
  return data||{configurado:false,erro:'Sem resposta da SEFAZ.'}}
 catch(ex){return {configurado:false,codigo:'erro',erro:ex.message||String(ex)}}
}
const SEFAZ_RUIM=['cancelada','denegada'];
const szb=(cls,t,tip='')=>`<span class="sz ${cls}" ${tip?`title="${esc(tip)}"`:''}>${esc(t)}</span>`;
const szData=d=>{if(!d)return '';const x=new Date(String(d).length<=10?d+'T12:00':d);return isNaN(x)?String(d):x.toLocaleDateString('pt-BR')};
function szAut(a){if(!a)return '';if(a.erro)return szb('cinza','SEFAZ: sem resposta',a.erro);
 if(a.cStat==='656')return szb('cinza','SEFAZ: aguarde (consultas repetidas)','A SEFAZ bloqueia por cerca de 1 hora quando a mesma nota é consultada muitas vezes. A nota não tem problema: verifique de novo mais tarde.\n\n'+(a.motivo||''));
 return {autorizada:szb('ok','Autorizada',a.protocolo?'Protocolo '+a.protocolo:''),cancelada:szb('ruim','CANCELADA',a.motivo),denegada:szb('ruim','DENEGADA',a.motivo),nao_encontrada:szb('aviso','Não encontrada na SEFAZ',a.motivo)}[a.situacao]||szb('aviso',a.motivo||('Situação '+a.cStat))}
// Selo de ENTRADA (desembaraço em Manaus): consulta pública da SEFAZ-AM, pela chave, como destinatária.
const SEFAZ_NFSELADA='https://online.sefaz.am.gov.br/nfselada/consultanf.asp';
function szSeloEntrada(chave){return chave?`<button type="button" class="sz sz-link" data-action="sz-copiar" data-key="${esc(chave)}" title="Copia a chave de 44 dígitos da nota para você colar na consulta da SEFAZ-AM.">📋 Copiar chave da NF</button><button type="button" class="sz sz-link" data-action="selo-am" data-key="${esc(chave)}" title="Abre a consulta de desembaraço de entrada da SEFAZ-AM (Manaus). Lá, cole a chave e resolva o 'Sou humano'.">🔎 Abrir SEFAZ-AM</button>`:''}
function szSeloNf(x,chave){if(x&&x.selado)return szb('ok','Selada'+(x.data_selo?' em '+szData(x.data_selo):''),x.selo?'Selo '+x.selo:'');return szSeloEntrada(chave)}
function szSeloCte(x,chave){if(x&&Number(x.situacao_id)===4)return szb('ok','Desembaraçado');if(x&&!x.erro&&(x.nfe_nao_seladas||[]).length)return szb('aviso',`${x.nfe_nao_seladas.length} NF sem selo`,x.nfe_nao_seladas.map(n=>`NF ${CteLeitor.abrirChave(n.chave||'0'.repeat(44)).numero}: ${n.situacao||''} ${n.pendencia||''}`).join('\n'));return szSeloEntrada(chave)}
function szLinha(r,cteCh,nfs){if(!r?.configurado)return '';const c=r.cte?.[cteCh];
 return `<div class="sz-linha">${c?`<span class="sz-rot">CT-e</span>${szAut(c.autorizacao)}${szSeloCte(c.selo_am,cteCh)}`:''}${(nfs||[]).map(k=>{const v=r.nfe?.[k];return v?`<span class="sz-rot">NF ${esc(CteLeitor.abrirChave(k).numero)}</span>${szAut(v.autorizacao)}${szSeloNf(v.selo_am,k)}`:''}).join('')}</div>`}
function szProblemas(r,cteCh,nfs){const out=[];if(!r?.configurado)return out;const a=r.cte?.[cteCh]?.autorizacao;
 if(a&&SEFAZ_RUIM.includes(a.situacao))out.push(`CT-e ${CteLeitor.abrirChave(cteCh).numero} ${a.situacao} na SEFAZ`);
 (nfs||[]).forEach(k=>{const b=r.nfe?.[k]?.autorizacao;if(b&&SEFAZ_RUIM.includes(b.situacao))out.push(`NF ${CteLeitor.abrirChave(k).numero} ${b.situacao} na SEFAZ`)});return out}
function openTripForm(){
 const vehicles=state.vehicles.filter(x=>x.status==='Disponível'), drivers=state.drivers.filter(x=>!state.trips.some(v=>v.status==='Em Aberto'&&v.funcionario_id===x.id));
 if(!vehicles.length)return toast('Nenhuma carreta disponível. Finalize a viagem em aberto ou cadastre uma carreta.');
 if(!drivers.length)return toast('Nenhum motorista livre. Finalize a viagem em aberto ou cadastre um motorista.');
 const drop=(id,titulo,txt,accept,multi)=>`<label class="cte-drop trip-drop" id="${id}-drop"><b>${titulo}</b><span>${txt}</span><input type="file" id="${id}" accept="${accept}" ${multi?'multiple':''} hidden></label><div class="trip-doc-lista" id="${id}-lista"></div>`;
 showModal(`<h2>Abrir nova viagem</h2><p class="help">A viagem só abre com a <b>nota fiscal</b> e o <b>CT-e</b> dela. Origem e destino vêm do CT-e.</p>
 <form id="trip-form" class="form-grid">
 <fieldset class="full cte-fieldset"><legend>1. Documentos da carga (obrigatórios)</legend><div class="form-grid">
  <div>${drop('trip-nf','🧾 Nota fiscal','PDF (DANFE), XML ou foto. Pode anexar várias.','application/pdf,.pdf,.xml,application/xml,text/xml,image/*',true)}</div>
  <div>${drop('trip-cte','🚚 CT-e da nota','PDF (pode ter vários CT-es) ou foto do DACTE. Pode anexar vários.','application/pdf,.pdf,image/*',true)}</div>
  <div class="full" id="trip-conf"></div>
 </div></fieldset>
 <fieldset class="full cte-fieldset"><legend>2. Dados internos (só o gestor)</legend><div class="form-grid">
  <label>Carreta<select name="veiculo_id" required>${opts(vehicles,v=>v.placa+' — '+v.modelo)}</select></label><label>Motorista<select name="funcionario_id" required>${opts(drivers,d=>d.nome)}</select></label>
  <label>Saída<input type="datetime-local" name="data_saida" value="${dtlocal()}" required></label><label>Rota (vem do CT-e)<input id="trip-rota" readonly placeholder="Anexe o CT-e" tabindex="-1"></label>
 </div></fieldset>
 <div class="full form-actions"><button class="primary" id="trip-criar" disabled>Abrir viagem</button></div></form>`);
 const select=$('#trip-form [name=veiculo_id]');if(vehicles.length===1)select.value=vehicles[0].id;
 const NF=[],CT=[]; // NF: {file,notas,fonte,arquivo,erro} · CT: {file,r,erro}
 const SEF={estado:'',assin:'',r:null,timer:null};
 const verificar=(nfe,cte,forcar)=>{const assin=JSON.stringify([nfe,cte]);if(!forcar&&assin===SEF.assin)return;SEF.assin=assin;clearTimeout(SEF.timer);
  if(!nfe.length&&!cte.length){SEF.estado='';SEF.r=null;return}
  SEF.estado='lendo';SEF.timer=setTimeout(async()=>{const r=await sefazConsultar(nfe,cte,!!forcar);if(SEF.assin!==assin)return;SEF.r=r;SEF.estado=r.configurado?'ok':'off';desenhar('trip-nf',NF,rotNF)},500)};
 const OBRIG=['chave_acesso','numero','valor_frete_bruto','origem_municipio','origem_uf','destino_municipio','destino_uf'];
 const nomes={chave_acesso:'chave',numero:'número',valor_frete_bruto:'frete',origem_municipio:'origem',origem_uf:'UF de origem',destino_municipio:'destino',destino_uf:'UF de destino'};
 const ctes=()=>CT.flatMap((x,fi)=>x.r?(x.r.documentos||[x.r]).map(d=>({fi,campos:d.campos,paginas:d.paginas||[],fonte:x.r.fonte,arquivo:x.r.arquivo})):[]);
 const chavesNF=()=>new Set(NF.flatMap(x=>(x.notas||[]).map(n=>n.chave)));
 const notasDo=c=>String(c.notas||'').split(/\s+/).filter(k=>/^\d{44}$/.test(k)&&['55','65'].includes(k.slice(20,22)));
 const cidade=(m,u)=>`${m}/${u}`;
 const conferir=()=>{
  const lista=ctes(),nfs=chavesNF(),prob=[];let html='';
  const usadas=new Set();
  lista.forEach(d=>{const c=d.campos,falta=OBRIG.filter(k=>!c[k]),ns=notasDo(c),tem=ns.filter(k=>nfs.has(k));tem.forEach(k=>usadas.add(k));
   const dup=state.ctes.some(x=>x.chave_acesso===c.chave_acesso)||lista.filter(o=>o.campos.chave_acesso===c.chave_acesso).length>1;
   let st,cls='ok';
   if(dup){st='CT-e já cadastrado ou repetido';cls='erro'}
   else if(falta.length){st='Não consegui ler: '+falta.map(k=>nomes[k]).join(', ');cls='erro'}
   else if(!ns.length){st=nfs.size?'O CT-e não mostra a nota: confira se é a nota anexada':'Falta a nota fiscal';cls=nfs.size?'aviso':'erro'}
   else if(!tem.length){st='Falta a NF '+ns.map(k=>CteLeitor.abrirChave(k).numero).join(', ');cls='erro'}
   else st='NF '+tem.map(k=>CteLeitor.abrirChave(k).numero).join(', ')+' anexada ✓';
   d.nfs=tem.length?tem:(ns.length?[]:[...nfs]);
   const pz=SEF.estado==='ok'?szProblemas(SEF.r,c.chave_acesso,d.nfs):[];if(pz.length&&cls!=='erro'){cls='erro';st=pz.join(' · ')}
   d.ok=cls!=='erro';if(cls==='erro')prob.push(`CT-e ${c.numero||'?'}: ${st}`);
   html+=`<div class="trip-conf-item ${cls}"><div><b>CT-e ${esc(c.numero||'?')}</b>${d.paginas.length&&d.arquivo==='pdf'?` · pág. ${esc(d.paginas.join(', '))}`:''} · ${esc(c.origem_municipio?cidade(c.origem_municipio,c.origem_uf):'?')} → ${esc(c.destino_municipio?cidade(c.destino_municipio,c.destino_uf):'?')} · frete ${brl(n(c.valor_frete_bruto))}</div><small>${esc(st)}</small>${SEF.estado==='ok'?szLinha(SEF.r,c.chave_acesso,d.nfs):''}</div>`});
  const todasNotasLidas=lista.length&&lista.every(d=>notasDo(d.campos).length);
  if(todasNotasLidas)[...nfs].filter(k=>!usadas.has(k)).forEach(k=>{prob.push(`NF ${CteLeitor.abrirChave(k).numero} sem CT-e`);html+=`<div class="trip-conf-item erro"><div><b>NF ${esc(CteLeitor.abrirChave(k).numero)}</b></div><small>Nenhum CT-e anexado é desta nota.</small></div>`});
  if(!NF.some(x=>x.notas?.length))prob.unshift('Anexe a nota fiscal');
  if(!lista.length)prob.unshift('Anexe o CT-e da nota');
  verificar([...nfs],lista.map(d=>d.campos.chave_acesso).filter(Boolean));
  if(SEF.estado==='lendo')prob.push('Aguarde a verificação na SEFAZ');
  const szTopo=SEF.estado==='lendo'?'<div class="sz-topo">⏳ Verificando na SEFAZ…</div>':SEF.estado==='ok'?`<div class="sz-topo">✓ Verificado na SEFAZ às ${new Date(SEF.r.consultado_em).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})} <button type="button" class="link" id="sz-de-novo">Verificar de novo</button></div>`:SEF.estado==='off'?`<div class="sz-topo cinza">SEFAZ não verificada: ${esc(SEF.r?.erro||'')} A viagem pode ser aberta mesmo assim.</div>`:'';
  const ok=lista.filter(d=>d.ok);
  const orig=[...new Set(ok.map(d=>cidade(d.campos.origem_municipio,d.campos.origem_uf)))],dest=[...new Set(ok.map(d=>cidade(d.campos.destino_municipio,d.campos.destino_uf)))];
  $('#trip-rota').value=ok.length?`${orig.join(', ')} → ${dest.join(', ')}`:'';
  $('#trip-conf').innerHTML=szTopo+(lista.length||NF.length?`<div class="trip-conf">${html}</div>`:'')+(prob.length?`<div class="falta">Para abrir a viagem: ${esc(prob.join(' · '))}</div>`:`<div class="ok-box">Tudo certo: ${ok.length} CT-e(s) com nota fiscal. A viagem abre com eles já cadastrados no DRE.</div>`);
  const btn=$('#trip-criar');btn.disabled=!!prob.length;btn.textContent=ok.length&&!prob.length?`Abrir viagem com ${ok.length} CT-e(s)`:'Abrir viagem';
  return {ok,prob,orig,dest};
 };
 const szNotas=x=>id=>id==='trip-nf'&&x.notas?.length&&SEF.estado==='ok'?`<div class="sz-linha">${x.notas.map(nf=>{const v=SEF.r.nfe?.[nf.chave];return v?`<span class="sz-rot">NF ${esc(nf.numero)}</span>${szAut(v.autorizacao)}${szSeloNf(v.selo_am,nf.chave)}`:''}).join('')}</div>`:'';
 const desenhar=(id,arr,rot)=>{$(`#${id}-lista`).innerHTML=arr.map((x,i)=>`<div class="trip-doc ${x.erro?'erro':x.lendo?'lendo':'ok'}"><span>${esc(x.file.name)}</span><small>${x.lendo?'⏳ '+esc(x.lendo):x.erro?'⚠ '+esc(x.erro):esc(rot(x))}</small><button type="button" class="link" data-tira="${id}" data-i="${i}" title="Tirar">✕</button>${!x.lendo&&!x.erro?szNotas(x)(id):''}</div>`).join('');conferir()};
 const rotNF=x=>x.notas.length>2?`${x.notas.length} notas: NF ${x.notas.map(nf=>nf.numero).join(', ')}`:x.notas.map(nf=>`NF ${nf.numero}${n(nf.valor)>0?' · '+brl(n(nf.valor)):''}${nf.emitente?' · '+nf.emitente:''}`).join(' | ');
 const rotCT=x=>{const d=x.r.documentos||[x.r];return d.length>1?`${d.length} CT-es lidos`:`CT-e ${d[0].campos.numero||'?'}`};
 const ler=async(id,files)=>{
  for(const file of files){
   if(file.size>15*1024*1024){toast(file.name+': acima de 15 MB.');continue}
   const arr=id==='trip-nf'?NF:CT,x={file,lendo:'lendo…'};arr.push(x);desenhar(id,arr,id==='trip-nf'?rotNF:rotCT);
   try{
    if(id==='trip-nf'){Object.assign(x,await CteLeitor.lerNota(file,{progresso:(p,t)=>{x.lendo=t;desenhar(id,arr,rotNF)}}))}
    else{if(/xml/i.test(file.type)||/\.xml$/i.test(file.name))throw Error('Envie o PDF ou a foto do DACTE (o XML do CT-e pode ser anexado depois, no CT-e).');
     x.r=await CteLeitor.lerArquivo(file,{progresso:(p,t)=>{x.lendo=t||('lendo… '+p+'%');desenhar(id,arr,rotCT)}});if(x.r.arquivo==='xml')throw Error('Envie o PDF ou a foto do DACTE.')}
   }catch(ex){x.erro=ex.message||String(ex);delete x.r;delete x.notas}
   delete x.lendo;desenhar(id,arr,id==='trip-nf'?rotNF:rotCT);
  }
 };
 for(const id of ['trip-nf','trip-cte']){const inp=$('#'+id),dz=$(`#${id}-drop`);
  inp.onchange=()=>{ler(id,[...inp.files]);inp.value=''};
  dz.addEventListener('dragover',e=>{e.preventDefault();dz.classList.add('over')});dz.addEventListener('dragleave',()=>dz.classList.remove('over'));
  dz.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();dz.classList.remove('over');ler(id,[...e.dataTransfer.files])});}
 $('#trip-form').addEventListener('click',e=>{if(e.target.id==='sz-de-novo'){const a=JSON.parse(SEF.assin||'[[],[]]');verificar(a[0],a[1],true);conferir();return}const t=e.target.closest('[data-tira]');if(!t)return;const id=t.dataset.tira,arr=id==='trip-nf'?NF:CT;arr.splice(Number(t.dataset.i),1);desenhar(id,arr,id==='trip-nf'?rotNF:rotCT)});
 $('#trip-form').onsubmit=async e=>{e.preventDefault();const {ok,prob,orig,dest}=conferir();if(prob.length)return toast(prob[0]);
  const f=formData(e.currentTarget),btn=$('#trip-criar');btn.disabled=true;btn.textContent='Abrindo a viagem…';
  let viagem=null;const enviados=[];
  try{
   const {data:vg,error:e1}=await state.db.from(TAB.viagens).insert({empresa_id:state.empresaId,veiculo_id:f.veiculo_id,funcionario_id:f.funcionario_id,data_saida:iso(f.data_saida),origens:orig.join(', '),destinos:dest.join(', '),km_inicial:n(vehicle(f.veiculo_id)?.km_inicial),created_by:state.user.id}).select('id').single();
   if(e1)throw e1;viagem=vg.id;
   const sobe=async(file,ext)=>{let arq=file;if(ext==='pdf'&&/^image\//.test(file.type))arq=await fotoParaPdf(file);const path=`${viagem}/${crypto.randomUUID()}.${ext}`;
    const {error:e2}=await state.db.storage.from('tms-cte').upload(path,arq,{upsert:false,contentType:ext==='pdf'?'application/pdf':'application/xml'});if(e2)throw e2;enviados.push(path);return path};
   const nfPath=new Map(),nfInfo=new Map();
   for(const x of NF.filter(x=>x.notas?.length)){const path=await sobe(x.file,x.arquivo==='xml'?'xml':'pdf');x.notas.forEach(nn=>{nfPath.set(nn.chave,path);nfInfo.set(nn.chave,nn)})}
   const ctPath=new Map();for(const x of CT.filter(x=>x.r))ctPath.set(x,await sobe(x.file,'pdf'));
   let i=0;for(const d of ok){i++;btn.textContent=`Cadastrando CT-e ${i}/${ok.length}…`;
    const c=d.campos,bruto=n(c.valor_frete_bruto),tax=Math.min(n(c.valor_impostos||c.icms),bruto);
    const dados={};for(const [,,fields] of cteFields)for(const [k] of fields)dados[k]=c[k]!=null?String(c[k]):'';if(dados.modal==='')dados.modal='Rodoviário';
    dados.leitura=`Lido de ${d.fonte}${d.paginas.length>1||CT[d.fi].r.documentos?.length>1?' (página '+d.paginas.join(', ')+')':''} em ${new Date().toLocaleString('pt-BR')} · abertura da viagem`;
    dados.pagina=d.arquivo==='pdf'?d.paginas.join(','):'';dados.documento_tipo=d.arquivo==='foto'?'foto':'pdf';
    if(SEF.estado==='ok')dados.sefaz={consultado_em:SEF.r.consultado_em,cte:SEF.r.cte?.[c.chave_acesso]||null,nfe:Object.fromEntries(d.nfs.map(k=>[k,SEF.r.nfe?.[k]||null]))};
    dados.nf=d.nfs.map(k=>({chave:k,numero:nfInfo.get(k)?.numero||CteLeitor.abrirChave(k).numero,valor:nfInfo.get(k)?.valor||'',emitente:nfInfo.get(k)?.emitente||'',arquivo:nfPath.get(k)||null}));
    await rpc('tms_registrar_cte',{p_registro:{viagem_id:viagem,numero:String(c.numero),chave_acesso:c.chave_acesso,valor_frete_bruto:bruto,valor_impostos:tax,pdf_path:ctPath.get(CT[d.fi]),xml_path:null,dados}});
   }
   closeModal();await refresh();state.tab='ctes';await detail(viagem);toast(`Viagem aberta com ${ok.length} CT-e(s) e nota(s) fiscal(is).`);
  }catch(ex){
   if(viagem){try{await rpc('tms_excluir_viagem',{p_viagem:viagem})}catch(e3){console.warn('Não desfez a viagem',e3)}}
   if(enviados.length)await state.db.storage.from('tms-cte').remove(enviados);
   btn.disabled=false;conferir();error(ex);
  }
 };
 conferir();
}
async function detail(id){
 if(!gestor())return motoristaTrip(id);
 const trip=state.trips.find(v=>v.id===id);if(!trip)return;
 state.selected=id;state.detail=null;
 main.innerHTML=title('Viagem '+(vehicle(trip.veiculo_id)?.placa||''),'Carregando registros...');
 try{
  const [r,d,a,ad,financial]=await Promise.all([
   query('receitas_frete','*',q=>q.eq('viagem_id',id).order('created_at',{ascending:false})),
   query('despesas_viagem','*',q=>q.eq('viagem_id',id).order('data',{ascending:false})),
   query('abastecimentos','*',q=>q.eq('viagem_id',id).order('created_at',{ascending:false})),
   query('adiantamentos','*',q=>q.eq('viagem_id',id).order('data',{ascending:false})),
   rpc('resumo_viagem',{p_viagem_id:id}).then(summary=>({summary,financialError:null})).catch(err=>({summary:null,financialError:err?.message||String(err)}))
  ]);
  state.detail={trip,r,d,a,ad,summary:financial.summary,financialError:financial.financialError,ctes:state.ctes.filter(c=>c.viagem_id===id)};
  renderDetail();
  if(financial.financialError)toast('DRE indisponível: '+financial.financialError);
 }catch(ex){
  error(ex);
  main.innerHTML=title('Viagem '+(vehicle(trip.veiculo_id)?.placa||''),'Não foi possível carregar os registros.',`<button class="secondary" data-action="navigate" data-target="viagens">← Voltar</button><button class="primary" data-action="trip" data-id="${esc(id)}">Tentar novamente</button>`)+`<div class="warning">${esc(ex?.message||String(ex))}</div>`;
 }
}
function renderDetail(){if(!state.detail)return;const {trip:v,r,d,a,ad,summary:s,financialError}=state.detail,open=v.status==='Em Aberto';
 main.innerHTML=title(`Viagem ${vehicle(v.veiculo_id)?.placa||''}`,`${driver(v.funcionario_id)?.nome||''} • ${v.origens} → ${v.destinos}`,`<button class="secondary" id="back-trips">← Voltar</button>${gestor()&&open?'<button class="primary" id="finalize-btn">Finalizar viagem</button>':''}${gestor()?`<button class="danger outline" data-action="trip-del" data-id="${esc(v.id)}">Excluir viagem</button>`:''}`)+
 (s?`<div class="grid"><div class="card"><div class="metric-label">Receita líquida</div><div class="metric">${brl(s.receita_liquida)}</div></div><div class="card"><div class="metric-label">Despesas operacionais</div><div class="metric">${brl(s.despesas_operacionais)}</div></div><div class="card"><div class="metric-label">Resultado antes da remuneração</div><div class="metric ${n(s.lucro_solicitado)>=0?'money-pos':'money-neg'}">${brl(s.lucro_solicitado)}</div></div><div class="card"><div class="metric-label">Status da viagem</div><div style="margin-top:13px">${statusTag(v.status)}</div><div class="metric-note">${fdate(v.data_saida)}</div></div></div>`:`<div class="warning">O DRE está temporariamente indisponível devido a um erro na função resumo_viagem do Supabase. Os dados financeiros não foram calculados. ${esc(financialError||'')}</div>`)+
 `<div class="tabs">${[['despesas','Despesas'],['abastecimentos','Abastecimentos'],['receitas','Fretes / XML'],['ctes','CT-es'],['adiantamentos','Adiantamentos'],['dre','DRE / Acerto']].map(([id,label])=>`<button data-tab="${id}" class="${state.tab===id?'active':''}">${label}</button>`).join('')}</div><div id="detail-tab"></div>`;
 $('#back-trips').onclick=()=>goto('viagens');if($('#finalize-btn'))$('#finalize-btn').onclick=finalizeForm;renderTab();
}
function renderTab(){if(!state.detail)return;const {trip:v,r,d,a,ad,summary:s}=state.detail,open=v.status==='Em Aberto';const t=state.tab;$$('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));const target=$('#detail-tab');
 if(t==='dre'){target.innerHTML=s?dreHTML(s,v):'<div class="warning">O DRE não pode ser exibido até a correção da função resumo_viagem no Supabase. Nenhum valor foi estimado.</div>';return}
  if(t==='ctes'){target.innerHTML=cteSection(v.id);return}
 const canAdd=open&&(gestor()||['despesas','abastecimentos'].includes(t));
 const add=canAdd?`<button class="primary" data-action="add" data-type="${t}">+ Novo lançamento</button>`:'';
 const labels={despesas:'Despesas da viagem',abastecimentos:'Abastecimentos',receitas:'Receitas de frete e DF-e',adiantamentos:'Adiantamentos do motorista'};
 const rows=t==='despesas'?d:t==='abastecimentos'?a:t==='receitas'?r:ad;
 const textItem=x=>t==='despesas'?`${esc(x.categoria)} • ${brl(x.valor)} • ${fdate(x.data)}${x.observacao?' • '+esc(x.observacao):''}`:
 t==='abastecimentos'?`${esc(x.posto_nome)} • ${n(x.litros)} L × ${brl(x.valor_por_litro)} = ${brl(x.valor_total)} • KM ${x.km_no_abastecimento}`:
 t==='receitas'?`${esc(x.tipo_documento)} ${esc(x.numero_nota||'')} • Frete ${brl(x.valor_frete_bruto)} • Impostos ${brl(x.valor_impostos)} ${!x.revisado?'<span class="tag open">Revisar</span>':''}`:
 `${brl(x.valor)} • ${esc(x.forma_pagamento)} • ${esc(x.status_prestacao_contas)}`;
 target.innerHTML=`<div class="card"><div class="row"><h3>${labels[t]}</h3><div class="toolbar">${add}${t==='receitas'&&open&&gestor()?'<button class="outline" data-action="xml">Importar XML</button>':''}</div></div>
 ${t==='despesas'?'<p class="help">Combustível lançado aqui é separado de abastecimentos. Não registre o mesmo cupom nas duas categorias.</p>':''}
 ${rows.length?`<div class="list" style="margin-top:15px">${rows.map(x=>`<div class="item"><div class="row"><div><b>${textItem(x)}</b>${(x.chave_acesso_nfe_cte)?`<p class="mini">Chave: ${esc(x.chave_acesso_nfe_cte)}</p>`:''}</div><div class="toolbar">${x.comprovante_url||x.foto_comprovante?`<button class="outline" data-action="file" data-path="${esc(x.comprovante_url||x.foto_comprovante)}">Comprovante</button>`:''}${t==='receitas'&&gestor()&&open&&!x.revisado?`<button class="outline" data-action="review" data-id="${x.id}">Revisar</button>`:''}</div></div></div>`).join('')}</div>`:'<div class="empty">Nenhum lançamento nesta categoria.</div>'}</div>`;
}
function dreHTML(s,v){const lines=[['Receitas brutas',s.receita_bruta],['(-) Impostos',-s.impostos],['(=) Receitas líquidas',s.receita_liquida],['(-) Despesas lançadas',-s.despesas_lancadas],['(-) Abastecimentos',-s.combustivel],['(=) Resultado antes da remuneração',s.lucro_solicitado],['(-) Comissão do motorista',-s.comissao],['(-) Diárias do motorista',-s.diarias],['(=) Resultado após remuneração',s.resultado_apos_remuneracao]];
 return `<div class="two"><div class="card"><h3>Demonstrativo de Resultado da Viagem</h3><div class="list">${lines.map(([k,val])=>`<div class="row item"><span>${esc(k)}</span><b class="${n(val)<0?'money-neg':''}">${brl(val)}</b></div>`).join('')}</div><p class="help">A fórmula de lucro solicitada é exibida antes da comissão e das diárias. O resultado após remuneração é mostrado separadamente para transparência.</p></div>
 <div class="card"><h3>Acerto com o motorista</h3><div class="list">${[['Adiantamentos',s.adiantamentos],['Gastos pessoais justificados',s.gastos_pessoais],['Saldo dos adiantamentos',s.saldo_adiantamentos],['Comissão',s.comissao],['Diárias ('+s.dias+' dia(s))',s.diarias],['Saldo a pagar (+) / recuperar (-)',s.acerto_a_pagar],['KM rodados',n(s.km_rodado)>0?s.km_rodado:'N/D'],['Litros abastecidos',s.litros],['Consumo aparente km/L',s.consumo_kml??'N/D'],['Custo por km',s.custo_km==null?'N/D':brl(s.custo_km)],['Margem antes da remuneração',s.margem_percentual==null?'N/D':s.margem_percentual+'%']].map(([k,val])=>`<div class="row item"><span>${esc(k)}</span><b>${typeof val==='number'?(['Adiantamentos','Gastos pessoais justificados','Saldo dos adiantamentos','Comissão','Saldo a pagar (+) / recuperar (-)'].includes(k)||k.startsWith('Diárias')?brl(val):val.toLocaleString('pt-BR')):esc(val)}</b></div>`).join('')}</div><p class="help">Acerto = comissão + diárias − (adiantamentos − gastos pessoais justificados). Gastos pessoais são despesas operacionais neste modelo. O consumo com litros abastecidos é apenas indicativo e depende de tanques comparáveis no início e no fim.</p><button class="secondary" onclick="window.print()">Imprimir DRE</button></div></div>`}
function moneyInput(name,title,extra=''){return `<label>${title}<input type="number" inputmode="decimal" min="0" step="0.01" name="${name}" ${extra} required></label>`}
function addForm(type){if(!state.detail){toast('Abra a viagem antes de criar um lançamento.');return;}const {trip:v}=state.detail;if(v.status!=='Em Aberto')return;let body='';
 if(type==='despesas')body=`<label>Categoria<select name="categoria" required>${['Pedagio','Gastos_Pessoais_Motorista','Manutencao_Urgente','Chapa_Descarga','Outros','Combustivel'].map(x=>`<option>${x}</option>`).join('')}</select></label>${moneyInput('valor','Valor (R$)')}<label>Data<input name="data" type="datetime-local" value="${dtlocal()}" required></label><label class="full">Observação<textarea name="observacao"></textarea></label><label class="full">Comprovante (foto/PDF)<input type="file" name="arquivo" accept="image/*,.pdf"></label><div class="warning full">Se este gasto for um abastecimento, prefira a aba Abastecimentos para registrar litros, preço e quilometragem. Nunca duplique o mesmo cupom.</div>`;
 if(type==='abastecimentos')body=`<label>Posto<input name="posto_nome" required></label>${moneyInput('litros','Litros','step="0.001" min="0.001"')}${moneyInput('valor_por_litro','Valor por litro (R$)','step="0.0001" min="0.0001"')}<label><span>KM no abastecimento <small class="opcional">(opcional)</small></span><input type="number" inputmode="decimal" step="0.1" name="km_no_abastecimento" min="${n(v.km_inicial)}" placeholder="Pode deixar em branco"></label><label class="full">Foto do comprovante<input name="arquivo" type="file" accept="image/*,.pdf"></label>`;
 if(type==='receitas')body=`<label>Número do documento<input name="numero_nota" required></label><label>Chave de acesso (opcional)<input name="chave_acesso_nfe_cte" maxlength="44" inputmode="numeric" autocomplete="off"></label>${moneyInput('valor_frete_bruto','Valor do frete bruto (R$)')}${moneyInput('valor_impostos','Impostos incidentes (R$)')}<label>Peso (kg)<input name="peso_kg" type="number" inputmode="decimal" min="0" step="0.001"></label><label>Mercadoria<input name="descricao_mercadoria"></label>`;
 if(type==='adiantamentos')body=`${moneyInput('valor','Valor adiantado (R$)')}<label>Data<input type="datetime-local" name="data" value="${dtlocal()}" required></label><label>Pagamento<select name="forma_pagamento"><option>PIX</option><option>Dinheiro</option></select></label><label>Prestação<select name="status_prestacao_contas"><option>Pendente</option><option>Prestado</option><option>Conferido</option></select></label>`;
 showModal(`<h2>Novo registro • ${esc(type)}</h2><form id="record-form" class="form-grid">${body}<div class="full form-actions"><button class="primary">Salvar registro</button></div></form>`);
 $('#record-form').onsubmit=async e=>{e.preventDefault();const btn=e.currentTarget.querySelector('button[type=submit],button.primary');if(btn?.disabled)return;if(btn)btn.disabled=true;const f=formData(e.currentTarget);const file=e.currentTarget.querySelector('[name=arquivo]')?.files[0];let path=null;try{
 if(file)path=await upload(file,v.id);
 const base={viagem_id:v.id};let row;
 if(type==='despesas')row={...base,categoria:f.categoria,data:iso(f.data),valor:n(f.valor),observacao:f.observacao||null,comprovante_url:path,created_by:state.user.id};
 if(type==='abastecimentos')row={...base,posto_nome:f.posto_nome.trim(),litros:n(f.litros),valor_por_litro:n(f.valor_por_litro),km_no_abastecimento:f.km_no_abastecimento===''?n(v.km_inicial):n(f.km_no_abastecimento),foto_comprovante:path,created_by:state.user.id};
 if(type==='receitas')row={...base,tipo_documento:'Manual',numero_nota:f.numero_nota.trim(),chave_acesso_nfe_cte:f.chave_acesso_nfe_cte||null,valor_frete_bruto:n(f.valor_frete_bruto),valor_impostos:n(f.valor_impostos),peso_kg:f.peso_kg? n(f.peso_kg):null,descricao_mercadoria:f.descricao_mercadoria||null,revisado:true};
 if(type==='adiantamentos')row={...base,valor:n(f.valor),data:iso(f.data),forma_pagamento:f.forma_pagamento,status_prestacao_contas:f.status_prestacao_contas};
 await insert(({despesas:'despesas_viagem',abastecimentos:'abastecimentos',receitas:'receitas_frete',adiantamentos:'adiantamentos'})[type],row);closeModal();await detail(v.id)
 }catch(ex){if(btn)btn.disabled=false;if(path)state.db.storage.from('tms-comprovantes').remove([path]).catch(()=>{});error(ex)}};
}
function xmlValue(root,names){for(const name of names){const e=[...root.getElementsByTagName('*')].find(x=>x.localName===name);if(e?.textContent?.trim())return e.textContent.trim()}return ''}
function xmlChild(root,name){return [...root.getElementsByTagName('*')].find(x=>x.localName===name)}
function xmlDocInfo(raw){if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('XML com DTD/entidades não é aceito');const doc=new DOMParser().parseFromString(raw,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('XML inválido');
 const infN=xmlChild(doc,'infNFe'),infC=xmlChild(doc,'infCte');if(!infN&&!infC)throw Error('Somente NF-e ou CT-e suportados');const node=infN||infC,cte=!!infC;
 const ide=xmlChild(node,'ide'), emit=xmlChild(node,'emit'), dest=xmlChild(node,'dest')||xmlChild(node,'rem'), totals=xmlChild(node,cte?'vPrest':'ICMSTot')||node;
 let key=(node.getAttribute('Id')||'').replace(/^(NFe|CTe)/i,'');if(!/^\d{44}$/.test(key)){const p=xmlChild(doc,cte?'protCTe':'protNFe');key=xmlValue(p||doc,['chCTe','chNFe'])}if(!/^\d{44}$/.test(key))throw Error('Chave de acesso de 44 dígitos não encontrada');
 const brutoDoc=n(xmlValue(totals,cte?['vTPrest']:['vNF']));const cteTax=xmlValue(xmlChild(node,'ICMS')||node,['vICMS']);const tax=cte&&cteTax?n(cteTax):0;
 const carga=xmlChild(node,cte?'infCarga':'transp')||node;
 let peso=xmlValue(carga,cte?['qCarga']:['pesoB']);
 if(cte){const u=[...carga.getElementsByTagName('*')].find(x=>x.localName==='infQ'&&xmlValue(x,['cUnid'])==='01');if(u)peso=xmlValue(u,['qCarga'])||peso}
 const placas=[...node.getElementsByTagName('*')].filter(x=>x.localName==='placa').map(x=>x.textContent.trim().replace(/[^A-Z0-9]/gi,'').toUpperCase());
 return {tipo:cte?'CTe':'NFe',key,numero:xmlValue(ide,['nCT','nNF']),emitente:xmlValue(emit||node,['xNome']),destinatario:xmlValue(dest||node,['xNome']),documento:brutoDoc,frete:cte?brutoDoc:0,impostos:tax,peso:peso&&Number.isFinite(Number(peso))?Number(peso):null,mercadoria:xmlValue(carga,['proPred','xProd']),placas,raw};
}
function importXmlForm(){if(!state.detail){toast('Abra a viagem antes de importar XML.');return;}const v=state.detail.trip;showModal(`<h2>Importar XML DF-e</h2><p class="warning">XML não é consultado nem validado online na SEFAZ. NF-e representa mercadoria: seu valor total NÃO vira receita de frete. CT-e pode sugerir valor do serviço, sujeito à revisão obrigatória.</p><form id="xml-form" class="form-grid"><label class="full">XML NF-e ou CT-e (máx. 2 MB)<input name="xml" type="file" accept=".xml,application/xml,text/xml" required></label><div id="xml-preview" class="full"></div><div class="full form-actions"><button class="primary">Importar como pendente de revisão</button></div></form>`);
 let info=null;$('#xml-form [name=xml]').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2*1024*1024)throw Error('XML maior que 2 MB');info=xmlDocInfo(await file.text());$('#xml-preview').innerHTML=`<div class="item"><b>${info.tipo} ${esc(info.numero)} · ${esc(info.key)}</b><p>Emitente: ${esc(info.emitente)}<br>Destinatário: ${esc(info.destinatario)}<br>Valor documento: ${brl(info.documento)}<br>Frete sugerido: ${brl(info.frete)}<br>ICMS identificado: ${brl(info.impostos)}</p>${info.placas.length?`<p>Placas presentes: ${esc(info.placas.join(', '))}</p>`:''}<p class="help">Vinculando explicitamente à viagem ${esc(vehicle(v.veiculo_id)?.placa)}. O usuário deve confirmar vínculo e valor antes de fechar.</p></div>`}catch(ex){info=null;error(ex)}};
 $('#xml-form').onsubmit=async e=>{e.preventDefault();const btn=e.currentTarget.querySelector('button[type=submit],button.primary');if(btn?.disabled)return;if(btn)btn.disabled=true;try{if(!info)throw Error('Selecione um XML válido.');if(state.ctes.some(c=>c.chave_acesso===info.key))throw Error('Este CT-e já foi cadastrado no módulo CT-e. A receita já está vinculada ao DRE.');if(state.detail.r.some(r=>r.chave_acesso_nfe_cte===info.key))throw Error('Esta chave já existe nos fretes da viagem.');const row={viagem_id:v.id,chave_acesso_nfe_cte:info.key,numero_nota:info.numero,tipo_documento:info.tipo,valor_frete_bruto:info.frete,valor_impostos:Math.min(info.impostos,info.frete),peso_kg:info.peso,descricao_mercadoria:info.mercadoria||null,emitente:info.emitente||null,destinatario:info.destinatario||null,valor_documento:info.documento,xml_raw_data:info.raw,revisado:false};await insert('receitas_frete',row);closeModal();await detail(v.id)}catch(ex){if(btn)btn.disabled=false;error(ex)}};
}
function reviewForm(id){const v=state.detail.trip,x=state.detail.r.find(x=>x.id===id);if(!x)return;showModal(`<h2>Revisar receita ${esc(x.numero_nota||'')}</h2><p class="help">Confira o documento original, a placa/viagem, os impostos e o valor que realmente corresponde ao frete. Não presuma PIS/COFINS do XML.</p><form id="review-form" class="form-grid">${moneyInput('valor_frete_bruto','Frete bruto (R$)',`value="${n(x.valor_frete_bruto)}"`)}${moneyInput('valor_impostos','Total de impostos do frete (R$)',`value="${n(x.valor_impostos)}"`)}<label>Mercadoria<input name="descricao_mercadoria" value="${esc(x.descricao_mercadoria||'')}"></label><label>Documento<input disabled value="${esc(x.chave_acesso_nfe_cte||x.numero_nota)}"></label><div class="full form-actions"><button class="primary">Confirmar revisão</button></div></form>`);
 $('#review-form').onsubmit=async e=>{e.preventDefault();const f=formData(e.currentTarget);if(n(f.valor_impostos)>n(f.valor_frete_bruto)){toast('Impostos não podem superar o frete.');return}try{await update('receitas_frete',{valor_frete_bruto:n(f.valor_frete_bruto),valor_impostos:n(f.valor_impostos),descricao_mercadoria:f.descricao_mercadoria,revisado:true},id);closeModal();await detail(v.id)}catch(ex){error(ex)}};
}
function finalizeForm(){if(!state.detail?.summary){toast('Corrija o DRE antes de finalizar a viagem.');return;}const v=state.detail.trip;if(!gestor())return;showModal(`<h2>Fechamento da viagem</h2><p class="warning">Esta operação é definitiva: novos lançamentos e edições ficam bloqueados. Confirme todos os gastos, XML e abastecimentos antes de prosseguir.</p><form id="final-form" class="form-grid"><label><span>KM final <small class="opcional">(opcional)</small></span><input type="number" inputmode="decimal" min="${n(v.km_inicial)}" step="0.1" name="km_final" placeholder="Pode deixar em branco"><small class="dica">Sem o KM, o DRE mostra KM rodados, consumo e custo por km como N/D.</small></label><label>Data de chegada<input type="datetime-local" name="data_chegada" value="${dtlocal()}" required></label><label class="full">Confirmação<select name="confirm" required><option value="">Selecione...</option><option value="SIM">Conferi os lançamentos e desejo finalizar</option></select></label><div class="full form-actions"><button class="danger">Finalizar definitivamente</button></div></form>`);
 $('#final-form').onsubmit=async e=>{e.preventDefault();const f=formData(e.currentTarget);if(f.confirm!=='SIM')return;try{await rpc('finalizar_viagem',{p_viagem_id:v.id,p_km_final:f.km_final===''?n(v.km_inicial):n(f.km_final),p_data_chegada:iso(f.data_chegada)});closeModal();await refresh();state.tab='dre';await detail(v.id);toast('Viagem finalizada e DRE apurada.')}catch(ex){error(ex)}};
}
function gastos(){const open=state.trips.filter(x=>x.status==='Em Aberto');main.innerHTML=title('Lançamento rápido','Motorista: selecione sua viagem para registrar gastos e abastecimentos.')+
 `<div class="grid">${open.map(v=>`<div class="card"><div class="row"><b>${esc(vehicle(v.veiculo_id)?.placa||'Carreta')}</b>${statusTag(v.status)}</div><p>${esc(v.origens)} → ${esc(v.destinos)}</p><p class="mini">${esc(driver(v.funcionario_id)?.nome)}</p><div class="toolbar"><button class="primary" data-action="quick" data-type="despesas" data-id="${v.id}">+ Gasto</button><button class="secondary" data-action="quick" data-type="abastecimentos" data-id="${v.id}">+ Abastecimento</button></div></div>`).join('')||'<div class="card">Não há viagens em aberto para este usuário.</div>'}</div>`}
function fechamento(){main.innerHTML=title('Fechamento e DRE','CT-es por viagem, receitas e acertos. Origem e destino são individuais por CT-e.',gestor()&&state.trips.some(v=>v.status==='Em Aberto')?'<button class="primary" data-action="new-cte">+ Cadastrar CT-e</button>':'')+cteSection(null)+`<div class="section">${tripTable(state.trips)}</div>`}
// CT-e: cadastro manual, vinculado à viagem e à receita do DRE.
const cteFields=[
 ['identificacao','Identificação do documento',[
  ['serie','Série','text'],['modelo','Modelo','text'],['emissao','Data de emissão','datetime-local'],['cfop','CFOP','text'],['natureza','Natureza da prestação','text'],['modal','Modal','select:Rodoviário|Aéreo|Aquaviário|Ferroviário|Dutoviário|Multimodal'],['tipo_servico','Tipo de serviço','text'],['protocolo','Protocolo de autorização','text']]],
 ['participantes','Participantes',[
  ['emitente','Emitente (razão social)','text'],['emitente_doc','CNPJ/CPF emitente','text'],['remetente','Remetente','text'],['remetente_doc','CNPJ/CPF remetente','text'],['destinatario','Destinatário','text'],['destinatario_doc','CNPJ/CPF destinatário','text'],['tomador','Tomador do serviço','text'],['tomador_doc','CNPJ/CPF tomador','text'],['expedidor','Expedidor','text'],['recebedor','Recebedor','text']]],
 ['trajeto','Origem e destino deste CT-e',[
  ['origem_municipio','Município de origem','text'],['origem_uf','UF origem','text'],['origem_local','Local de coleta / endereço','text'],['destino_municipio','Município de destino','text'],['destino_uf','UF destino','text'],['destino_local','Local de entrega / endereço','text']]],
 ['carga','Carga e documentos vinculados',[
  ['produto','Produto predominante','text'],['peso','Peso (kg)','number'],['quantidade','Quantidade de carga','number'],['unidade','Unidade de medida','text'],['valor_carga','Valor da carga (R$)','number'],['notas','NF-es vinculadas (números/chaves)','textarea'],['observacoes','Observações','textarea']]],
 ['financeiro','Componentes do frete e tributos',[
  ['pedagio','Pedágio (R$)','number'],['outros_componentes','Outros componentes (R$)','number'],['base_icms','Base de cálculo ICMS (R$)','number'],['aliquota_icms','Alíquota ICMS (%)','number'],['icms','ICMS destacado (R$)','number'],['situacao_tributaria','CST / situação tributária','text']]]
];
function cteField([key,label,type]){let required=['origem_municipio','origem_uf','destino_municipio','destino_uf'].includes(key)?' required':'';let control=type==='textarea'?`<textarea name="${key}" rows="2"></textarea>`:type.startsWith('select:')?`<select name="${key}">${type.slice(7).split('|').map(v=>`<option>${esc(v)}</option>`).join('')}</select>`:`<input name="${key}" type="${type}" ${type==='number'?'min="0" step="any"':''} ${key.endsWith('_uf')?'maxlength="2" pattern="[A-Za-z]{2}"':''}${required}>`;return `<label>${esc(label)}${control}</label>`}
function cteRoute(c){let d=c.dados||{};return `${esc(d.origem_municipio||'—')}/${esc(d.origem_uf||'—')} → ${esc(d.destino_municipio||'—')}/${esc(d.destino_uf||'—')}`}
const cteApagavel=c=>gestor()&&!!state.trips.find(v=>v.id===c.viagem_id);
async function cteExcluir(ids){
 const lista=ids.map(id=>state.ctes.find(c=>c.id===id)).filter(Boolean);if(!lista.length)return toast('Nenhum CT-e selecionado.');
 const nomes=lista.map(c=>'nº '+c.numero).join(', ');
 const fin=lista.some(c=>state.trips.find(v=>v.id===c.viagem_id)?.status!=='Em Aberto');
 if(!confirm(`Excluir ${lista.length>1?lista.length+' CT-es':'o CT-e'} ${nomes}?\n\nA receita de frete ${lista.length>1?'deles':'dele'} no DRE também será apagada.${fin?'\n\nAtenção: há viagem já finalizada, o DRE dela vai mudar.':''}\nIsso não pode ser desfeito.`))return;
 const sem=[],falhas=[];let ok=0;
 for(const c of lista){try{const r=await rpc('tms_excluir_cte',{p_cte:c.id});ok++;(r?.arquivos_sem_uso||[]).forEach(a=>sem.push(a))}catch(ex){falhas.push('nº '+c.numero+': '+(ex.message||ex))}}
 if(sem.length){const {error:e}=await state.db.storage.from('tms-cte').remove(sem);if(e)console.warn('Arquivo do CT-e não apagado',e)}
 if(modal.open)closeModal();await refresh();if(state.page==='fechamento')fechamento();else if(lista[0])await detail(lista[0].viagem_id);
 if(falhas.length){const m=falhas.join('\n');if(/car_excluir|function|schema cache/i.test(m))toast('Falta rodar a atualização 007_excluir_cte.sql no Supabase.');else toast('Não excluído: '+m)}
 else toast(ok>1?ok+' CT-es excluídos, com as receitas no DRE.':'CT-e excluído, com a receita no DRE.');
}
async function cteSefaz(id,btn){
 const c=state.ctes.find(x=>x.id===id);if(!c)return;const d=c.dados||{};
 const nfs=[...new Set([...(Array.isArray(d.nf)?d.nf.map(x=>x.chave):[]),...String(d.notas||'').split(/\s+/)].filter(k=>/^\d{44}$/.test(k)&&k.slice(20,22)==='55'))];
 if(btn){btn.disabled=true;btn.textContent='Verificando na SEFAZ…'}
 const r=await sefazConsultar(nfs,[c.chave_acesso],true);
 if(!r.configurado){if(btn){btn.disabled=false;btn.textContent='Verificar na SEFAZ agora'}return toast('SEFAZ não verificada: '+(r.erro||''))}
 const sefaz={consultado_em:r.consultado_em,cte:r.cte?.[c.chave_acesso]||null,nfe:Object.fromEntries(nfs.map(k=>[k,r.nfe?.[k]||null]))};
 const {error:e}=await state.db.from(TAB.tms_ctes).update({dados:{...d,sefaz}}).eq('id',id);if(e)toast('Consultado, mas não salvou: '+e.message);
 c.dados={...d,sefaz};await refresh();cteView(id);
 const pz=szProblemas(r,c.chave_acesso,nfs);toast(pz.length?'⚠ '+pz.join(' · '):'Verificado na SEFAZ.');
}
async function viagemExcluir(id){
 const v=state.trips.find(x=>x.id===id);if(!v)return toast('Viagem não encontrada.');
 const nome=`${vehicle(v.veiculo_id)?.placa||'Carreta'} — ${v.origens} → ${v.destinos}`,qtd=state.ctes.filter(c=>c.viagem_id===id).length;
 if(!confirm(`Excluir a viagem ${nome} (${v.status})?\n\nSerão apagados junto: ${qtd} CT-e(s), fretes, despesas, abastecimentos e adiantamentos dela.${v.status==='Em Aberto'?' A carreta volta a ficar disponível.':''}\nIsso não pode ser desfeito.`))return;
 const placa=(vehicle(v.veiculo_id)?.placa||'').toUpperCase();
 if(placa&&(prompt(`Para confirmar, digite a placa ${placa}:`)||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'')!==placa.replace(/[^A-Z0-9]/g,''))return toast('Exclusão cancelada: a placa não confere.');
 const nfArq=state.ctes.filter(c=>c.viagem_id===id).flatMap(c=>Array.isArray(c.dados?.nf)?c.dados.nf.map(x=>x.arquivo):[]).filter(Boolean);
 try{const r=await rpc('tms_excluir_viagem',{p_viagem:id});const arq=[...new Set([...(r?.arquivos_sem_uso||[]),...nfArq])];
  if(arq.length){const {error:e}=await state.db.storage.from('tms-cte').remove(arq);if(e)console.warn('Arquivo do CT-e não apagado',e)}
  state.selected=null;state.detail=null;if(modal.open)closeModal();await refresh();
  if(state.page==='fechamento')fechamento();else goto('viagens');toast('Viagem excluída, com tudo o que era dela.')}
 catch(ex){const m=ex.message||String(ex);toast(/car_excluir|function|schema cache/i.test(m)?'Falta rodar a atualização 007_excluir_cte.sql no Supabase.':'Não excluída: '+m)}
}
function cteSection(tripId){let rows=state.ctes.filter(c=>!tripId||c.viagem_id===tripId);let v=tripId?state.trips.find(v=>v.id===tripId):null;let canAdd=gestor()&&(tripId?v?.status==='Em Aberto':state.trips.some(x=>x.status==='Em Aberto'));return `<div class="card cte-section"><div class="row"><h3>CT-es cadastrados (${rows.length})</h3>${canAdd?`<button class="primary" data-action="new-cte" ${tripId?`data-trip="${esc(tripId)}"`:''}>+ Novo CT-e</button>`:''}</div><p class="help">Os valores vinculados ao DRE são lançados uma única vez, na receita de frete de cada CT-e.</p>${canAdd?`<label class="cte-drop cte-drop-page" data-cte-drop ${tripId?`data-trip="${esc(tripId)}"`:''}><b>📄 Anexar CT-e para o sistema ler</b><span>Arraste aqui o PDF (pode ter vários CT-es), a foto ou o XML, ou clique para escolher. Os dados são identificados e preenchidos sozinhos para você conferir e salvar.</span><input type="file" data-cte-file accept="application/pdf,.pdf,image/*,.xml,application/xml,text/xml" hidden></label>`:''}${rows.some(cteApagavel)?`<div class="cte-sel-bar"><label><input type="checkbox" data-cte-all> Selecionar todos</label><button type="button" class="danger outline" data-action="cte-del-sel" disabled>Excluir selecionados</button></div>`:''}<div class="cte-list">${rows.map(c=>`<article class="item cte-card"><div class="row">${cteApagavel(c)?`<input type="checkbox" class="cte-sel" data-cte-sel="${esc(c.id)}" title="Selecionar para excluir">`:''}<div class="cte-card-main"><b>CT-e nº ${esc(c.numero)} — Série ${esc(c.dados?.serie||'—')}</b><p>${cteRoute(c)}</p><p class="mini">Frete ${brl(c.valor_frete_bruto)} • Emissão ${esc(c.dados?.emissao?new Date(c.dados.emissao).toLocaleDateString('pt-BR'):'—')} • Viagem ${esc(vehicle(state.trips.find(v=>v.id===c.viagem_id)?.veiculo_id)?.placa||'—')}</p></div><div class="cte-card-acoes"><button class="outline" data-action="view-cte" data-id="${esc(c.id)}">Visualizar CT-e</button>${cteApagavel(c)?`<button class="danger outline" data-action="cte-del" data-id="${esc(c.id)}">Excluir</button>`:''}</div></div><div class="cte-key"><small>Chave de acesso: <code>${esc(c.chave_acesso)}</code></small><button class="outline" data-action="cte-copy" data-key="${esc(c.chave_acesso)}">Copiar chave</button></div></article>`).join('')||'<div class="empty">Nenhum CT-e cadastrado.</div>'}</div></div>`}
function cteForm(tripId='',arquivo=null){
 if(!gestor())return toast('Somente gestor pode cadastrar CT-es.');
 const trips=state.trips.filter(v=>v.status==='Em Aberto');if(!trips.length)return toast('Cadastre ou abra uma viagem primeiro.');
 const sel=tripId&&trips.some(v=>v.id===tripId)?tripId:trips[0].id;
 const basic=`<label>Viagem vinculada<select name="viagem_id" required>${trips.map(v=>`<option value="${esc(v.id)}" ${v.id===sel?'selected':''}>${esc(vehicle(v.veiculo_id)?.placa||'Carreta')} — ${esc(v.origens)} → ${esc(v.destinos)}</option>`).join('')}</select></label><label>Número do CT-e<input name="numero" required maxlength="30"></label><label class="full">Chave de acesso (44 dígitos)<input name="chave_acesso" inputmode="numeric" pattern="[0-9]{44}" minlength="44" maxlength="44" required placeholder="Somente números"></label><label>Valor bruto do frete (R$)<input name="valor_frete_bruto" type="number" min="0" step="0.01" required></label><label>Impostos considerados no DRE (R$)<input name="valor_impostos" type="number" min="0" step="0.01" value="0" required></label>`;
 const sections=cteFields.map(([key,title,fields])=>`<fieldset class="full cte-fieldset"><legend>${esc(title)}</legend><div class="form-grid">${fields.map(cteField).join('')}</div></fieldset>`).join('');
 const leitor=`<div class="full cte-leitor"><label class="cte-drop" id="cte-drop"><b>📄 Ler o CT-e por PDF, foto ou XML</b><span>Escolha o arquivo ou arraste aqui: os campos são preenchidos sozinhos para você conferir.</span><input type="file" id="cte-ler" accept="application/pdf,.pdf,image/*,.xml,application/xml,text/xml" hidden></label><div id="cte-ler-status" class="cte-ler-status" hidden></div><div id="cte-ler-prev" class="cte-ler-prev" hidden></div></div>`;
 showModal(`<h2>Cadastrar CT-e</h2><p class="help">Anexe o DACTE (PDF ou foto) ou o XML: o sistema identifica chave, número, participantes, rota, carga e valores e deixa tudo registrado. Confira os campos marcados em amarelo antes de salvar. Cada CT-e pode ter origem e destino diferentes da rota geral da viagem; o lançamento financeiro é criado uma única vez.</p><form id="cte-form" class="form-grid">${leitor}${basic}${sections}<fieldset class="full cte-fieldset"><legend>Arquivos do documento</legend><div class="form-grid"><label>DACTE / CT-e em PDF ou foto (obrigatório)<input type="file" name="pdf" accept=".pdf,application/pdf,image/jpeg,image/png,image/webp" required></label><label>XML do CT-e (opcional)<input type="file" name="xml" accept=".xml,application/xml,text/xml"></label></div></fieldset><div class="full form-actions"><button class="primary" type="submit">Salvar CT-e e anexos</button></div></form>`);
 const ler=cteLeitorBind(sel);if(arquivo&&ler)ler(arquivo);
 $('#cte-form').onsubmit=async e=>{e.preventDefault();let form=e.currentTarget,submit=form.querySelector('[type=submit]');submit.disabled=true;let uploaded=[];try{
 const f=formData(form);let key=String(f.chave_acesso).replace(/\s/g,'');if(!/^\d{44}$/.test(key))throw Error('A chave precisa conter exatamente 44 dígitos.');
 const bruto=Number(f.valor_frete_bruto),tax=Number(f.valor_impostos);if(!Number.isFinite(bruto)||bruto<0||!Number.isFinite(tax)||tax<0||tax>bruto)throw Error('Confira os valores de frete e impostos.');
 if(state.ctes.some(x=>x.chave_acesso===key))throw Error('Essa chave de acesso já está cadastrada.');
 const pdf=form.elements.pdf.files[0],xml=form.elements.xml.files[0];const docImg=pdf&&/^image\/(jpeg|png|webp)$/.test(pdf.type);if(!pdf||pdf.size>15*1024*1024||pdf.size<1||!(docImg||(/\.pdf$/i.test(pdf.name)&&(!pdf.type||pdf.type==='application/pdf'))))throw Error('Anexe o DACTE em PDF ou foto (JPG/PNG/WEBP) de até 15 MB.');
 if(xml&&(xml.size>5*1024*1024||xml.size<1||!(/\.xml$/i.test(xml.name))))throw Error('XML deve ter até 5 MB.');
 // Upload precede o registro: caso falhe a gravação, os arquivos novos são removidos.
 const put=async(file,type)=>{const path=`${f.viagem_id}/${crypto.randomUUID()}.${type}`;const {error:e}=await state.db.storage.from('tms-cte').upload(path,file,{upsert:false,contentType:type==='pdf'?'application/pdf':'application/xml'});if(e)throw e;uploaded.push(path);return path};
 // Foto vira PDF (o cadastro do CT-e no banco aceita documento em PDF).
 const pdf_path=await put(docImg?await fotoParaPdf(pdf):pdf,'pdf'),xml_path=xml?await put(xml,'xml'):null;
 const dados={};for(const [section,_,fields] of cteFields)for(const [field,,type] of fields)dados[field]=f[field]||'';
 if(form.dataset.leitura)dados.leitura=form.dataset.leitura;if(form.dataset.pagina)dados.pagina=form.dataset.pagina;dados.documento_tipo=docImg?'foto':'pdf';
 const payload={viagem_id:f.viagem_id,numero:String(f.numero).trim(),chave_acesso:key,valor_frete_bruto:bruto,valor_impostos:tax,pdf_path,xml_path,dados};
 await rpc('tms_registrar_cte',{p_registro:payload});uploaded=[];closeModal();await refresh();if(state.page==='fechamento')fechamento();else await detail(f.viagem_id);toast('CT-e cadastrado com documento e receita vinculada.');
 }catch(ex){if(uploaded.length){const {error:cleanupError}=await state.db.storage.from('tms-cte').remove(uploaded);if(cleanupError)console.warn('Falha ao remover upload temporário',cleanupError)}error(ex)}finally{submit.disabled=false}};
}
/* Leitura automática do CT-e (cte-leitor.js): preenche o formulário para conferência. */
function cteLeitorBind(){
 const form=$('#cte-form'),inp=$('#cte-ler'),drop=$('#cte-drop'),st=$('#cte-ler-status'),prev=$('#cte-ler-prev');if(!form||!inp)return;
 let url=null;
 const status=(html,cls='')=>{st.hidden=false;st.className='cte-ler-status '+cls;st.innerHTML=html};
 const setFile=(name,file)=>{try{const dt=new DataTransfer();dt.items.add(file);form.elements[name].files=dt.files;form.elements[name].classList.add('lido')}catch(e){console.warn(e)}};
 const fill=(name,val)=>{const el=form.elements[name];if(!el||val==null||val==='')return false;const v=String(val);
  if(el.value&&el.value!=='0'&&!el.classList.contains('lido')&&el.value!==v)return false; // não apaga o que o gestor já digitou
  if(el.tagName==='SELECT'){const o=[...el.options].find(o=>o.value===v||o.text===v);if(!o)return false;el.value=o.value}
  else if(el.type==='datetime-local'){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v))return false;el.value=v.slice(0,16)}
  else if(el.type==='number'){const x=Number(v);if(!Number.isFinite(x))return false;el.value=String(x)}
  else el.value=name.endsWith('_uf')?v.toUpperCase().slice(0,2):v;
  el.classList.add('lido');el.title='Preenchido pela leitura do documento: confira';return true};
 form.addEventListener('input',e=>{if(e.target.classList?.contains('lido')){e.target.classList.remove('lido');e.target.classList.add('conferido')}});
 const handle=async file=>{if(!file)return;if(!window.CteLeitor)return toast('O leitor de CT-e não carregou. Atualize a página.');
  if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(file);
  prev.hidden=false;prev.innerHTML=/^image\//.test(file.type)?`<img src="${url}" alt="CT-e anexado">`:/pdf/i.test(file.type)||/\.pdf$/i.test(file.name)?`<iframe src="${url}#toolbar=0" title="CT-e anexado"></iframe>`:`<div class="mini">XML: ${esc(file.name)}</div>`;
  status('⏳ Lendo o documento…');
  try{
   const r=await CteLeitor.lerArquivo(file,{progresso:(p,t)=>status('⏳ '+esc(t||('Lendo… '+p+'%')))});
   if(r.arquivo==='xml')setFile('xml',file);else setFile('pdf',file);
   lastRead={r,file};
   if(r.documentos&&r.documentos.length>1)return listarDocs(r);
   aplicar(r,r.campos,r.paginas);
  }catch(ex){status('⚠ '+esc(ex.message||String(ex)),'warn');if(!/xml/i.test(file.type)&&!/\.xml$/i.test(file.name)&&/^(image\/|application\/pdf)/.test(file.type))setFile('pdf',file)}
 };
 let lastRead=null;
 const labels={chave_acesso:'Chave',numero:'Número',valor_frete_bruto:'Frete',valor_impostos:'Impostos (ICMS)'};cteFields.forEach(([,,fs])=>fs.forEach(([k,l])=>labels[k]=l));
 const OBRIG=['chave_acesso','numero','valor_frete_bruto','origem_municipio','origem_uf','destino_municipio','destino_uf'];
 const cadastrado=ch=>ch&&state.ctes.some(x=>x.chave_acesso===ch);
 const rota=c=>`${c.origem_municipio||'?'}/${c.origem_uf||'?'} → ${c.destino_municipio||'?'}/${c.destino_uf||'?'}`;
 // Vários CT-es no mesmo PDF (um por página): escolher um ou cadastrar todos de uma vez.
 const listarDocs=r=>{
  const docs=r.documentos,novos=docs.filter(d=>!cadastrado(d.campos.chave_acesso)),prontos=novos.filter(d=>OBRIG.every(k=>d.campos[k]));
  status(`<b>Este PDF tem ${docs.length} CT-es.</b> Escolha um para conferir ou cadastre todos nesta viagem.
   <div class="cte-multi">${docs.map((d,i)=>{const c=d.campos,dup=cadastrado(c.chave_acesso),falta=OBRIG.filter(k=>!c[k]);return `<div class="cte-multi-item${dup?' dup':''}"><div><b>CT-e ${esc(c.numero||'?')}</b> · pág. ${esc(d.paginas.join(', '))} · ${esc(rota(c))}<br><small>Frete ${brl(n(c.valor_frete_bruto))} · ICMS ${brl(n(c.icms))} · ${esc(c.destinatario||'')} ${dup?'· <b>já cadastrado</b>':falta.length?'· falta: '+esc(falta.map(k=>labels[k]).join(', ')):''}</small></div><button type="button" class="outline" data-doc="${i}">Conferir este</button></div>`}).join('')}</div>
   ${prontos.length?`<div class="form-actions"><button type="button" class="primary" id="cte-todos">Cadastrar ${prontos.length} CT-e(s) nesta viagem</button></div>`:''}
   <div class="mini">Todos usam o mesmo PDF como documento (cada um guarda a sua página). Impostos do DRE = ICMS de cada CT-e. Cadastrados ou incompletos ficam de fora.</div>`,'ok');
  st.querySelectorAll('[data-doc]').forEach(b=>b.onclick=()=>{const d=docs[Number(b.dataset.doc)];aplicar(r,d.campos,d.paginas,true)});
  const all=st.querySelector('#cte-todos');if(all)all.onclick=()=>cadastrarTodos(r,prontos,all);
 };
 const aplicar=(r,c,paginas,limpar)=>{
   if(limpar)form.querySelectorAll('.lido:not([type=file]),.conferido:not([type=file])').forEach(el=>{el.value=el.name==='valor_impostos'?'0':'';el.classList.remove('lido','conferido')});
   const ok=[];
   for(const [k,v] of Object.entries(c))if(fill(k,v))ok.push(labels[k]||k);
   form.dataset.pagina=paginas&&paginas.length?paginas.join(','):'';
   const chave=c.chave_acesso,dup=cadastrado(chave);
   form.dataset.leitura=`Lido de ${r.fonte}${paginas&&r.documentos?.length>1?' (página '+paginas.join(', ')+')':''} em ${new Date().toLocaleString('pt-BR')}`;
   const falta=OBRIG.filter(k=>!form.elements[k]?.value).map(k=>labels[k]||k);
   status(`${r.documentos?.length>1?'<button type="button" class="outline" id="cte-voltar-lista">← Outros CT-es deste PDF</button> ':''}<b>${esc(r.fonte)}: ${ok.length} campo(s) identificado(s)</b>${chave?` · chave ${CteLeitor.dvOk(chave)?'<span class="ok">✓ dígito verificador conferido</span>':''}`:''}
    ${dup?'<div class="erro">⚠ Esta chave de acesso já está cadastrada.</div>':''}
    ${falta.length?`<div class="falta">Faltam: ${esc(falta.join(', '))}</div>`:''}
    ${r.avisos?.length?`<ul>${r.avisos.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>`:''}
    <div class="mini">Campos em amarelo vieram do documento${r.confianca==='baixa'?' (leitura de foto: confira com atenção)':''}. Ao editar, a marca some.</div>`,dup?'warn':'ok');
   const v=st.querySelector('#cte-voltar-lista');if(v)v.onclick=()=>listarDocs(r);
   form.querySelector('.lido:not([type=file])')?.scrollIntoView({block:'nearest'});
 };
 const cadastrarTodos=async(r,docs,btn)=>{
  const viagem=form.elements.viagem_id?.value,file=lastRead?.file;if(!viagem||!file)return toast('Escolha a viagem e o arquivo.');
  if(!confirm(`Cadastrar ${docs.length} CT-e(s) na viagem selecionada, com os dados lidos do PDF?\nConfira depois em “Visualizar CT-e”.`))return;
  btn.disabled=true;let path=null,okN=0;const erros=[];
  try{
   path=`${viagem}/${crypto.randomUUID()}.pdf`;
   const {error:e}=await state.db.storage.from('tms-cte').upload(path,file,{upsert:false,contentType:'application/pdf'});if(e)throw e;
   for(const d of docs){
    const c=d.campos;try{
     if(cadastrado(c.chave_acesso))continue;
     const bruto=n(c.valor_frete_bruto),tax=Math.min(n(c.valor_impostos||c.icms),bruto);
     const dados={};for(const [,,fields] of cteFields)for(const [k] of fields)dados[k]=c[k]!=null?String(c[k]):'';
     if(dados.modal==='')dados.modal='Rodoviário';
     dados.leitura=`Lido de ${r.fonte} (página ${d.paginas.join(', ')}) em ${new Date().toLocaleString('pt-BR')} · cadastro em lote`;dados.pagina=d.paginas.join(',');dados.documento_tipo='pdf';
     await rpc('tms_registrar_cte',{p_registro:{viagem_id:viagem,numero:String(c.numero),chave_acesso:c.chave_acesso,valor_frete_bruto:bruto,valor_impostos:tax,pdf_path:path,xml_path:null,dados}});
     okN++;state.ctes.push({chave_acesso:c.chave_acesso});
     status(`⏳ Cadastrando… ${okN}/${docs.length}`);
    }catch(ex){erros.push(`CT-e ${c.numero}: ${ex.message||ex}`)}
   }
   if(!okN&&path){await state.db.storage.from('tms-cte').remove([path]);}
   await refresh();closeModal();if(state.page==='fechamento')fechamento();else await detail(viagem);
   toast(`${okN} CT-e(s) cadastrado(s) com receita vinculada ao DRE.${erros.length?' Não cadastrados: '+erros.join(' · '):''}`);
  }catch(ex){error(ex);btn.disabled=false}
 };
 inp.onchange=e=>handle(e.target.files[0]);
 drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over')});
 drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
 drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');handle(e.dataTransfer.files[0])});
 return handle;
}
function cteView(id){const c=state.ctes.find(x=>x.id===id);if(!c)return toast('CT-e não encontrado.');let d=c.dados||{};let sections=cteFields.map(([_,title,fields])=>`<section class="cte-view-group"><h3>${esc(title)}</h3><div class="cte-view-grid">${fields.map(([k,label])=>`<div><small>${esc(label)}</small><p>${esc(d[k]||'—')}</p></div>`).join('')}</div></section>`).join('');
 showModal(`<div class="cte-view"><h2>CT-e nº ${esc(c.numero)}</h2><p class="help">${d.leitura?esc(d.leitura)+' · conferido pelo gestor':'Cadastro manual'} — os dados não foram validados na SEFAZ.</p><div class="cte-view-group"><h3>Identificação e DRE</h3><div class="cte-view-grid"><div><small>Chave de acesso</small><p class="cte-break">${esc(c.chave_acesso)}</p></div><div><small>Viagem</small><p>${esc(vehicle(state.trips.find(v=>v.id===c.viagem_id)?.veiculo_id)?.placa||'—')}</p></div><div><small>Frete bruto</small><p>${brl(c.valor_frete_bruto)}</p></div><div><small>Impostos no DRE</small><p>${brl(c.valor_impostos)}</p></div><div><small>Receita vinculada</small><p>${esc(c.receita_id||'—')}</p></div><div><small>Cadastrado em</small><p>${fdate(c.created_at)}</p></div></div></div>${sections}<div class="cte-view-group"><h3>Situação na SEFAZ</h3>${d.sefaz?`${szLinha({configurado:true,cte:{[c.chave_acesso]:d.sefaz.cte},nfe:d.sefaz.nfe||{}},c.chave_acesso,Object.keys(d.sefaz.nfe||{}))}<p class="mini">Consultado em ${esc(new Date(d.sefaz.consultado_em).toLocaleString('pt-BR'))}</p>`:'<p class="mini">Ainda não verificado.</p>'}${gestor()?`<button class="outline" data-action="cte-sefaz" data-id="${esc(c.id)}">Verificar na SEFAZ agora</button>`:''}</div>${Array.isArray(d.nf)&&d.nf.length?`<div class="cte-view-group"><h3>Nota(s) fiscal(is) da carga</h3><div class="list">${d.nf.map(x=>`<div class="item row"><div><b>NF ${esc(x.numero)}</b>${x.valor?' · '+brl(n(x.valor)):''}${x.emitente?' · '+esc(x.emitente):''}<br><small>Chave: <code>${esc(x.chave)}</code></small></div>${x.arquivo?`<button class="outline" data-action="cte-file" data-path="${esc(x.arquivo)}">Abrir nota</button>`:''}</div>`).join('')}</div></div>`:''}<div class="cte-view-group"><h3>Documentos anexados</h3><div class="toolbar"><button class="primary" data-action="cte-file" data-path="${esc(c.pdf_path)}">${d.documento_tipo==='foto'?'Abrir foto do CT-e (PDF)':'Abrir PDF do CT-e'+(d.pagina?' (página '+esc(d.pagina)+')':'')}</button>${c.xml_path?`<button class="outline" data-action="cte-file" data-path="${esc(c.xml_path)}">Abrir XML</button>`:''}<button class="outline" data-action="cte-copy" data-key="${esc(c.chave_acesso)}">Copiar chave</button>${cteApagavel(c)?`<button class="danger outline" data-action="cte-del" data-id="${esc(c.id)}">Excluir CT-e</button>`:''}</div></div></div>`);
}
let jspdfCarregado=null;
function carregarJsPdf(){if(window.jspdf?.jsPDF)return Promise.resolve(window.jspdf.jsPDF);return jspdfCarregado||=new Promise((res,rej)=>{const sc=document.createElement('script');sc.src='../../vendor/jspdf.umd.min.js';sc.onload=()=>res(window.jspdf.jsPDF);sc.onerror=()=>{jspdfCarregado=null;rej(Error('Não foi possível preparar o PDF da foto.'))};document.head.appendChild(sc)})}
async function fotoParaPdf(file){
 const J=await carregarJsPdf(),bmp=await createImageBitmap(file),k=Math.min(1,2400/Math.max(bmp.width,bmp.height)),w=Math.round(bmp.width*k),h=Math.round(bmp.height*k);
 const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(bmp,0,0,w,h);bmp.close?.();
 const doc=new J({unit:'px',format:[w,h],orientation:w>h?'landscape':'portrait',hotfixes:['px_scaling']});doc.addImage(c.toDataURL('image/jpeg',.88),'JPEG',0,0,w,h);
 return new File([doc.output('blob')],(file.name||'cte').replace(/\.[^.]+$/,'')+'.pdf',{type:'application/pdf'});
}
async function cteOpenFile(path){if(!path)return;const {data,error:e}=await state.db.storage.from('tms-cte').createSignedUrl(path,120);if(e)throw e;window.open(data.signedUrl,'_blank','noopener,noreferrer')}

// ===== MOTORISTA V1.2 | integrado ao TMS existente =====
function configureMotoristaNav(){
 const side=$('.sidebar'), mobile=$('.mobile-nav');
 if(!side.querySelector('[data-page="motorista"]')){
  const home=document.createElement('button');home.dataset.page='motorista';home.textContent='🚛 Minha Viagem';home.className='driver-only';side.insertBefore(home,side.firstChild);
  const hist=document.createElement('button');hist.dataset.page='motorista-historico';hist.textContent='📋 Meu Histórico';hist.className='driver-only';side.insertBefore(hist,home.nextSibling);
 }
 if(!mobile.querySelector('[data-page="motorista"]')){
  mobile.insertAdjacentHTML('afterbegin','<button class="driver-only" data-page="motorista">Minha viagem</button><button class="driver-only" data-page="motorista-historico">Histórico</button>');
 }
 for(const b of document.querySelectorAll('.sidebar [data-page],.mobile-nav [data-page]')){
  const driverPage=['motorista','motorista-historico'].includes(b.dataset.page);
  b.hidden=gestor()?driverPage:!driverPage;
  b.style.display=b.hidden?'none':'';
 }
}
function minhaViagem(id){return state.trips.find(v=>v.id===id&&v.funcionario_id===state.profile?.funcionario_id)}
function motoristaHome(){
 const abertas=state.trips.filter(v=>v.status==='Em Aberto');
 const ultimas=state.trips.filter(v=>v.status!=='Em Aberto');
 const nome=state.drivers.find(d=>d.id===state.profile.funcionario_id)?.nome || 'Motorista';
 main.innerHTML=title('Minha Viagem',`Bem-vindo, ${nome}. Acompanhe sua rota e seus lançamentos.`)+
 (abertas.length?abertas.map(v=>`<article class="card mt-hero"><div class="row"><strong>VIAGEM EM ANDAMENTO</strong>${statusTag(v.status)}</div><h3>${esc(v.origens)} → ${esc(v.destinos)}</h3><div class="mt-metrics"><div><small>Veículo</small><b>${esc(vehicle(v.veiculo_id)?.placa||'—')}</b></div><div><small>Saída</small><b>${fdate(v.data_saida)}</b></div><div><small>KM inicial</small><b>${n(v.km_inicial).toLocaleString('pt-BR')}</b></div></div><div class="mt-actions"><button class="primary" data-action="motorista-trip" data-id="${esc(v.id)}">Abrir minha viagem</button><button class="secondary" data-action="motorista-add" data-type="despesas" data-id="${esc(v.id)}">+ Gasto</button><button class="secondary" data-action="motorista-add" data-type="abastecimentos" data-id="${esc(v.id)}">+ Abastecimento</button></div></article>`).join(''):'<div class="card empty">Nenhuma viagem em aberto para seu cadastro. Quando o gestor abrir uma viagem para você, ela aparecerá aqui.</div>')+
 (ultimas.length?`<div class="section card"><div class="row"><h3>Viagens anteriores</h3><button class="outline" data-action="navigate" data-target="motorista-historico">Ver histórico</button></div>${motoristaHistoricoHTML(ultimas.slice(0,3))}</div>`:'');
}
function motoristaHistoricoHTML(rows){return `<div class="mt-list">${rows.map(v=>`<div class="item mt-list-item"><div><b>${esc(v.origens)} → ${esc(v.destinos)}</b><p class="mini">${esc(vehicle(v.veiculo_id)?.placa||'Carreta')} • ${fdate(v.data_saida)} • ${esc(v.status)}</p></div><button class="outline" data-action="motorista-trip" data-id="${esc(v.id)}">Consultar</button></div>`).join('')}</div>`}
function motoristaHistorico(){const rows=state.trips.filter(v=>v.status!=='Em Aberto');main.innerHTML=title('Meu Histórico','Consulte seus percursos encerrados e respectivos documentos.')+(rows.length?`<div class="card">${motoristaHistoricoHTML(rows)}</div>`:'<div class="card empty">Nenhuma viagem finalizada.</div>')}
async function motoristaTrip(id){
 const v=minhaViagem(id);if(!v){toast('Viagem não disponível para este motorista.');return goto('motorista')}
 state.motoristaSelected=id;
 main.innerHTML=title('Minha Viagem','Carregando gastos, abastecimentos e CT-es...');
 try{
  const [d,a]=await Promise.all([
   query('despesas_viagem','*',q=>q.eq('viagem_id',id).order('data',{ascending:false})),
   query('abastecimentos','*',q=>q.eq('viagem_id',id).order('created_at',{ascending:false}))
  ]);
  if(!minhaViagem(id))throw Error('Acesso à viagem não autorizado.');
  state.driverDetail={trip:v,d,a,ctes:state.ctes.filter(c=>c.viagem_id===id)};
  motoristaRenderDetail();
 }catch(ex){state.driverDetail=null;error(ex);main.innerHTML=title('Minha Viagem','Falha ao carregar os registros.',`<button class="secondary" data-action="navigate" data-target="motorista">← Voltar</button><button class="outline" data-action="motorista-trip" data-id="${esc(id)}">Tentar novamente</button>`)+`<div class="warning">${esc(ex?.message||String(ex))}</div>`}
}
function motoristaRenderDetail(){
 const det=state.driverDetail;if(!det)return;const {trip:v,d,a,ctes}=det,open=v.status==='Em Aberto';
 const totalGastos=d.reduce((s,x)=>s+n(x.valor),0),totalAbast=a.reduce((s,x)=>s+n(x.valor_total),0);
 main.innerHTML=title('Minha Viagem',`${esc(vehicle(v.veiculo_id)?.placa||'Carreta')} • ${v.origens} → ${v.destinos}`,`<button class="outline" data-action="navigate" data-target="motorista">← Voltar</button>`)+
 `<div class="card mt-hero"><div class="row"><h3>Dados da viagem</h3>${statusTag(v.status)}</div><div class="mt-metrics"><div><small>Saída</small><b>${fdate(v.data_saida)}</b></div><div><small>KM inicial</small><b>${n(v.km_inicial).toLocaleString('pt-BR')}</b></div><div><small>Chegada</small><b>${fdate(v.data_chegada)}</b></div></div>${open?`<div class="mt-actions"><button class="primary" data-action="motorista-add" data-type="despesas" data-id="${esc(v.id)}">+ Registrar gasto</button><button class="secondary" data-action="motorista-add" data-type="abastecimentos" data-id="${esc(v.id)}">+ Abastecimento</button></div>`:'<p class="help">Viagem finalizada: lançamentos bloqueados para preservar o histórico.</p>'}</div>`+
 `<div class="mt-metrics mt-summary"><div class="card"><small>Gastos registrados</small><b>${brl(totalGastos)}</b></div><div class="card"><small>Abastecimentos</small><b>${brl(totalAbast)}</b></div><div class="card"><small>CT-es vinculados</small><b>${ctes.length}</b></div></div>`+
 `<section class="card section"><h3>📄 CT-es da viagem</h3><p class="help">Documentos cadastrados pelo gestor e vinculados ao seu percurso.</p><div class="mt-list">${ctes.map(c=>`<div class="item mt-list-item"><div><b>CT-e ${esc(c.numero)}</b><p class="mini">${cteRoute(c)}</p><p class="mini mt-key">${esc(c.chave_acesso)}</p></div><div class="toolbar"><button class="outline" data-action="motorista-cte" data-id="${esc(c.id)}">Visualizar</button><button class="outline" data-action="cte-copy" data-key="${esc(c.chave_acesso)}">Copiar chave</button></div></div>`).join('')||'<div class="empty">Nenhum CT-e vinculado ainda.</div>'}</div></section>`+
 `<section class="card section"><h3>🧾 Despesas registradas</h3><div class="mt-list">${d.map(x=>`<div class="item mt-list-item"><div><b>${esc(x.categoria?.replaceAll('_',' ')||'Gasto')} · ${brl(x.valor)}</b><p class="mini">${fdate(x.data)}${x.observacao?' • '+esc(x.observacao):''}</p></div>${x.comprovante_url?`<button class="outline" data-action="file" data-path="${esc(x.comprovante_url)}">Comprovante</button>`:''}</div>`).join('')||'<div class="empty">Nenhuma despesa registrada.</div>'}</div></section>`+
 `<section class="card section"><h3>⛽ Abastecimentos registrados</h3><div class="mt-list">${a.map(x=>`<div class="item mt-list-item"><div><b>${esc(x.posto_nome||'Posto')} · ${brl(x.valor_total)}</b><p class="mini">${n(x.litros).toLocaleString('pt-BR')} L • KM ${n(x.km_no_abastecimento).toLocaleString('pt-BR')}</p></div>${x.foto_comprovante?`<button class="outline" data-action="file" data-path="${esc(x.foto_comprovante)}">Comprovante</button>`:''}</div>`).join('')||'<div class="empty">Nenhum abastecimento registrado.</div>'}</div></section>`;
}
function motoristaCteView(id){
 const c=state.ctes.find(x=>x.id===id&&minhaViagem(x.viagem_id));if(!c)return toast('Documento não disponível para seu perfil.');
 const d=c.dados||{};
 const fmt=(k)=>esc(d[k]??'—');
 showModal(`<div class="cte-view"><h2>CT-e nº ${esc(c.numero)}</h2><p class="help">Dados fornecidos pelo gestor; consulte o documento original para conferência.</p><div class="cte-view-group"><h3>Identificação e rota</h3><div class="cte-view-grid"><div><small>Número</small><p>${esc(c.numero)}</p></div><div><small>Chave de acesso</small><p class="cte-break">${esc(c.chave_acesso)}</p></div><div><small>Origem</small><p>${fmt('origem_municipio')} / ${fmt('origem_uf')}</p></div><div><small>Destino</small><p>${fmt('destino_municipio')} / ${fmt('destino_uf')}</p></div><div><small>Produto</small><p>${fmt('produto')}</p></div><div><small>Peso</small><p>${fmt('peso')}</p></div></div></div><div class="cte-view-group"><h3>Anexos</h3><div class="toolbar"><button class="primary" data-action="cte-file" data-path="${esc(c.pdf_path)}">Abrir PDF</button>${c.xml_path?`<button class="outline" data-action="cte-file" data-path="${esc(c.xml_path)}">Abrir XML</button>`:''}<button class="outline" data-action="cte-copy" data-key="${esc(c.chave_acesso)}">Copiar chave</button></div></div></div>`);
}
function driverRecordForm(type,id){
 const v=minhaViagem(id);if(!v||v.status!=='Em Aberto')return toast('Esta viagem não está aberta para lançamentos.');
 if(!['despesas','abastecimentos'].includes(type))return;
 const body=type==='despesas'?`<label>Categoria<select name="categoria" required>${['Pedagio','Gastos_Pessoais_Motorista','Manutencao_Urgente','Chapa_Descarga','Outros'].map(x=>`<option value="${x}">${x.replaceAll('_',' ')}</option>`).join('')}</select></label>${moneyInput('valor','Valor (R$)')}<label>Data<input name="data" type="datetime-local" value="${dtlocal()}" required></label><label class="full">Observação<textarea name="observacao" rows="3" maxlength="500"></textarea></label>`:
 `<label>Posto de combustível<input name="posto_nome" maxlength="150" required></label>${moneyInput('litros','Litros','min="0.001" step="0.001"')}${moneyInput('valor_por_litro','Preço por litro (R$)','min="0.0001" step="0.0001"')}<label><span>KM no abastecimento <small class="opcional">(opcional)</small></span><input name="km_no_abastecimento" type="number" inputmode="decimal" min="${n(v.km_inicial)}" step="0.1" placeholder="Pode deixar em branco"></label>`;
 showModal(`<h2>${type==='despesas'?'Registrar gasto':'Registrar abastecimento'}</h2><p class="help">Viagem ${esc(vehicle(v.veiculo_id)?.placa||'—')} • ${esc(v.origens)} → ${esc(v.destinos)}</p><form id="motorista-record-form" class="form-grid">${body}<label class="full">Comprovante (foto ou PDF)<input name="arquivo" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" required></label><p class="warning full">Confira os valores antes de salvar. Os lançamentos enviados não podem ser editados ou excluídos pelo motorista; informe o gestor se houver erro.</p><div class="full form-actions"><button class="primary" type="submit">Salvar lançamento</button></div></form>`);
 $('#motorista-record-form').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,btn=form.querySelector('button[type="submit"]');if(btn.disabled)return;
  btn.disabled=true;let path=null;
  try{
   if(!minhaViagem(id)||minhaViagem(id).status!=='Em Aberto')throw Error('Viagem não está aberta.');
   const f=formData(form),file=form.elements.arquivo.files[0];if(!file)throw Error('Anexe um comprovante.');
   if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))throw Error('Utilize JPG, PNG, WEBP ou PDF.');
   if(type==='abastecimentos'&&(n(f.litros)<=0||n(f.valor_por_litro)<=0||(f.km_no_abastecimento!==''&&n(f.km_no_abastecimento)<n(v.km_inicial))))throw Error('Confira litros, preço e KM.');
   if(type==='despesas'&&n(f.valor)<=0)throw Error('Informe um valor positivo.');
   path=await upload(file,id);
   const row=type==='despesas'?{viagem_id:id,categoria:f.categoria,valor:n(f.valor),data:iso(f.data),observacao:f.observacao?.trim()||null,comprovante_url:path,created_by:state.user.id}:{viagem_id:id,posto_nome:f.posto_nome.trim(),litros:n(f.litros),valor_por_litro:n(f.valor_por_litro),km_no_abastecimento:f.km_no_abastecimento===''?n(v.km_inicial):n(f.km_no_abastecimento),foto_comprovante:path,created_by:state.user.id};
   await insert(type==='despesas'?'despesas_viagem':'abastecimentos',row);
   closeModal();await refresh();await motoristaTrip(id);
  }catch(ex){error(ex)}finally{btn.disabled=false}
 };
}
// ===== FIM MOTORISTA V1.2 =====

function cadastros(){if(!gestor())return goto('dashboard');main.innerHTML=title('Cadastros','Frota e motoristas disponíveis para abertura de viagens.')+
 `<div class="two"><div class="card"><div class="row"><h3>Veículos</h3><button class="primary" id="add-vehicle">+ Veículo</button></div><div class="list" style="margin-top:14px">${state.vehicles.map(v=>`<div class="item"><b>${esc(v.placa)}</b> • ${esc(v.modelo)} • ${esc(v.status)}<div class="mini">Ano ${v.ano} • KM ${v.km_inicial} • Estimativa ${v.consumo_medio_estimado||'—'} km/L</div></div>`).join('')||'Nenhum cadastrado'}</div></div>
 <div class="card"><div class="row"><h3>Motoristas</h3><button class="primary" id="add-driver">+ Motorista</button></div><div class="list" style="margin-top:14px">${state.drivers.map(v=>`<div class="item"><b>${esc(v.nome)}</b><div class="mini">Comissão ${v.comissao_percentual}% • Diária ${brl(v.valor_diaria)}</div></div>`).join('')||'Nenhum cadastrado'}</div></div></div>`;
 $('#add-vehicle').onclick=()=>registerForm('vehicle');$('#add-driver').onclick=()=>registerForm('driver');}
function registerForm(type){let body=type==='vehicle'?`<label>Placa<input name="placa" required maxlength="7" autocapitalize="characters" autocomplete="off" placeholder="ABC1D23"></label><label>Modelo<input name="modelo" required></label><label>Ano<input name="ano" type="number" inputmode="numeric" min="1950" max="2100" required></label><label><span>KM atual <small class="opcional">(opcional)</small></span><input name="km_inicial" type="number" inputmode="decimal" step="0.1" min="0" placeholder="Pode deixar em branco"></label><label>Consumo médio estimado (km/L)<input name="consumo_medio_estimado" type="number" inputmode="decimal" step="0.01" min="0.01"></label><label>Status<select name="status"><option>Disponível</option><option>Manutenção</option></select></label>`:
 `<label>Nome<input name="nome" required></label><label>CPF<input name="cpf" placeholder="Somente dígitos" maxlength="11" inputmode="numeric" autocomplete="off"></label><label>Telefone<input name="telefone" type="tel" autocomplete="tel"></label><label>Chave PIX<input name="chave_pix"></label>${moneyInput('valor_diaria','Diária (R$)','value="0"')}<label>Comissão %<input name="comissao_percentual" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="0" required></label>`;
 showModal(`<h2>${type==='vehicle'?'Novo veículo':'Novo motorista'}</h2><form id="register-form" class="form-grid">${body}<div class="full form-actions"><button class="primary">Cadastrar</button></div></form>`);
 $('#register-form').onsubmit=async e=>{e.preventDefault();const f=formData(e.currentTarget);let row=type==='vehicle'?{placa:f.placa.trim().toUpperCase(),modelo:f.modelo.trim(),ano:n(f.ano),km_inicial:n(f.km_inicial),consumo_medio_estimado:f.consumo_medio_estimado?n(f.consumo_medio_estimado):null,status:f.status}:
 {nome:f.nome.trim(),cpf:f.cpf?f.cpf.replace(/\D/g,''):null,telefone:f.telefone||null,chave_pix:f.chave_pix||null,comissao_percentual:n(f.comissao_percentual),valor_diaria:n(f.valor_diaria)};try{await insert(type==='vehicle'?'veiculos':'funcionarios',row);closeModal();await refresh();cadastros()}catch(ex){error(ex)}};
}
async function usuarios(){if(!gestor())return goto('dashboard');main.innerHTML=title('Usuários e permissões','Quem é gestor e quem é motorista na Carreta.')+'<div class="card">Carregando usuários...</div>';
 try{state.usuarios=await rpc('car_usuarios',{p_empresa:state.empresaId})||[];const papel=x=>x.papel_empresa==='dono'?'gestor (dono da empresa)':x.papel;main.innerHTML=title('Usuários e permissões','Defina quem é gestor e quem é motorista.')+
 `<div class="warning">Para incluir uma pessoa nova: ela cria a conta na tela de entrada da plataforma e o dono da empresa a adiciona em <b>Equipe</b>. Depois ela aparece aqui como <b>pendente</b> para você liberar.</div><div class="card section"><div class="tablewrap"><table><thead><tr><th>Usuário</th><th>Perfil</th><th>Motorista vinculado</th><th></th></tr></thead><tbody>${state.usuarios.map(x=>`<tr><td><b>${esc(x.nome||x.email)}</b><br><small>${esc(x.email)}</small></td><td>${esc(papel(x))}</td><td>${esc(driver(x.funcionario_id)?.nome||'—')}</td><td>${x.papel_empresa==='dono'?'':`<button class="outline" data-action="profile" data-id="${x.usuario_id}">Configurar</button>`}</td></tr>`).join('')||'<tr><td colspan="4">Ninguém na equipe ainda.</td></tr>'}</tbody></table></div></div>`;
 }catch(ex){error(ex)}}
async function profileForm(id){let p=state.usuarios.find(x=>x.usuario_id===id);if(!p)return;showModal(`<h2>Configurar acesso</h2><p class="help">Usuário: ${esc(p.nome||p.email)} (${esc(p.email)})</p><form id="profile-form" class="form-grid"><label>Perfil<select name="role"><option value="pendente">Pendente</option><option value="motorista">Motorista</option><option value="gestor">Gestor</option></select></label><label>Funcionário<select name="funcionario_id">${opts(state.drivers,d=>d.nome,'Sem vínculo')}</select></label><div class="full form-actions"><button class="primary">Salvar permissões</button></div></form>`);
 $('#profile-form [name=role]').value=p.papel;$('#profile-form [name=funcionario_id]').value=p.funcionario_id||'';
 $('#profile-form').onsubmit=async e=>{e.preventDefault();const f=formData(e.currentTarget);try{if(id===state.user.id&&f.role!=='gestor')throw Error('Não remova sua própria permissão de gestor.');if(f.role==='motorista'&&!f.funcionario_id)throw Error('Associe o perfil a um motorista.');const {error:er}=await state.db.from('car_acessos').upsert({empresa_id:state.empresaId,usuario_id:id,papel:f.role,funcionario_id:f.role==='motorista'?f.funcionario_id:null});if(er)throw er;toast('Permissões salvas.');closeModal();await usuarios()}catch(ex){error(ex)}};
}
async function setupSession(){const ctx=await Plataforma.exigirModulo('carreta');if(!ctx)return;state.ctx=ctx;state.user=ctx.usuario;state.empresaId=ctx.empresa.empresa_id;Plataforma.barraModulo(ctx,'Carreta');
 const [a]=await rpc('car_meu_acesso',{p_empresa:state.empresaId})||[];const p={role:a?.papel||'pendente',funcionario_id:a?.funcionario_id||null};state.profile=p;if(p.role==='pendente'||(p.role==='motorista'&&!p.funcionario_id)){
 $('#login').hidden=false;$('#app').hidden=true;$('#login-error').textContent='Seu acesso à Carreta ainda não foi liberado. Peça ao gestor para configurar o seu perfil em Usuários.';return}
 $('#login').hidden=true;$('#app').hidden=false;$('#user-badge').textContent=p.role==='gestor'?'Gestor':'Motorista';$$('.manager-only').forEach(x=>x.hidden=!gestor());configureMotoristaNav();await refresh();goto(gestor()?(['motorista','motorista-historico'].includes(state.page)?'dashboard':state.page):'motorista');
}
async function initialize(){try{if(/[?&](?:password|email)=/i.test(location.search))history.replaceState(null,'',location.pathname+location.hash);if(!window.Plataforma)throw Error('A plataforma não carregou. Verifique a internet.');state.db=Plataforma.db;
 $('#login-form').onsubmit=async e=>{e.preventDefault();const f=formData(e.currentTarget);$('#login-error').textContent='';try{const {error:err}=await state.db.auth.signInWithPassword({email:f.email,password:f.password});if(err)throw err;await setupSession()}catch(ex){$('#login-error').textContent=ex.message}}
 $('#logout-btn').onclick=()=>Plataforma.sair();$('#refresh-btn').onclick=async()=>{try{await refresh();if(!gestor()&&state.motoristaSelected)await motoristaTrip(state.motoristaSelected);else render();toast('Dados atualizados.')}catch(ex){error(ex)}};
 $('#modal-close-form').onsubmit=ev=>{ev.preventDefault();closeModal()};
 document.addEventListener('change',e=>{const t=e.target;if(t.matches?.('[data-cte-all],[data-cte-sel]')){const box=t.closest('.cte-section');if(t.matches('[data-cte-all]'))box.querySelectorAll('[data-cte-sel]').forEach(x=>x.checked=t.checked);const n=box.querySelectorAll('[data-cte-sel]:checked').length,b=box.querySelector('[data-action="cte-del-sel"]');if(b){b.disabled=!n;b.textContent=n?`Excluir selecionados (${n})`:'Excluir selecionados'}}});
 document.addEventListener('change',e=>{const i=e.target.closest?.('[data-cte-file]');if(!i||!i.files[0])return;const f=i.files[0];i.value='';cteForm(i.closest('[data-cte-drop]')?.dataset.trip||'',f)});
 document.addEventListener('dragover',e=>{const d=e.target.closest?.('[data-cte-drop]');if(d){e.preventDefault();d.classList.add('over')}});
 document.addEventListener('dragleave',e=>{const d=e.target.closest?.('[data-cte-drop]');if(d)d.classList.remove('over')});
 document.addEventListener('drop',e=>{const d=e.target.closest?.('[data-cte-drop]');if(!d)return;e.preventDefault();d.classList.remove('over');const f=e.dataTransfer?.files?.[0];if(f)cteForm(d.dataset.trip||'',f)});
 document.addEventListener('click',async e=>{const nav=e.target.closest('[data-page]');if(nav){goto(nav.dataset.page);return}if(e.target.id==='new-trip'){openTripForm();return}const tab=e.target.closest('[data-tab]');if(tab){state.tab=tab.dataset.tab;renderTab();return}const act=e.target.closest('[data-action]');if(!act)return;try{let a=act.dataset.action;if(a==='navigate')goto(act.dataset.target);if(a==='trip')await detail(act.dataset.id);if(a==='quick'){if(gestor()){state.tab=act.dataset.type;await detail(act.dataset.id);addForm(act.dataset.type)}else driverRecordForm(act.dataset.type,act.dataset.id)}if(a==='add')addForm(act.dataset.type);if(a==='xml')importXmlForm();if(a==='review')reviewForm(act.dataset.id);if(a==='file')await openFile(act.dataset.path);if(a==='profile')await profileForm(act.dataset.id);if(a==='new-cte')cteForm(act.dataset.trip||'');if(a==='view-cte')cteView(act.dataset.id);if(a==='cte-file')await cteOpenFile(act.dataset.path);if(a==='cte-sefaz')await cteSefaz(act.dataset.id,act);if(a==='trip-del')await viagemExcluir(act.dataset.id);if(a==='cte-del')await cteExcluir([act.dataset.id]);if(a==='cte-del-sel')await cteExcluir([...document.querySelectorAll('[data-cte-sel]:checked')].map(x=>x.dataset.cteSel));if(a==='cte-copy'||a==='sz-copiar'){toast(await copiar(act.dataset.key)?'Chave da NF copiada. Agora é só colar (Ctrl+V).':'Não consegui copiar; selecione a chave e copie manualmente.')}if(a==='selo-am'){await copiar(act.dataset.key);window.open(SEFAZ_NFSELADA,'_blank','noopener,noreferrer');toast('Página da SEFAZ-AM aberta. A chave está copiada: cole no campo "Chave NF-e".')}if(a==='motorista-trip')await motoristaTrip(act.dataset.id);if(a==='motorista-add')driverRecordForm(act.dataset.type,act.dataset.id);if(a==='motorista-cte')motoristaCteView(act.dataset.id); }catch(ex){error(ex)}});
 await setupSession();
 }catch(ex){$('#login-error').textContent=ex.message;console.error(ex)}}
initialize();
})();
