/* A LA DOPAMINE V9.56 — fiches de segments et traces privees du createur.
   Lecture uniquement : aucune modification des chronos, de la moderation ou des droits SQL.
   Les traces privees ne sont jamais transmises au fil ni aux autres comptes. */
(function(W,D){
 'use strict';
 if(W.DopamineSegmentFicheV956)return;
 const $=id=>D.getElementById(id);
 const node=(tag,text,klass)=>{const a=D.createElement(tag);if(text!=null)a.textContent=String(text);if(klass)a.className=klass;return a;};
 const who=()=>{try{return String(activeUserId||'');}catch(_){return '';}};
 const db=()=>{try{return typeof supabaseClient!=='undefined'?supabaseClient:null;}catch(_){return null;}};
 const ownContext=()=>W.DopamineCommunitySegments?.ownerMapContext?.()||null;
 const valid=points=>Array.isArray(points)&&points.length>=2&&points.length<=10000&&points.every(p=>Array.isArray(p)&&p.length===2&&Number.isFinite(Number(p[0]))&&Number.isFinite(Number(p[1]))&&Math.abs(Number(p[0]))<=90&&Math.abs(Number(p[1]))<=180);
 const fmt=m=>{const x=Number(m);return Number.isFinite(x)&&x>0?(x/1000).toLocaleString('fr-FR',{maximumFractionDigits:3})+' km':'Distance indisponible';};
 const when=d=>{const x=new Date(d);return Number.isFinite(x.getTime())?x.toLocaleDateString('fr-FR'):'Date inconnue';};
 const sport=s=>s==='velo'?'Vélo extérieur':'Course à pied extérieure';
 const dir=d=>d==='B_A'?'B → A':'A → B';
 const S={owner:'',seq:0,stamp:0,items:[],prefs:new Map(),error:'',osmError:'',map:null,layer:null,show:true,modal:null,detailMap:null,watch:null,selected:null,loading:null};
 const TITLE=['Segment','RAD','RDM','RDF','ADL','PR'];
 const CAPTIONS={
   RAD:'Meilleur chrono absolu homologué.',
   RDM:'Meilleur chrono masculin homologué.',
   RDF:'Meilleur chrono féminin homologué.',
   ADL:'Plus grand nombre de passages sur les 60 derniers jours.',
   PR:'Ton meilleur chrono personnel vérifié.'
 };
 const css=[
 '#view-gps #dcs-v956-owner-panel{margin:8px 0 11px;padding:11px 13px;border:1px solid #536e84;border-radius:12px;background:linear-gradient(100deg,#152f45,#102336);color:#eaf4ff}',
 '#view-gps #dcs-v956-owner-panel[hidden]{display:none!important}',
 '#view-gps .v956-strip-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:.81rem}',
 '#view-gps .v956-strip-head strong{color:#ffe0b0}',
 '#view-gps .v956-strip-head button{border:1px solid #6288a0;border-radius:8px;padding:7px 10px;background:#1b3c53;color:#ecf8ff;font:inherit;cursor:pointer}',
 '#view-gps .v956-owner-chips{display:flex;gap:6px;flex-wrap:wrap;max-height:120px;overflow:auto;margin-top:8px}',
 '#view-gps .v956-owner-chip{font:inherit;font-size:.75rem;line-height:1.35;color:#ffe9ce;background:#3a2b23;border:1px dashed #fa9b45;border-radius:8px;padding:7px 9px;min-height:32px;cursor:pointer;text-align:left}',
 '#view-gps .v956-owner-chip[data-state="approved"]{border-color:#45c59c;background:#173c36;color:#c7ffe6}',
 '#view-gps .v956-owner-chip:hover,.v956-title-link:hover{filter:brightness(1.15);text-decoration:underline}',
 '#view-gps .v956-owner-hint{margin:7px 0 0;font-size:.74rem;line-height:1.45;color:#bfd0de}',
 '#view-gps .v956-title-link{background:none;border:0;padding:0;color:#ffe1b5;font:inherit;font-size:inherit;font-weight:inherit;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:#c58551;text-underline-offset:3px}',
 '#view-gps #dcs-list .v956-title-link{font-weight:850;color:#ecf4ff}',
 '#view-gps .v930-pair-title .v956-title-link{color:#ffdcac}',
 '.v956-dialog{position:fixed;inset:0;box-sizing:border-box;width:min(1120px,96vw);max-width:96vw;height:min(890px,93dvh);max-height:93dvh;margin:auto;padding:0;background:#0d1d2c;border:1px solid #557590;border-radius:17px;color:#eff8ff;overflow:auto;z-index:18000;box-shadow:0 24px 80px #000b}',
 '.v956-dialog::backdrop{background:#010710d9}',
 '.v956-dialog .v956-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:16px 21px;background:linear-gradient(100deg,#18364e,#101f31);border-bottom:1px solid #41627a}',
 '.v956-dialog .v956-head h2{margin:3px 0 6px;font-size:clamp(1.2rem,2.6vw,1.65rem);line-height:1.25;color:#fff4e0}',
 '.v956-dialog .v956-head p{margin:0;color:#bbd5e6;font-size:.85rem}',
 '.v956-dialog .v956-close{font:inherit;cursor:pointer;border:1px solid #7295ac;background:#284359;border-radius:9px;color:white;padding:10px 15px;min-height:42px}',
 '.v956-dialog .v956-body{padding:18px 22px 23px}',
 '.v956-dialog .v956-status{padding:10px 13px;border-radius:9px;border:1px solid #ad834c;background:#392c24;color:#ffdcac;margin:0 0 12px;font-size:.87rem;font-weight:750}',
 '.v956-dialog .v956-status[data-state="approved"]{border-color:#319a7c;background:#123d36;color:#c5ffe8}',
 '.v956-dialog .v956-steps{font-size:.77rem;line-height:1.6;color:#c3d9eb;margin:0 0 12px}',
 '.v956-dialog .v956-tabs{display:flex;gap:7px;overflow-x:auto;padding:0 0 12px;scrollbar-width:thin}',
 '.v956-dialog .v956-tabs button{font:inherit;font-size:.86rem;font-weight:800;min-width:76px;min-height:43px;padding:10px 13px;background:#19344a;border:1px solid #466883;border-radius:9px;color:#e4f0fc;cursor:pointer}',
 '.v956-dialog .v956-tabs button[aria-selected="true"]{border-color:#fca768;background:#5e361e;color:#fff3dc}',
 '.v956-dialog .v956-pane{padding:15px;border:1px solid #39546c;border-radius:13px;background:#11283a;min-height:190px}',
 '.v956-dialog .v956-layout{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(210px,.9fr);gap:14px;align-items:start}',
 '.v956-dialog .v956-map{height:320px;min-height:250px;border:1px solid #48657b;border-radius:10px;overflow:hidden;background:#0b1c2b}',
 '.v956-dialog .v956-data{display:grid;gap:9px}',
 '.v956-dialog .v956-data div{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid #365770;border-radius:9px;background:#18364b}',
 '.v956-dialog .v956-data small{color:#b4cadb;font-size:.72rem}',
 '.v956-dialog .v956-data strong{font-size:.91rem;color:#ffeacb;overflow-wrap:anywhere}',
 '.v956-dialog .v956-note{font-size:.84rem;line-height:1.6;color:#d4e5f2;overflow-wrap:anywhere}',
 '.v956-dialog .v956-muted{color:#b7cddd;font-size:.82rem;line-height:1.55}',
 '.v956-dialog .v956-action{font:inherit;cursor:pointer;border:1px solid #fcb475;background:#ed924a;color:#142536;padding:10px 13px;border-radius:8px;font-weight:850;min-height:42px}',
 '@media(max-width:680px){.v956-dialog{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;border:0;border-radius:0}.v956-dialog .v956-body{padding:11px}.v956-dialog .v956-head{padding:12px}.v956-dialog .v956-layout{grid-template-columns:minmax(0,1fr)}.v956-dialog .v956-map{height:235px;min-height:220px}.v956-dialog .v956-tabs button{min-width:63px;font-size:.77rem;padding:8px 10px}}'
 ].join('\n');
 const style=node('style',css);style.id='dopamine-v956-fiche-css';D.head.append(style);
 function stateOf(item){
   if(item.review_status==='pending')return {title:'En attente de validation',desc:'Segment créé et conservé. Le modérateur doit encore le contrôler.',key:'pending'};
   if(item.review_status==='needs_changes')return {title:'Correction demandée',desc:'Le segment est enregistré. Il faut appliquer la correction demandée avant validation.',key:'pending'};
   if(item.review_status==='rejected')return {title:'Refusé',desc:'La décision de modération reste consultable par son créateur.',key:'rejected'};
   if(item.review_status==='withdrawn'||item.is_active===false)return {title:'Retiré',desc:'Ce segment n est pas affiché publiquement.',key:'rejected'};
   if(item.promoted_segment_id)return {title:'Publication enregistrée',desc:'Le lien public du sens existe. Les chronos doivent encore être vérifiés.',key:'approved'};
   if(item.review_status==='approved'&&item.public_requested)return {title:'Validé · publication à finaliser',desc:'Ton accord est enregistré. Le segment reste privé jusqu à la confirmation effective de publication par le serveur.',key:'approved'};
   if(item.review_status==='approved')return {title:'Validé · privé',desc:'Le modérateur a validé le segment. Il reste privé tant que son créateur n autorise pas sa publication.',key:'approved'};
   return {title:'Segment enregistré',desc:'Le suivi de validation est disponible dans Mes segments.',key:'pending'};
 }
 function reset(){
   ++S.seq;S.owner='';S.stamp=0;S.items=[];S.prefs.clear();S.error='';S.osmError='';
   if(S.layer){try{S.layer.remove();}catch(_){}}S.layer=null;S.map=null;
   if(S.modal){try{S.modal.close();}catch(_){}S.modal.remove();S.modal=null;}
   if(S.detailMap){try{S.detailMap.remove();}catch(_){}}S.detailMap=null;
   const panel=$('dcs-v956-owner-panel');if(panel){panel.hidden=true;panel.replaceChildren();}
 }
 function safeAuth(c,expected){return c.auth.getUser().then(r=>{if(r.error||String(r.data?.user?.id||'')!==expected||who()!==expected)throw Error('Compte propriétaire non confirmé.');return c;});}
 async function readMine(force){
   const id=who(),c=db();
   if(!id||!c?.auth?.getUser){if(S.owner||S.items.length)reset();return [];}
   if(!force&&S.owner===id&&Date.now()-S.stamp<15000)return S.items;
   const epoch=++S.seq;
   try{
     await safeAuth(c,id);
     const pr=await c.from('dopamine_segment_pairs')
       .select('id,created_by,sport,created_at,submission_status')
       .eq('created_by',id).order('created_at',{ascending:false}).limit(150);
     if(pr.error)throw pr.error;
     if(who()!==id||epoch!==S.seq)return [];
     const owned=(pr.data||[]).filter(p=>String(p.created_by)===id);
     let all=[];
     if(owned.length){
       const r=await c.from('dopamine_segment_pair_proposals')
         .select('id,pair_id,title,direction,points,distance_m,review_status,promoted_segment_id,review_note,reviewed_at,created_at')
         .in('pair_id',owned.map(p=>p.id)).limit(350);
       if(r.error)throw r.error;
       const byPair=new Map(owned.map(p=>[String(p.id),p]));
       all=(r.data||[]).filter(p=>byPair.has(String(p.pair_id))).map(p=>{
         const pair=byPair.get(String(p.pair_id));
         return {...p,kind:'garmin',sport:pair.sport,created_at:p.created_at||pair.created_at,created_by:id};
       });
     }
     let prefMap=new Map();
     if(all.length){
       const r=await c.from('dopamine_pair_public_preferences_v955')
         .select('proposal_id,public_requested').in('proposal_id',all.map(p=>p.id)).limit(350);
       if(r.error)throw r.error;
       prefMap=new Map((r.data||[]).map(x=>[String(x.proposal_id),x.public_requested===true]));
     }
     all=all.map(p=>({...p,public_requested:prefMap.get(String(p.id))===true}));
     let osmError='';
     const osm=await c.from('dopamine_community_segments')
       .select('id,created_by,title,sport,points,distance_m,review_status,is_active,review_note,created_at')
       .eq('created_by',id).in('review_status',['pending','needs_changes']).limit(150);
     if(osm.error)osmError=String(osm.error.message||osm.error).slice(0,150);
     else all.push(...(osm.data||[]).filter(p=>String(p.created_by)===id).map(p=>({...p,kind:'osm',public_requested:false})));
     if(epoch!==S.seq||who()!==id)return [];
     S.owner=id;S.items=all;S.prefs=prefMap;S.stamp=Date.now();S.error='';S.osmError=osmError;
     renderStrip();renderMap();
     return S.items;
   }catch(e){
     if(epoch!==S.seq||who()!==id)return [];
     S.owner=id;S.error=String(e?.message||e).slice(0,180);S.stamp=Date.now();
     renderStrip();renderMap();return S.items;
   }
 }
 function privateItems(){
   return S.items.filter(p=>valid(p.points)&&(
     p.kind==='osm'?(p.is_active!==false&&['pending','needs_changes'].includes(p.review_status)):
     (!p.promoted_segment_id&&['pending','approved','needs_changes'].includes(p.review_status))
   ));
 }
 function isExplore(){
   const page=$('view-gps'),mine=$('d99-mine');
   return !!page&&!page.classList.contains('hidden')&&!page.hidden&&(!mine||mine.hidden);
 }
 function strip(){
   let p=$('dcs-v956-owner-panel');if(p)return p;
   const map=$('dcs-map'),host=map?.closest('.dcs-map-panel');
   if(!host||!map)return null;
   p=node('section',null);p.id='dcs-v956-owner-panel';p.setAttribute('aria-label','Mes segments visibles uniquement pour moi');
   host.insertBefore(p,map);return p;
 }
 function renderStrip(){
   const p=strip();if(!p)return;
   p.replaceChildren();p.hidden=!S.owner||!isExplore();
   if(p.hidden)return;
   const items=privateItems(),head=node('div',null,'v956-strip-head');
   head.append(node('strong',items.length+' de mes segments privés sur cette carte'));
   const toggle=node('button',S.show?'Masquer mes tracés':'Afficher mes tracés');toggle.type='button';
   toggle.onclick=()=>{S.show=!S.show;renderStrip();renderMap();};head.append(toggle);
   p.append(head);
   const desc=node('p','Tracés orange pointillés : uniquement visibles par toi. Les autres sportifs ne les voient pas tant qu ils ne sont pas publiés.','v956-owner-hint');p.append(desc);
   if(S.error)p.append(node('p','Mes traces indisponibles : '+S.error,'v956-owner-hint'));
   if(S.osmError)p.append(node('p','Segments OpenStreetMap privés : '+S.osmError,'v956-owner-hint'));
   if(!items.length&&!S.error){p.append(node('p','Aucun tracé privé en attente. Tes segments publics restent sur la carte commune.','v956-owner-hint'));return;}
   if(!S.show)return;
   const chips=node('div',null,'v956-owner-chips');
   for(const it of items.slice(0,100)){
     const lab=node('button',(it.kind==='garmin'?dir(it.direction)+' · ':'')+String(it.title||'Segment')+' · '+stateOf(it).title,'v956-owner-chip');
     lab.type='button';lab.dataset.state=it.review_status||'pending';lab.onclick=()=>openPrivate(it.id,it.kind);
     chips.append(lab);
   }
   p.append(chips);
 }
 function renderMap(){
   const context=ownContext(),map=context?.map;
   if(!map||!W.L||!isExplore()||context.mode!=='browse'||context.moderating||!S.show||!S.owner){
     if(S.layer){try{S.layer.remove();}catch(_){}S.layer=null;S.map=null;}return;
   }
   if(map!==S.map||!S.layer){
     if(S.layer){try{S.layer.remove();}catch(_){}}
     S.map=map;S.layer=W.L.layerGroup().addTo(map);
   }
   S.layer.clearLayers();
   for(const it of privateItems()){
     const color=it.review_status==='approved'?'#ffb35a':'#fa923b';
     const points=it.points.map(p=>[Number(p[0]),Number(p[1])]);
     const line=W.L.polyline(points,{color,weight:5,opacity:.93,dashArray:'10 8',interactive:true,className:'v956-owner-route'});
     const tool=node('span',(it.kind==='garmin'?dir(it.direction)+' · ':'')+it.title+' · '+stateOf(it).title);
     line.bindTooltip(tool,{sticky:true,direction:'top'});
     line.on('click',ev=>{if(ev.originalEvent)W.L.DomEvent.stopPropagation(ev.originalEvent);openPrivate(it.id,it.kind);});
     S.layer.addLayer(line);
     const start=W.L.circleMarker(points[0],{radius:6,color:'#fff',weight:2,fillColor:'#10b981',fillOpacity:1});
     start.bindTooltip('Départ privé · '+it.title);S.layer.addLayer(start);
     const end=W.L.circleMarker(points[points.length-1],{radius:6,color:'#fff',weight:2,fillColor:'#fb7185',fillOpacity:1});
     end.bindTooltip('Arrivée privée · '+it.title);S.layer.addLayer(end);
   }
 }
 async function ensureLeaflet(){
   if(W.L?.map)return W.L;
   if(S.loading)return S.loading;
   S.loading=new Promise((resolve,reject)=>{
     let script=D.getElementById('dcs-leaflet-js')||D.querySelector('script[src*="leaflet@1.9"]');
     const done=()=>W.L?.map?resolve(W.L):reject(Error('Bibliothèque Leaflet indisponible.'));
     const fail=()=>reject(Error('Chargement cartographique impossible.'));
     if(script){script.addEventListener('load',done,{once:true});script.addEventListener('error',fail,{once:true});if(W.L?.map)done();}
     else {
       if(!D.querySelector('link[href*="leaflet.css"]')){
         const link=node('link');link.rel='stylesheet';link.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';D.head.append(link);
       }
       script=node('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
       script.addEventListener('load',done,{once:true});script.addEventListener('error',fail,{once:true});D.head.append(script);
     }
     setTimeout(()=>{if(!W.L?.map)reject(Error('Délai de chargement de la carte dépassé.'));},13000);
   }).finally(()=>{S.loading=null;});
   return S.loading;
 }
 async function showPrivateFiche(it){
   if(S.modal){try{S.modal.close();}catch(_){}S.modal.remove();}
   if(S.detailMap){try{S.detailMap.remove();}catch(_){}S.detailMap=null;}
   const modal=node('dialog',null,'v956-dialog');S.modal=modal;
   const head=node('header',null,'v956-head'),title=node('div');
   title.append(node('h2',String(it.title||'Segment')));title.append(node('p',sport(it.sport)+' · '+fmt(it.distance_m)+(it.kind==='garmin'?' · Sens '+dir(it.direction):' · OpenStreetMap')));
   const close=node('button','Fermer ✕','v956-close');close.type='button';close.onclick=()=>modal.close();
   head.append(title,close);modal.append(head);
   const body=node('div',null,'v956-body');const st=stateOf(it);
   const status=node('div',st.title+' — '+st.desc,'v956-status');status.dataset.state=st.key;
   body.append(status);
   const stages=node('p','1. Segment enregistré ✓  ·  2. Validation : '+(it.review_status==='approved'?'effectuée ✓':st.title)+'  ·  3. Publication : '+(it.promoted_segment_id?'lien existant':it.public_requested?'accord donné, confirmation attendue':'non publique')+'  ·  4. Chronos : uniquement après vérification GPS.','v956-steps');
   body.append(stages);
   const tabs=node('div',null,'v956-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Fiche et classements du segment');
   const pane=node('div',null,'v956-pane');pane.setAttribute('role','tabpanel');
   let current='Segment',mapBox=null;
   const drawTab=kind=>{
     current=kind;for(const btn of tabs.children){const sel=btn.dataset.kind===kind;btn.setAttribute('aria-selected',String(sel));btn.tabIndex=sel?0:-1;}
     pane.replaceChildren();
     if(kind==='Segment'){
       const grid=node('div',null,'v956-layout'),gps=node('div',null,'v956-map');mapBox=gps;
       gps.id='v956-map-view-'+String(it.id).replace(/[^a-z0-9-]/gi,'');
       grid.append(gps);
       const details=node('div',null,'v956-data');
       for(const [name,value] of [
         ['Statut de modération',st.title],['Discipline',sport(it.sport)],
         ['Distance',fmt(it.distance_m)],['Direction',it.kind==='garmin'?dir(it.direction):'Trajet créé sur OpenStreetMap'],
         ['Créé le',when(it.created_at)],['Visibilité','Privé : accessible uniquement au créateur']]){
         const card=node('div');card.append(node('small',name),node('strong',value));details.append(card);
       }
       grid.append(details);pane.append(grid);
       if(it.review_note)pane.append(node('p','Message du modérateur : '+it.review_note,'v956-note'));
       pane.append(node('p','Ta fiche existe dès la création. Aucun chrono provisoire ou fictif n est affiché avant homologation.','v956-muted'));
       if(it.kind==='garmin'){
         const goto=node('button','Revenir à Mes segments pour gérer la publication','v956-action');
         goto.type='button';goto.onclick=()=>{modal.close();$('d99-tab-mine')?.click();};
         pane.append(goto);
       }
       const stamp=S.modal;
       ensureLeaflet().then(L=>{
         if(S.modal!==stamp||!modal.open||current!=='Segment'||!gps.isConnected)return;
         if(!valid(it.points)){gps.textContent='Trace GPS indisponible. Le segment reste enregistré.';return;}
         if(S.detailMap){try{S.detailMap.remove();}catch(_){}S.detailMap=null;}
         const map=L.map(gps,{zoomControl:true,scrollWheelZoom:false,preferCanvas:true});
         S.detailMap=map;L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
         const coords=it.points.map(p=>[Number(p[0]),Number(p[1])]);
         L.polyline(coords,{color:'#fb923c',weight:6,opacity:.96}).addTo(map);
         L.circleMarker(coords[0],{radius:8,color:'white',weight:2,fillColor:'#10b981',fillOpacity:1}).addTo(map).bindTooltip('Départ');
         L.circleMarker(coords[coords.length-1],{radius:8,color:'white',weight:2,fillColor:'#fb7185',fillOpacity:1}).addTo(map).bindTooltip('Arrivée');
         setTimeout(()=>{if(S.detailMap===map&&modal.open){try{map.invalidateSize({animate:false});map.fitBounds(L.latLngBounds(coords),{padding:[35,35],maxZoom:16,animate:false});}catch(_){}}},130);
       }).catch(e=>{if(gps.isConnected)gps.textContent='Impossible de charger la carte : '+String(e?.message||e);});
     }else{
       if(S.detailMap){try{S.detailMap.remove();}catch(_){}S.detailMap=null;}
       pane.append(node('h3',kind+' — '+CAPTIONS[kind]));
       pane.append(node('p',it.review_status==='approved'&&it.public_requested?
         'Segment approuvé et publication autorisée. Les classements restent indisponibles tant que la publication du sens et la vérification des passages GPS ne sont pas confirmées.':
         'Ce segment est bien créé, mais sa fiche est privée. Les classements seront consultables après validation, publication autorisée et vérification des passages GPS.','v956-note'));
       pane.append(node('p','Aucun temps, rang ou passage n est estimé depuis le tracé.','v956-muted'));
     }
   };
   for(const kind of TITLE){
     const b=node('button',kind);b.type='button';b.dataset.kind=kind;b.setAttribute('role','tab');
     b.onclick=()=>drawTab(kind);tabs.append(b);
   }
   body.append(tabs,pane);modal.append(body);D.body.append(modal);
   modal.addEventListener('close',()=>{if(S.detailMap){try{S.detailMap.remove();}catch(_){}S.detailMap=null;}if(S.modal===modal)S.modal=null;modal.remove();},{once:true});
   modal.showModal();drawTab('Segment');
 }
 async function openPrivate(id,kind){
   const owner=who();if(!owner)return false;
   await readMine(true);
   if(who()!==owner)return false;
   const p=S.items.find(x=>String(x.id)===String(id)&&(!kind||x.kind===kind));
   if(!p){W.alert('Ce segment privé ne peut pas être ouvert avec ce compte.');return false;}
   if(p.kind==='osm'||p.promoted_segment_id){
     const publicId=p.kind==='osm'?p.id:p.promoted_segment_id;
     try{
       $('d99-tab-explore')?.click();
       const ok=await W.DopamineCommunitySegments?.openSpecific?.(publicId);
       if(ok){D.querySelector('#dsv9-tabs [data-kind="Segment"]')?.click();setTimeout(()=>{$('dsv9-tabs')?.scrollIntoView({block:'start',behavior:'smooth'});},120);return true;}
     }catch(_){}
   }
   await showPrivateFiche(p);return true;
 }
 function addTitleLink(el,fn){
   if(!el||el.dataset.v956Link==='1')return;
   el.dataset.v956Link='1';const title=el.textContent;el.replaceChildren();
   const btn=node('button',title,'v956-title-link');btn.type='button';btn.setAttribute('aria-label','Ouvrir la fiche du segment '+title);
   btn.onclick=fn;el.append(btn);
 }
 function enhanceNames(){
   D.querySelectorAll('#v930-pairs .v930-pair-card').forEach(card=>{
     const heading=card.querySelector('h4.v930-pair-title');
     const first=card.querySelector('section.v930-direction[data-proposal-id]');
     if(heading&&first)addTitleLink(heading,()=>openPrivate(first.dataset.proposalId,'garmin'));
     card.querySelectorAll('section.v930-direction[data-proposal-id]').forEach(section=>{
       const strong=section.querySelector('.v930-dir-top strong');
       if(strong)addTitleLink(strong,()=>openPrivate(section.dataset.proposalId,'garmin'));
     });
   });
   D.querySelectorAll('#dcs-list article.dcs-segment-card').forEach(card=>{
     const heading=card.querySelector('h4'),action=card.querySelector('.dcs-card-footer button');
     if(heading&&action)addTitleLink(heading,()=>{
       action.click();D.querySelector('#dsv9-tabs [data-kind="Segment"]')?.click();
       setTimeout(()=>{$('dsv9-tabs')?.scrollIntoView({block:'start',behavior:'smooth'});},100);
     });
   });
 }
 function selectedPublic(event){
   const r=event.detail?.segment,h=$('dcs-map-title');
   if(!r||!h)return;
   if(h.dataset.v956NameClick!=='1'){
     h.dataset.v956NameClick='1';
     h.tabIndex=0;
     h.setAttribute('role','button');
     h.title='Ouvrir la fiche et les classements du segment';
     h.style.cursor='pointer';
     h.style.textDecoration='underline';
     h.style.textUnderlineOffset='3px';
     const go=()=>{D.querySelector('#dsv9-tabs [data-kind="Segment"]')?.click();$('dsv9-tabs')?.scrollIntoView({block:'start',behavior:'smooth'});};
     h.addEventListener('click',go);
     h.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
   }
 }
 function schedule(force){
   setTimeout(async()=>{
     if(!isExplore()||!who()){renderStrip();renderMap();return;}
     await readMine(!!force);
     renderStrip();renderMap();
     if(!ownContext()?.map){setTimeout(renderMap,350);setTimeout(renderMap,1200);}
   },160);
 }
 function init(){
   strip();enhanceNames();
   const mine=$('d99-mine'),list=$('dcs-list');
   if(mine)new MutationObserver(enhanceNames).observe(mine,{childList:true,subtree:true});
   if(list)new MutationObserver(enhanceNames).observe(list,{childList:true,subtree:true});
   D.addEventListener('dopamine:dcs-selected',selectedPublic);
   D.addEventListener('dopamine:dcs-browse',()=>schedule(false));
   D.addEventListener('dopamine:segment-review-updated',()=>{S.stamp=0;schedule(true);enhanceNames();});
   D.addEventListener('click',e=>{
     if(e.target?.closest?.('#d99-tab-explore,#dcs-refresh,#d99-mine-refresh,#nav-gps,#dcs-show-all,#dcs-create-toggle')){
       if(e.target.closest('#dcs-create-toggle')){if(S.layer){S.layer.remove();S.layer=null;S.map=null;}}
       schedule(true);
     }
   },true);
   W.addEventListener('dopamine:auth-changed',()=>{reset();schedule(true);});
   if(db()?.auth?.onAuthStateChange)db().auth.onAuthStateChange(()=>{reset();schedule(true);});
   schedule(false);
 }
 W.DopamineSegmentFicheV956=Object.freeze({version:'9.56',openPrivate,refresh:()=>readMine(true),showOnMap:()=>{S.show=true;renderStrip();renderMap();}});
 if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window,document);