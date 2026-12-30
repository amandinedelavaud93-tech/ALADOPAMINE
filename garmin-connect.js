'use strict';
const byId=id=>document.getElementById(id);
const msg=byId('msg'),btn=byId('go'),yes=byId('yes'),agree=byId('agree');
const detail=byId('details84'),health=byId('health84');
const messages={health:'Le partage Santé Garmin est absent de la liaison. Décoche la santé ou renouvelle ton autorisation.',
 push:'Import indisponible. Le serveur doit encore être configuré pour recevoir les activités.',
 withdrawn:'Accès retiré. Recharge cette page et déconnecte Garmin avant de le reconnecter.',
 setup:'Connexion en préparation. La configuration Vercel est incomplète.',
 auth:'Connecte-toi sur l’accueil Dopamine, puis reviens ici dans le même navigateur.',
 invalid:'Retour invalide ou expiré. Reviens sur cette page sans paramètres pour recommencer.',
 permission:'Accès aux activités refusé. La liaison a été retirée.',
 cancel:'Connexion annulée chez Garmin.',
 verify:'Vérification incomplète. Vérifie les applications connectées chez Garmin et retire l’accès avant de réessayer.',
 already:'Compte déjà associé. Recharge cette page.',
 revoke:'Déconnexion non confirmée. Retire l’accès chez Garmin et contacte Marc pour effacer la liaison locale.',
 service:'Connexion non confirmée. Vérifie la configuration et les accès chez Garmin avant de réessayer.'
};
const prefs=byId('prefs'),sync=byId('sync'),feed=byId('feed'),save=byId('save');
sync.onchange=()=>{detail.disabled=health.disabled=feed.disabled=!sync.checked;if(!sync.checked)feed.checked=false};
save.onclick=()=>run('settings');
async function run(action){
  prefs.hidden=true;
  btn.hidden=agree.hidden=true;
  msg.textContent='Vérification…';
  try{
    // Même stockage de session que le client Supabase du site, sans copie persistante.
    const session=JSON.parse(localStorage.getItem('sb-fxqepxcojiexvfvehcnq-auth-token')||'null');
    if(!session?.access_token)throw Error('auth');
    const r=await fetch('/api/garmin/callback',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
      body:JSON.stringify({action,details:detail.checked,health:health.checked,sync:sync.checked,feed:feed.checked,consent:action==='settings'?sync.checked:yes.checked})});
    const result=await r.json();
    if(!r.ok && result.error==='verify' && result.stage){
      const labels={token:'Échange du code Garmin',identity:'Lecture du compte Garmin',permissions:'Lecture des autorisations Garmin',revoke:'Retrait de l’accès Garmin',encrypt:'Chiffrement local',save:'Enregistrement dans Supabase'};
      const stage=labels[result.stage]||'Vérification';
      const reason=Number.isInteger(result.reason)?'HTTP '+result.reason:({format:'format inattendu',timeout:'délai dépassé',network:'incident technique'}[result.reason]||'erreur');
      msg.textContent=stage+' — '+reason+'. Liaison non confirmée. Recharge la page pour vérifier son état. Si tu abandonnes la connexion, retire aussi l’accès dans Garmin Connect.';
      return;
    }
    if(!r.ok)throw Error(result.error);
    if(action==='start'){
      const u=new URL(result.url);
      if(u.origin!=='https://connect.garmin.com'||u.pathname!=='/oauth2Confirm')throw Error('service');
      location.assign(u.href);return;
    }
    const linked=result.linked;
    prefs.hidden=!linked;
    detail.checked=!!result.details;health.checked=!!result.health;sync.checked=!!result.sync;feed.checked=!!result.feed;sync.onchange();
    msg.textContent=linked?(result.sync?'Compte lié · import autorisé. '+(result.feed?'Partage demandé sous réserve des autorisations du Fil.':'Partage automatique de ces imports désactivé.'):'Compte lié · import désactivé. Coche tes choix et enregistre-les.'):'Aucune liaison enregistrée.';
    const states={private:'Séance enregistrée sans publication',posted:'Séance publiée',blocked:'Séance enregistrée, publication bloquée',match:'Séance proche déjà présente, import ignoré',permission:'Autorisation retirée. Déconnecte puis reconnecte Garmin.'};
    byId('last').textContent=(result.last?'Dernier traitement le '+new Date(result.last).toLocaleString('fr-FR')+' · ':'')+(states[result.outcome]||'Aucune nouvelle séance reçue.');
    agree.hidden=linked;yes.checked=false;btn.disabled=!linked;btn.hidden=false;
    yes.onchange=()=>{btn.disabled=!yes.checked};
    btn.textContent=linked?'Déconnecter Garmin':'Connecter Garmin';
    btn.onclick=()=>{if(!linked||confirm('Retirer l’accès Garmin et effacer la liaison ?'))run(linked?'disconnect':'start')};
  }catch(e){msg.textContent=messages[e.message]||messages.service}
}
const result=new URLSearchParams(location.search).get('result');
history.replaceState(null,'',location.pathname);
if(result&&result!=='finish')msg.textContent=messages[result]||messages.invalid;
else run(result||'status');


const copyId=byId('copyGarminId');
if(copyId)copyId.onclick=async()=>{
  const state=byId('copyState');
  copyId.disabled=true;
  state.textContent='Lecture…';
  try{
    const session=JSON.parse(localStorage.getItem('sb-fxqepxcojiexvfvehcnq-auth-token')||'null');
    if(!session?.access_token){state.textContent=messages.auth;return}
    const r=await fetch('/api/garmin/callback',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
      body:JSON.stringify({action:'myGarminId'})});
    if(!r.ok){state.textContent=[401,403].includes(r.status)?messages.auth:'Identifiant indisponible. Vérifie la liaison et le déploiement.';return}
    const {userId}=await r.json();
    if(typeof userId!=='string'||!userId.trim())throw Error();
    try{
      await navigator.clipboard.writeText(userId);
      state.textContent='Identifiant copié. Colle-le dans User ID sur Garmin API Tools.';
    }catch{state.textContent='Autorise le presse-papiers dans Chrome puis réessaie.'}
  }catch{state.textContent='Lecture impossible. Actualise la page puis réessaie.'}
  finally{copyId.disabled=false}
};
