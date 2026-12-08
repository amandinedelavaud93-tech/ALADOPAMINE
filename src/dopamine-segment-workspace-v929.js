/* A LA DOPAMINE V9.29 : espace de creation de segment independant.
 * Ne sauvegarde, ne supprime ni ne modifie aucune seance/trace GPS.
 * Le formulaire de segment possede deja sa confirmation de soumission.
 */
(function(win,doc){
 'use strict';
 if(win.DopamineSegmentWorkspaceV929)return;
 const $=id=>doc.getElementById(id);
 const modal=$('edit-session-modal'),sheet=$('dopamine-session-sheet'),panel=$('v923-segment-panel');
 if(!modal||!sheet||!panel)return;
 const css=doc.createElement('link');css.rel='stylesheet';css.href='/src/dopamine-segment-workspace-v929.css';css.id='dsg929-workspace-css';doc.head.appendChild(css);
 let dirty=false,workspace=false,entryMode='edit',openedId='',savedScroll=0,appUser='';
 const currentId=()=>String(win.getActiveEditingSessionId?.()||win.currentEditingSessionId||'');
 const currentUser=()=>String((typeof activeUserId!=='undefined'?activeUserId:'')||'');
 const invalidate=()=>{
   const map=win.DopamineActivitySegmentV923?.getMap?.();
   if(map&&typeof map.invalidateSize==='function'){
     try{map.invalidateSize(false);}catch(error){console.warn('Actualisation carte segment :',error);}
   }
 };
 const bar=doc.createElement('div');bar.className='v929-segment-toolbar';
 const heading=doc.createElement('div'),title=doc.createElement('h2'),note=doc.createElement('p');
 title.textContent='Préparer un segment · Espace sécurisé';
 note.textContent='Carte en grand format · activité originale conservée · ni suppression ni enregistrement de séance ici.';
 heading.append(title,note);bar.append(heading);
 const back=doc.createElement('button');back.type='button';back.className='v929-segment-return';back.textContent='← Retour à mon activité';bar.append(back);panel.prepend(bar);
 function leave(options={}){
   if(!workspace)return true;
   if(options.confirm!==false&&!win.confirm('Quitter la création de segment ? La portion non soumise ne sera pas enregistrée.'))return false;
   workspace=false;modal.classList.remove('v929-segment-workspace');delete modal.dataset.v929SegmentWorkspace;
   const previous=sheet.querySelector('.ad-tab[data-tab="apercu"]');
   if(previous)previous.click();
   if(entryMode==='inspect'&&typeof win.setDopamineSheetMode==='function')win.setDopamineSheetMode('inspect');
   const dialog=modal.querySelector('.edit-session-dialog');if(dialog)dialog.scrollTop=savedScroll;
   win.requestAnimationFrame(invalidate);
   return true;
 }
 function enter(){
   if(workspace)return true;
   if(!currentId()||!currentUser()){
     win.alert('Connecte-toi et ouvre une activité personnelle avant de créer un segment.');return false;
   }
   if(dirty){
     win.alert('Des modifications de la séance ne sont pas enregistrées. Enregistre-les ou annule-les, puis rouvre cette activité avant de créer le segment.');
     return false;
   }
   openedId=currentId();appUser=currentUser();
   entryMode=modal.dataset.sheetMode||'edit';
   savedScroll=modal.querySelector('.edit-session-dialog')?.scrollTop||0;
   // Consultation des donnees autorisee, mais les curseurs du segment doivent
   // rester utilisables. Les actions de seance restent cachees par CSS.
   if(entryMode==='inspect'&&typeof win.setDopamineSheetMode==='function')win.setDopamineSheetMode('edit');
   workspace=true;modal.classList.add('v929-segment-workspace');modal.dataset.v929SegmentWorkspace='true';
   modal.scrollTop=0;const dialog=modal.querySelector('.edit-session-dialog');if(dialog)dialog.scrollTop=0;
   win.requestAnimationFrame(()=>win.requestAnimationFrame(invalidate));
   return true;
 }
 back.addEventListener('click',()=>leave());
 const formChange=event=>{
   if(workspace||!modal.contains(event.target)||!event.target.matches?.('input,textarea,select'))return;
   if(event.target.closest('#v923-segment-panel'))return;
   dirty=true;
 };
 doc.addEventListener('input',formChange,true);
 doc.addEventListener('change',formChange,true);
 // Capturing listener blocks the old tab action before it swaps panels.
 doc.addEventListener('click',event=>{
   const tab=event.target.closest?.('#dopamine-session-sheet .ad-tab[data-tab="segment-creation"]');
   if(!tab)return;
   if(!currentId()||!currentUser()||dirty){
     event.preventDefault();event.stopImmediatePropagation();
     if(dirty)win.alert('Avant de créer un segment, enregistre ou annule les modifications de cette séance, puis rouvre-la. Aucun GPS ne sera perdu.');
     else win.alert('Ouvre une activité personnelle depuis ton compte avant de créer un segment.');
   }
 },true);
 doc.addEventListener('click',event=>{
   if(!event.target.closest?.('#dopamine-session-sheet .ad-tab[data-tab="segment-creation"]'))return;
   if(panel.classList.contains('is-active'))enter();
 });
 // A new activity or a hidden activity card must not inherit the previous workspace.
 const visibility=new MutationObserver(()=>{
   const visible=modal.getClientRects().length>0&&win.getComputedStyle(modal).display!=='none';
   const nextId=currentId(),nextUser=currentUser();
   if(workspace&&(!visible||!nextId||nextId!==openedId||nextUser!==appUser)){
     workspace=false;modal.classList.remove('v929-segment-workspace');delete modal.dataset.v929SegmentWorkspace;
   }
   if(!visible){dirty=false;openedId='';appUser='';return;}
   if(!workspace&&nextId&&nextId!==openedId){dirty=false;openedId=nextId;appUser=nextUser;}
 });
 visibility.observe(modal,{attributes:true,attributeFilter:['style','data-session-id','class']});
 // Defence supplementaire si la feuille CSS du mode segment ne charge pas :
 // impossible de sauvegarder, supprimer ou fermer la seance avec un clic accidentel.
 doc.addEventListener('click',event=>{
   if(!workspace)return;
   if(event.target.closest?.('#ad-save-btn,#ad-delete-btn,#dv7-save-top,#edit-session-close-btn,#dopamine-sheet-toggle-btn')){
     event.preventDefault();event.stopImmediatePropagation();
   }
 },true);
 doc.addEventListener('submit',event=>{
   if(workspace&&event.target.closest?.('#edit-session-form')){
     event.preventDefault();event.stopImmediatePropagation();
   }
 },true);
 doc.addEventListener('keydown',event=>{
   if(event.key!=='Escape'||!workspace)return;
   event.preventDefault();event.stopImmediatePropagation();leave();
 },true);
 win.addEventListener('resize',()=>{if(workspace)win.requestAnimationFrame(invalidate);});
 win.DopamineSegmentWorkspaceV929=Object.freeze({
   version:'9.29',enter,leave,isActive:()=>workspace,
   hasUnsavedSessionChanges:()=>dirty,refreshMap:invalidate
 });
})(window,document);
