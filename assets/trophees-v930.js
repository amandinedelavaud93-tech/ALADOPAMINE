/* A LA DOPAMINE V9.30 - isolated trophy presentation and server-authoritative weekly quests.
   Does NOT change existing trophy criteria or unlock stored achievements. */
(function(){
'use strict';
const CATEGORY={natation:'Natation',velo:'Vélo',course:'Course à pied',marche:'Marche',hiit:'HIIT',autres:'Autres sports',competition:'Compétition',all:'Tous les sports'};
const RANKS=[{limit:20,key:'common',name:'Commun'},{limit:10,key:'uncommon',name:'Peu commun'},{limit:2,key:'rare',name:'Rare'},{limit:0.5,key:'epic',name:'Épique'},{limit:0,key:'legendary',name:'Légendaire'}];
let sessionOwner='',lastLoad=0,inflight=null,rarity=new Map(),weekly=null,questXp=0,questOwner='',tab='annual',archiveOpen=false,loading=false,error='',currentYear=new Date().getFullYear();
const el=id=>document.getElementById(id);
const owner=()=>{try{return typeof activeUserId!=='undefined'&&activeUserId?String(activeUserId):'';}catch(_){return '';}};
const data=()=>{try{return typeof appData!=='undefined'?appData:null;}catch(_){return null;}};
const client=()=>{try{return typeof supabaseClient!=='undefined'?supabaseClient:null;}catch(_){return null;}};
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sportTitle=s=>CATEGORY[s]||CATEGORY.autres;
const catalog=()=>Array.isArray(data()?.trophies)?data().trophies:[];
const yearNow=()=>new Date().getFullYear();
const achievedHere=t=>!!t?.unlocked&&(tab==='career'||stampYear(t)===currentYear);
const stampYear=t=>{const x=t?.unlockedAt;if(!x||!Number.isFinite(Date.parse(x)))return null;return new Date(x).getFullYear();};
function rarityItem(t) {
 if(t.isSecret && !t.unlocked) return null;
 const item=rarity.get(t.id);
 if(!item||!Number.isFinite(item.eligible)||item.eligible<=0) return {text:'Rareté indisponible',key:'common',details:'Pas assez de données vérifiées'};
 const pct=100*item.holders/item.eligible;
 if(item.holders===0) return {text:'Aucun détenteur',key:'common',details:'0 / '+item.eligible+' sportifs éligibles'};
 const cls=RANKS.find(r=>pct>=r.limit)||RANKS[RANKS.length-1];
 const text=(pct<1?pct.toFixed(2):pct.toFixed(1)).replace('.',',')+' % · '+cls.name;
 return {text,key:cls.key,details:item.holders+' / '+item.eligible+' sportifs éligibles'+(item.eligible<20?' · petit échantillon':'')};
}
function seeded(t,y){let h=(y*2654435761)>>>0;for(const c of String(t.id||'')){h=(Math.imul(h^c.charCodeAt(0),16777619))>>>0;}return h;}
function seasonTrophies(y){
 const pool=catalog(),byCat=new Map(),out=[];
 for(const t of pool){const c=t.category||'autres';if(!byCat.has(c))byCat.set(c,[]);byCat.get(c).push(t);}
 for(const rows of byCat.values()){
   const ordinary=rows.filter(t=>!t.isSecret).sort((a,b)=>seeded(a,y)-seeded(b,y));
   const secrets=rows.filter(t=>t.isSecret).sort((a,b)=>seeded(a,y)-seeded(b,y));
   out.push(...ordinary.slice(0,8),...secrets.slice(0,2));
 }
 return out;
}
function toggleState(){
 const y=yearNow();if(currentYear!==y){currentYear=y;tab='annual';}
 const title=el('v930-current-title');if(title)title.textContent=tab==='annual'?'Sélection de la saison '+y:'Collection de carrière';
 const panel=el('v930-season-panel');if(panel)panel.hidden=tab!=='annual';
 for(const b of document.querySelectorAll('#v930-season-tabs button[data-tab]')) b.setAttribute('aria-selected',String(b.dataset.tab===tab));
}
function rarityMarkup(t){
 if(t.isSecret&&!t.unlocked)return '';
 const item=rarityItem(t);
 if(!item)return '';
 return '<span class="v930-rarity" data-rarity="'+escape(item.key)+'" title="'+escape(item.details)+'">'+escape(item.text)+'</span>';
}
function currentFilter(){return el('trophy-filter')?.value||'all';}
function trophyTitle(t){
 if(t.isSecret&&!t.unlocked)return 'Trophée secret';
 if(!t.isSecret&&/^[A-Z]{3}-\d{3}$/.test(t.title||'')&&t.desc)return String(t.desc).replace(/[.!]$/,'').slice(0,94);
 return t.title||t.id||'Trophée';
}
function renderCollection(){
 const grid=el('trophies-grid-container'),app=data();if(!grid||!app)return;
 toggleState();
 const cat=tab==='annual'?seasonTrophies(currentYear):catalog();
 const filter=currentFilter();
 const visible=cat.filter(t=>{
   const unlocked=achievedHere(t);
   if(t.isSecret&&!t.unlocked&&filter!=='all')return false;
   return filter==='all'||filter==='locked'&&!unlocked||filter==='unlocked'&&unlocked||t.category===filter;
 });
 const unlocked=catalog().filter(t=>t.unlocked).length,total=catalog().length;
 const achievedThisView=cat.filter(t=>achievedHere(t)).length;
 const summary=el('trophy-summary');
 if(summary)summary.textContent=unlocked+' / '+total+' trophées acquis à vie · '+achievedThisView+' / '+cat.length+' obtenus dans cette vue';
 const bar=el('trophy-progress');if(bar)bar.style.width=(total?100*unlocked/total:0)+'%';
 grid.innerHTML=visible.map(t=>{
   const secret=!!(t.isSecret&&!t.unlocked);
   const fullName=secret?'Trophée secret':trophyTitle(t);
   const desc=secret?'À découvrir pendant la pratique. Conditions confidentielles.':(t.desc||'');
   const icon=secret?'fa-question':(t.icon||'fa-trophy');
   const earned=t.unlockedAt?new Date(t.unlockedAt).toLocaleDateString('fr-FR'):'Date non disponible';
   const annualAward=achievedHere(t);
   const historicalAward=tab==='annual'&&t.unlocked&&!annualAward;
   return '<div class="trophy-card '+(t.unlocked?'unlocked':'')+'" title="'+escape(desc)+'"><div class="trophy-icon"><i class="fa-solid '+escape(icon)+'"></i></div><div style="flex:1;min-width:0"><div class="v930-line"><strong style="font-size:.82rem;color:var(--text-main)">'+escape(fullName)+'</strong><span class="v930-pill">'+(secret?'SECRET':annualAward?'OBTENU':historicalAward?'DÉJÀ ACQUIS À VIE':'À GAGNER')+'</span></div><p class="v930-subtle">'+escape(desc)+'</p>'+(t.unlocked?'<small style="color:#fbbf24">Obtenu : '+escape(earned)+'</small>':'')+'<div class="v930-progress"><span style="width:'+(t.unlocked?'100':'0')+'%"></span></div>'+rarityMarkup(t)+'</div></div>';
 }).join('') || '<p class="v930-empty">Aucun trophée ne correspond aux filtres choisis.</p>';
}
function renderArchives(){
 const panel=el('v930-archives');if(!panel)return;
 const years=[...new Set(catalog().filter(t=>t.unlocked&&stampYear(t)&&stampYear(t)<yearNow()).map(stampYear))].sort((a,b)=>b-a);
 const undated=catalog().filter(t=>t.unlocked&&!stampYear(t)).length;
 const count=el('v930-archives-count');if(count)count.textContent=years.length+' saison(s) archivée(s)';
 const content=el('v930-archives-body');if(!content)return;
 if(!archiveOpen){content.hidden=true;return;}content.hidden=false;
 if(!years.length){content.innerHTML='<p class="v930-empty">Aucune saison antérieure enregistrée. Les trophées sans date ne sont pas attribués à une année fictive.'+(undated?' '+undated+' trophée(s) historiques sans date précise.':'')+'</p>';return;}
 content.innerHTML=years.map(y=>{
    const earned=catalog().filter(t=>t.unlocked&&stampYear(t)===y);
    const group={};for(const t of earned)(group[t.category||'autres'] ||= []).push(t);
    const best=Object.keys(group).sort().map(cat=>{
      const winner=group[cat].sort((a,b)=>{
        const ar=rarity.get(a.id),br=rarity.get(b.id);
        const ap=ar&&ar.eligible?ar.holders/ar.eligible:2,bp=br&&br.eligible?br.holders/br.eligible:2;
        return ap-bp || seeded(a,y)-seeded(b,y);
      })[0];
      return '<div class="v930-season-card"><strong>'+escape(sportTitle(cat))+'</strong><small>'+escape(trophyTitle(winner))+'</small><small>'+escape(winner.unlockedAt?new Date(winner.unlockedAt).toLocaleDateString('fr-FR'):'')+'</small>'+rarityMarkup(winner)+'</div>';
    }).join('');
    return '<section><h4 style="color:#fbbf24;margin:14px 0 6px">Saison '+y+' · '+earned.length+' trophée(s) obtenus</h4><div class="v930-season-grid">'+best+'</div></section>';
 }).join('')+(undated?'<p class="v930-subtle">'+undated+' trophée(s) anciens sans date : conservés dans la collection à vie, sans saison inventée.</p>':'');
}
function renderRarityStatus(){
 const status=el('v930-rarity-status');if(!status)return;
 status.textContent=loading?'Actualisation des pourcentages communautaires…':error?'Rareté momentanément indisponible : '+error:rarity.size?'Rareté dynamique calculée sur les sportifs vérifiés qui pratiquent la discipline. Les pourcentages évoluent avec la communauté.':'Rareté en attente de données communautaires.';
}
function enhance(){if(!el('view-trophies'))return;renderCollection();renderArchives();renderRarityStatus();}
function sportFilter(sport){const select=el('trophy-filter');if(!select)return;select.value=sport;tab='career';renderCollection();renderFilters();el('trophies-grid-container')?.scrollIntoView?.({behavior:'smooth',block:'start'});}
function renderFilters(){
 const select=el('trophy-filter'),target=el('v930-filter-buttons');if(!select||!target)return;
 target.innerHTML=[...select.options].map(o=>'<button type="button" class="v930-filter" data-filter="'+escape(o.value)+'" aria-pressed="'+String(select.value===o.value)+'">'+escape(o.value==='all'?'Tous':o.value==='locked'?'À débloquer':o.value==='unlocked'?'Débloqués':o.textContent)+'</button>').join('');
 target.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{select.value=button.dataset.filter;renderFilters();renderCollection();}));
}
const percent=v=>Math.max(0,Math.min(100,Number(v)||0));
function statusLabel(q){return q?.awarded?'Réussie · Récompense attribuée':'En cours';}
function renderQuests(){
 const per=el('v930-personal'),com=el('v930-common'),status=el('v930-quest-notice');if(!per||!com||!status)return;
 if(!weekly){
   const msg=loading?'Chargement des Quêtes Flash…':(error?'Quêtes indisponibles : '+error:'Connecte-toi pour découvrir tes Quêtes Flash.');
   per.innerHTML='<h3>⚡ Quête personnelle</h3><p class="v930-subtle">'+escape(msg)+'</p>';
   com.innerHTML='<h3>🤝 Quête commune</h3><p class="v930-subtle">'+escape(msg)+'</p>';
   status.textContent='Les points ne sont attribués qu’après validation des séances enregistrées côté serveur.';
   return;
 }
 const p=weekly.personal,c=weekly.common,dateStart=String(weekly.weekStart||''),dateEnd=String(weekly.weekEnd||'');
 const sport=sportTitle(p.sport),metric=p.metric==='sessions'?'séance(s)':p.metric==='minutes'?'minutes':'km';
 const prog=(Number(p.progress)||0).toLocaleString('fr-FR',{maximumFractionDigits:1}),target=(Number(p.target)||0).toLocaleString('fr-FR',{maximumFractionDigits:1});
 per.innerHTML='<div class="v930-line"><h3>⚡ Quête personnelle</h3><span class="v930-pill">+25 XP</span></div><p class="v930-subtle">'+escape(sport)+' · '+escape(p.metric==='sessions'?'Effectue des séances':p.metric==='minutes'?"Cumule du temps d'activité":'Cumule une distance')+'</p><div class="v930-line"><strong>'+escape(prog)+' / '+escape(target)+' '+escape(metric)+'</strong><span class="v930-pill">'+escape(statusLabel(p))+'</span></div><div class="v930-meter"><span style="width:'+percent(p.percent)+'%"></span></div><div class="v930-line"><small class="v930-subtle">Une fois par semaine, avant réussite</small><button type="button" id="v930-reroll" class="v930-button" '+(p.rerolls>=1||p.awarded?'disabled':'')+'>Changer ma quête ('+(p.rerolls>=1?'0':'1')+' restant)</button></div>';
 const targets=[
  'Temps : '+Number(c.targetMinutes)+' min ('+Number(c.minutes).toLocaleString('fr-FR',{maximumFractionDigits:1})+' réalisées)',
  'Séances : '+Number(c.targetSessions)+' ('+Number(c.sessions)+' réalisées)',
  'Natation : '+(0.75*c.distanceFactor).toFixed(2)+' km',
  'Course : '+(6*c.distanceFactor).toFixed(1)+' km',
  'Vélo : '+(20*c.distanceFactor).toFixed(1)+' km',
  'Marche : '+(5*c.distanceFactor).toFixed(1)+' km'
 ];
 com.innerHTML='<div class="v930-line"><h3>🤝 Quête commune</h3><span class="v930-pill">+15 XP</span></div><p class="v930-subtle">Un défi pour tous : une seule option suffit. Une récompense maximum.</p><ul class="v930-subtle" style="padding-left:17px;margin:6px 0">'+targets.map(x=>'<li>'+escape(x)+'</li>').join('')+'</ul><div class="v930-line"><strong>'+percent(c.percent).toLocaleString('fr-FR')+' %</strong><span class="v930-pill">'+escape(statusLabel(c))+'</span></div><div class="v930-meter"><span style="width:'+percent(c.percent)+'%"></span></div>';
 const button=el('v930-reroll');if(button)button.addEventListener('click',reroll);
 status.textContent='Semaine du '+dateStart+' au '+dateEnd+' (heure de Paris) · XP de Quêtes Flash acquis : '+Number(weekly.xpTotal||0)+'. Les doublons d’activités ne doivent pas être récompensés.';
}
function updateXpHeader(){
 const app=data();if(!app)return;
 const total=Math.max(0,Number(app.xp)||0),level=Math.max(1,Number(app.level)||1);
 [['user-level-num',String(level)],['home-user-level-num',String(level)],['user-xp-text',total+' / 500 XP'],['home-user-xp-text',total+' / 500 XP'],['header-userlevel','Niv. '+level]].forEach(([id,value])=>{if(el(id))el(id).textContent=value;});
 [['xp-bar-fill','user-xp-text'],['home-xp-bar-fill','home-user-xp-text']].forEach(([id])=>{if(el(id))el(id).style.width=(total/5)+'%';});
}
async function refresh(force=false){
 const uid=owner(),db=client();if(!uid||!db){sessionOwner='';rarity.clear();weekly=null;questXp=0;questOwner='';loading=false;error='Connexion requise';enhance();renderQuests();return;}
 if(sessionOwner!==uid){sessionOwner=uid;lastLoad=0;rarity.clear();weekly=null;questXp=0;questOwner='';}
 if(inflight)return inflight.then(()=>{if(owner()===uid)return refresh(true);});
 if(!force&&Date.now()-lastLoad<45000)return;
 const requestOwner=uid,requestData=data(),requestDb=db;
 loading=true;error='';renderQuests();renderRarityStatus();
 inflight=(async()=>{
   try{
     const auth=await requestDb.auth.getUser();
     if(auth.error||String(auth.data?.user?.id||'')!==requestOwner)throw new Error('Compte non authentifié.');
     const publicCatalog=catalog().filter(t=>!t.isSecret&&/^[A-Z]{3}-\d{3}$/.test(t.id||'')).map(t=>({trophy_id:t.id,sport:t.category}));
     const [q,r]=await Promise.all([
       requestDb.rpc('dopamine_flash_quest_v930',{p_action:'get'}),
       requestDb.rpc('dopamine_trophy_rarity_v930',{p_catalog:publicCatalog})
     ]);
     if(owner()!==requestOwner||data()!==requestData||client()!==requestDb)return;
     const errors=[q.error,r.error].filter(Boolean).map(e=>String(e.message||e));
     if(q.error){weekly=null;questXp=0;questOwner='';}
     else {
       weekly=q.data;
       const nextXp=Math.max(0,Number(q.data?.xpTotal)||0);
       questXp=nextXp;questOwner=requestOwner;
       if(typeof recalculateXpFromHistory==='function'){recalculateXpFromHistory();updateXpHeader();}
     }
     if(!r.error){
       const next=new Map();
       for(const entry of (Array.isArray(r.data)?r.data:[])){
         const h=Number(entry.holders),e=Number(entry.eligible);
         if(typeof entry.trophyId==='string'&&Number.isFinite(h)&&Number.isFinite(e)&&h>=0&&e>=0&&h<=e)
           next.set(entry.trophyId,{holders:h,eligible:e});
       }
       rarity=next;
     }
     error=errors.length?errors.join(' · ').slice(0,230):'';
     lastLoad=Date.now();
   }catch(e){if(owner()===requestOwner)error=String(e?.message||e).slice(0,230);}
   finally{if(owner()===requestOwner){loading=false;enhance();renderQuests();}}
 })().finally(()=>{inflight=null;});
 return inflight;
}
async function reroll(){
 const button=el('v930-reroll'),uid=owner(),db=client(),memory=data();
 if(!button||!uid||!db||!weekly?.personal||weekly.personal.rerolls>=1||weekly.personal.awarded)return;
 button.disabled=true;const status=el('v930-quest-notice');if(status)status.textContent='Recherche d’une autre quête adaptée…';
 try{
   const r=await db.rpc('dopamine_flash_quest_v930',{p_action:'reroll'});
   if(owner()!==uid||data()!==memory||client()!==db)return;
   if(r.error)throw r.error;
   weekly=r.data;questXp=Math.max(0,Number(r.data?.xpTotal)||0);questOwner=uid;
   if(typeof recalculateXpFromHistory==='function'){recalculateXpFromHistory();updateXpHeader();}
   renderQuests();
 }catch(e){if(owner()===uid){error=String(e.message||e);renderQuests();}}
}
function initialize(){
 const view=el('view-trophies');if(!view)return;
 const select=el('trophy-filter');if(select){select.addEventListener('change',()=>{renderFilters();renderCollection();});}
 const box=el('v930-filter-buttons');if(box)renderFilters();
 const tabs=el('v930-season-tabs');if(tabs)tabs.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{tab=button.dataset.tab;renderCollection();renderFilters();}));
 const archives=el('v930-open-archives');if(archives)archives.addEventListener('click',()=>{archiveOpen=!archiveOpen;archives.setAttribute('aria-expanded',String(archiveOpen));archives.textContent=archiveOpen?'Masquer les archives':'Voir les archives';renderArchives();});
 enhance();renderQuests();
 if(!view.classList.contains('hidden'))refresh(true);
}
window.DopamineTrophiesV930={
 refresh,enhance,sportFilter,
 rewardTotal:()=>questOwner&&owner()===questOwner?questXp:0,
 getDebug:()=>({owner:owner(),ready:!!weekly,rarity:rarity.size,xp:questOwner===owner()?questXp:0})
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});else initialize();
})();