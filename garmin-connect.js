'use strict';
const byId=id=>document.getElementById(id);
const msg=byId('msg'),btn=byId('go'),yes=byId('yes'),agree=byId('agree');
const messages={
 setup:'Connexion en préparation. La configuration Vercel est incomplète.',
 auth:'Connecte-toi sur l’accueil Dopamine, puis reviens ici dans le même navigateur.',
 pilot:'Ce test est réservé au compte pilote.',
 invalid:'Retour invalide ou expiré. Reviens sur cette page sans paramètres pour recommencer.',
 permission:'Accès aux activités refusé. La liaison a été retirée.',
 cancel:'Connexion annulée chez Garmin.',
 verify:'Vérification incomplète. Vérifie les applications connectées chez Garmin et retire l’accès avant de réessayer.',
 already:'Compte déjà associé. Recharge cette page.',
 revoke:'Déconnexion non confirmée. Retire l’accès chez Garmin et contacte Marc pour effacer la liaison locale.',
 service:'Connexion non confirmée. Vérifie la configuration et les accès chez Garmin avant de réessayer.'
};
async function run(action){
  btn.hidden=agree.hidden=true;
  msg.textContent='Vérification…';
  try{
    // Même stockage de session que le client Supabase du site, sans copie persistante.
    const session=JSON.parse(localStorage.getItem('sb-fxqepxcojiexvfvehcnq-auth-token')||'null');
    if(!session?.access_token)throw Error('auth');
    const r=await fetch('/api/garmin/callback',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
      body:JSON.stringify({action,consent:yes.checked})});
    const result=await r.json();
    if(!r.ok && result.error==='verify' && result.stage){
      const labels={token:'Échange du code Garmin',identity:'Lecture du compte Garmin',permissions:'Lecture des autorisations Garmin',revoke:'Retrait de l’accès Garmin',encrypt:'Chiffrement local',save:'Enregistrement dans Supabase'};
      const stage=labels[result.stage]||'Vérification';
      const reason=Number.isInteger(result.reason)?'HTTP '+result.reason:({format:'format inattendu',timeout:'délai dépassé',network:'incident technique'}[result.reason]||'erreur');
      msg.textContent=stage+' — '+reason+'. Liaison non confirmée. Recharge la page pour vérifier son état. Si tu abandonnes le test, retire aussi l’accès dans Garmin Connect.';
      return;
    }
    if(!r.ok)throw Error(result.error);
    if(action==='start'){
      const u=new URL(result.url);
      if(u.origin!=='https://connect.garmin.com'||u.pathname!=='/oauth2Confirm')throw Error('service');
      location.assign(u.href);return;
    }
    const linked=result.linked;
    msg.textContent=linked?'Liaison enregistrée. Synchronisation des activités inactive.':'Aucune liaison enregistrée.';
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
