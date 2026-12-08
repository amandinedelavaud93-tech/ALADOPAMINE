/* A LA DOPAMINE V9.29 - Rapprochement de sources, sans suppression SQL.
 * Les seances, leurs IDs et leurs donnees GPS/FIT restent intactes.
 * Strava API ne sert JAMAIS aux segments ni au Coach IA.
 * Groupes automatiques seulement pour les paires certaines et non ambigues.
 * Les autres plateformes suivront le meme contrat de provenance.
 */
(function(root,doc){
  'use strict';
  if(root.DopamineUnifiedSourcesV929)return;
  const text=v=>String(v==null?'':v).trim();
  const id=s=>text(s&&s.id);
  const day=s=>text(s&&(
    s.date||s.startDateLocal||s.start_date_local||s.start_date||s.startDate
  )).slice(0,10);
  function sport(s){
    const value=text(s&&(s.sport||s.discipline||s.stravaSportType||s.sport_type)).toLowerCase();
    if(/^(run|running|trailrun|course|cap|virtualrun|trail|course à pied)$/.test(value))return 'course';
    if(/^(ride|virtualride|bike|cycling|biking|velo|vélo|gravelride|mountainbikeride)$/.test(value))return 'velo';
    if(/^(walk|hike|walking|marche|rando)$/.test(value))return 'marche';
    if(/^(swim|natation|openwaterswim)$/.test(value))return 'natation';
    return value;
  }
  function sourceKind(s){
    if(!s||typeof s!=='object')return 'unknown';
    const src=text(s.source).toLowerCase();
    const p=s.provenance||{};
    const manufacturer=text(s.deviceAttribution&&s.deviceAttribution.manufacturer||p.deviceAttribution&&p.deviceAttribution.manufacturer).toLowerCase();
    if(src==='direct_import'&&p.kind==='original_device_file'&&p.originalDeviceFile===true&&
      ['fit','gpx','tcx'].includes(text(s.importFormat||p.format).toLowerCase())){
      return manufacturer==='garmin'?'garmin_original':manufacturer==='zwift'?'zwift_original':
        manufacturer==='coros'?'coros_original':manufacturer==='polar'?'polar_original':
        manufacturer==='wahoo'?'wahoo_original':'personal_original';
    }
    if(src==='strava'||s.stravaActivityId!=null||/^strava_\d+$/.test(id(s)))return 'strava_api';
    if(src==='garmin_personal')return 'garmin_summary';
    if(['coros','polar','wahoo','zwift','rouvy'].includes(src))return src+'_api';
    if(src==='manual')return 'manual';
    return 'unknown';
  }
  const ORIGINAL=new Set(['garmin_original','zwift_original','coros_original','polar_original','wahoo_original','personal_original']);
  const PROVIDER=new Set(['strava_api','garmin_summary','coros_api','polar_api','wahoo_api','zwift_api','rouvy_api']);
  function original(s){return ORIGINAL.has(sourceKind(s));}
  function api(s){return PROVIDER.has(sourceKind(s));}
  function seconds(s){
    const secs=Number(s&&s.durationSeconds);
    if(Number.isFinite(secs)&&secs>0)return secs;
    const min=Number(s&&s.durationMinutes);
    if(Number.isFinite(min)&&min>0)return min*60;
    const raw=text(s&&s.duration);
    const hh=/^(\d{1,2}):(\d{2}):(\d{2})$/.exec(raw);
    if(hh)return (+hh[1])*3600+(+hh[2])*60+(+hh[3]);
    const h=Number((/(\d+)\s*h(?:eures?)?/i.exec(raw)||[])[1]||0);
    const m=Number((/(\d+)\s*min/i.exec(raw)||[])[1]||0);
    const sec=Number((/(\d+)\s*s(?:ec)?\b/i.exec(raw)||[])[1]||0);
    return h||m||sec?h*3600+m*60+sec:null;
  }
  function distance(s){
    for(const v of [s&&s.distanceKm,s&&s.distance_km]){
      const n=Number(v);
      if(Number.isFinite(n)&&n>0)return n;
    }
    const raw=s&&(s.distance!=null?s.distance:s.rawVal);
    const value=typeof raw==='number'?raw:Number(text(raw).replace(',','.').match(/[\d.]+/)?.[0]);
    return Number.isFinite(value)&&value>0?value:null;
  }
  function startSecond(s){
    for(const value of [
      s&&s.startTime,s&&s.start_time,s&&s.startDateLocal,
      s&&s.stravaSummary&&s.stravaSummary.startDateLocal,
      s&&s.stravaDetails&&s.stravaDetails.startDateLocal,
      s&&s.start_date_local
    ]){
      const m=/(?:^|T)([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/.exec(text(value));
      if(m)return (+m[1])*3600+(+m[2])*60+Number(m[3]||0);
    }
    return null;
  }
  function indoor(s){
    return s&&(s.isIndoor===true||s.trainer===true||
      /virtualride|virtualrun|indoor|home.trainer|zwift|rouvy|tapis/i.test(
        [s.stravaSportType,s.sport_type,s.terrain].map(text).join(' ')));
  }
  function candidate(a,b){
    if(!a||!b||!original(a)||!api(b)||id(a)===id(b))return null;
    if(a.user_id&&b.user_id&&text(a.user_id)!==text(b.user_id))return null;
    if(day(a)!==day(b)||!day(a)||sport(a)!==sport(b)||!sport(a))return null;
    if(!!indoor(a)!==!!indoor(b))return null;
    const at=startSecond(a),bt=startSecond(b),ad=distance(a),bd=distance(b),as=seconds(a),bs=seconds(b);
    if([at,bt,ad,bd,as,bs].some(v=>v===null||!Number.isFinite(v)))return null;
    const dt=Math.abs(at-bt),dd=Math.abs(ad-bd),ds=Math.abs(as-bs);
    const closeDist=dd<=Math.max(.03,Math.min(ad,bd)*.015);
    const closeDuration=ds<=Math.max(90,Math.min(as,bs)*.08);
    // Strava peut mesurer le temps en mouvement, Garmin le temps écoulé.
    // Même heure (±3 s) et même distance quasi exacte : accepter une pause, jamais deux séances ambiguës.
    const sameStartAndDistance=dt<=3&&dd<=Math.max(.01,Math.min(ad,bd)*.005);
    if(dt>30||!closeDist||(!closeDuration&&!(sameStartAndDistance&&ds<=Math.max(900,Math.min(as,bs)*.45))))return null;
    return Object.freeze({timeDifferenceSeconds:dt,distanceDifferenceKm:Number(dd.toFixed(5)),
      durationDifferenceSeconds:Math.round(ds),score:dt/30+dd/Math.max(.03,Math.min(ad,bd)*.015)+ds/Math.max(90,Math.min(as,bs)*.08)});
  }
  function analyze(input){
    const rows=Array.isArray(input)?input:[];
    const byGroup=new Map();
    for(let i=0;i<rows.length;i++){
      const s=rows[i];if(!s||(!original(s)&&!api(s)))continue;
      const key=day(s)+'|'+sport(s);
      if(!byGroup.has(key))byGroup.set(key,[]);
      byGroup.get(key).push(i);
    }
    const candidates=[];
    for(const indices of byGroup.values()){
      const main=indices.filter(i=>original(rows[i]));
      const providers=indices.filter(i=>api(rows[i]));
      for(const i of main)for(const j of providers){
        const c=candidate(rows[i],rows[j]);
        if(c)candidates.push({i,j,...c});
      }
    }
    const aCounts=new Map(),bCounts=new Map();
    for(const c of candidates){aCounts.set(c.i,(aCounts.get(c.i)||0)+1);bCounts.set(c.j,(bCounts.get(c.j)||0)+1);}
    const accepted=candidates.filter(c=>aCounts.get(c.i)===1&&bCounts.get(c.j)===1);
    const excluded=new Set(accepted.map(c=>c.j));
    const links=accepted.map(c=>Object.freeze({
      canonicalId:id(rows[c.i]),supplementId:id(rows[c.j]),
      canonicalSource:sourceKind(rows[c.i]),supplementSource:sourceKind(rows[c.j]),
      date:day(rows[c.i]),sport:sport(rows[c.i]),
      timeDifferenceSeconds:c.timeDifferenceSeconds,distanceDifferenceKm:c.distanceDifferenceKm,
      durationDifferenceSeconds:c.durationDifferenceSeconds
    }));
    return {
      rows:rows.filter((_,i)=>!excluded.has(i)),
      links:Object.freeze(links),
      uncertain:candidates.length-accepted.length,
      candidates:candidates.length
    };
  }
  function canonicalRows(rows){return analyze(rows).rows;}
  function isOriginalEligibleForCoach(s){
    // Verification de provenance d'origine. Ne jamais analyser une metrique Strava API.
    return original(s)&&s.provenance&&s.provenance.originalDeviceFile===true;
  }
  function isOriginalEligibleForSegment(s){
    return isOriginalEligibleForCoach(s)&&['course','velo'].includes(sport(s))&&!indoor(s);
  }
  function localDbIds(s){
    const out=[id(s),text(s&&s.supabaseId),text(s&&s.supabase_id)];
    const m=/^strava_(\d+)$/.exec(id(s));if(m)out.push('-'+m[1]);
    return out.filter(Boolean);
  }
  function resolution(rows){
    const report=analyze(rows),reference=new Map(),byId=new Map();
    for(const s of Array.isArray(rows)?rows:[])for(const v of localDbIds(s))byId.set(v,id(s));
    for(const entry of report.links){
      reference.set(entry.supplementId,entry.canonicalId);
      const original=(Array.isArray(rows)?rows:[]).find(s=>id(s)===entry.supplementId);
      for(const v of localDbIds(original))reference.set(v,entry.canonicalId);
    }
    function key(sessionId){
      const str=text(sessionId);
      return reference.get(str)||reference.get(byId.get(str))||byId.get(str)||str;
    }
    return {report,key,byId};
  }
  function groupFeedPosts(posts,sessions,owner){
    const incoming=Array.isArray(posts)?posts:[];
    const resolved=resolution(sessions),groups=[],sources=new Map();
    for(const entry of resolved.report.links){
      if(!sources.has(entry.canonicalId))sources.set(entry.canonicalId,new Set());
      sources.get(entry.canonicalId).add(entry.canonicalSource);
      sources.get(entry.canonicalId).add(entry.supplementSource);
    }
    for(const post of incoming){
      const mine=text(post.user_id)===text(owner);
      const canonical=mine?resolved.key(post.session_id):'';
      const originalSessionId=text(post.session_id);
      let matched=null;
      if(mine&&sources.has(canonical)){
        matched=groups.find(g=>g._canonicalId===canonical&&g.user_id===post.user_id&&
          g.audience===post.audience&&!g._sourceSessionIds.includes(originalSessionId));
      }
      if(!matched){
        const copy={...post,
          _canonicalId:canonical,_sourceSessionIds:[originalSessionId],
          _linkedPostIds:[text(post.id)],_sourceKinds:sources.has(canonical)?[...sources.get(canonical)]:[],
          _rawLikes:[...(post.likes||[])],likes:[...(post.likes||[])],
          comments:[...(post.comments||[])],_mergedPublicationComments:[]};
        groups.push(copy);continue;
      }
      matched._sourceSessionIds.push(originalSessionId);
      matched._linkedPostIds.push(text(post.id));
      matched._rawLikes.push(...(post.likes||[]));
      matched.comments.push(...(post.comments||[]));
      if(text(post.comment)&&post.comment!==matched.comment)matched._mergedPublicationComments.push(text(post.comment));
      // Prefer personal Garmin original publication as the displayed activity link.
      if(originalSessionId===canonical&&text(matched.session_id)!==canonical){
        for(const key of ['session_id','sport','title','distance','duration','elevation_m','photo_url'])
          matched[key]=post[key];
      }
    }
    for(const post of groups){
      const uniq=new Map();
      for(const like of post._rawLikes)if(like&&like.user_id!=null&&!uniq.has(text(like.user_id)))uniq.set(text(like.user_id),like);
      post.likes=[...uniq.values()];
      post.comments.sort((a,b)=>text(a.created_at).localeCompare(text(b.created_at)));
      post._fused=post._linkedPostIds.length>1;
    }
    return groups;
  }
  function renderSourceLabel(s,rows){
    const report=analyze(rows);
    const attached=report.links.filter(p=>p.canonicalId===id(s));
    if(!attached.length)return '';
    const names=[sourceKind(s),...attached.map(x=>x.supplementSource)]
      .map(k=>({garmin_original:'Garmin',strava_api:'Strava',zwift_original:'Zwift',
        polar_original:'Polar',coros_original:'COROS',wahoo_original:'Wahoo',
        garmin_summary:'Garmin Connect',personal_original:'Fichier personnel'})[k]||k);
    return [...new Set(names)].join(' + ');
  }
  function supplementaryText(session,rows){
    // Affichage prive uniquement. Jamais copie dans une mesure Garmin ou dans l'entree du Coach IA.
    const all=Array.isArray(rows)?rows:[],links=analyze(all).links.filter(p=>p.canonicalId===id(session));
    const details=[];
    for(const entry of links){
      if(entry.supplementSource!=='strava_api')continue;
      const strava=all.find(s=>id(s)===entry.supplementId);
      if(!strava)continue;
      const originalName=text(strava.title||strava.stravaSummary&&strava.stravaSummary.name);
      if(originalName&&originalName!==text(session.title))details.push('Titre Strava : '+originalName.slice(0,100));
      const info=strava.stravaSummary||{};
      if(Number.isFinite(Number(info.kudosCount))&&Number(info.kudosCount)>0)details.push(Number(info.kudosCount)+' kudos Strava');
      if(Number.isFinite(Number(info.commentCount))&&Number(info.commentCount)>0)details.push(Number(info.commentCount)+' commentaires Strava');
      if(text(info.deviceName))details.push('Appareil déclaré sur Strava : '+text(info.deviceName).slice(0,70));
    }
    return details.slice(0,4).join(' · ');
  }
  const apiPublic=Object.freeze({
    version:'9.29',sourceKind,original,api,candidate,analyze,canonicalRows,
    resolution,groupFeedPosts,renderSourceLabel,supplementaryText,
    coachEligible:isOriginalEligibleForCoach,segmentEligible:isOriginalEligibleForSegment
  });
  root.DopamineUnifiedSourcesV929=apiPublic;
  root.DopamineUnifiedSources=apiPublic;
  // Indicateur en lecture seule : aucune session ou interaction sociale modifiee.
  if(doc){
    function mount(){
      const target=doc.getElementById('ddq-results');
      if(!target||doc.getElementById('dun929-audit'))return;
      const button=doc.createElement('button');button.id='dun929-audit';button.type='button';
      button.textContent='Contrôler la fusion Garmin / Strava / autres';
      const output=doc.createElement('div');output.id='dun929-result';
      output.setAttribute('role','status');output.style.cssText='font-size:12px;line-height:1.55;margin-top:8px;white-space:pre-line';
      button.addEventListener('click',()=>{
        const rows=root.appData&&root.appData.sessionsHistory||[];
        const report=analyze(rows);
        output.textContent=report.links.length+' rapprochement(s) sûr(s) ; '+report.uncertain+
          ' rapprochement(s) à confirmer. '+report.rows.length+' activité(s) uniques sur '+rows.length+
          ' lignes conservées.\n'+report.links.slice(0,20).map(p=>p.date+' : '+p.canonicalSource+
          ' + '+p.supplementSource+' (heure ±'+p.timeDifferenceSeconds+' s)').join('\n')+
          '\nAucune ligne Supabase, aucun FIT, aucune publication ni interaction supprimée.';
      });
      target.insertAdjacentElement('afterend',button);button.insertAdjacentElement('afterend',output);
    }
    if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  }
})(window,typeof document==='undefined'?null:document);
