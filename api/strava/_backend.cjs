'use strict';
/**
 * A LA DOPAMINE - Adaptateur Strava server-side pour Vercel Node.js.
 * Aucun jeton Strava n'est transmis au navigateur ni stocke en localStorage.
 * Les acces via Supabase et le compte proprietaire sont verifies cote serveur.
 */
const crypto = require('node:crypto');

const TABLE = 'dopamine_strava_server_connections';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ATHLETE = /^[1-9]\d{0,19}$/;
const STRAVA_WEB = 'https://www.strava.com';
const MAX_JSON = 2000;
const TIMEOUT_MS = 11000;
class AppError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
function config() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const appUrl = process.env.DOPAMINE_APP_ORIGIN || process.env.STRAVA_APP_URL;
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  const encKeyText = process.env.DOPAMINE_STRAVA_ENCRYPTION_KEY;
  let encKey;
  try { encKey = Buffer.from(encKeyText || '', 'base64'); } catch (_) { encKey = Buffer.alloc(0); }

  // Diagnostic serveur uniquement : N'AFFICHE JAMAIS les valeurs, jetons ou secrets.
  // Le client recoit toujours le meme code generique server_not_configured.
  const failed = [];
  if (!url || !/^https:\/\/[\w.-]+\.supabase\.co\/?$/.test(url)) failed.push('SUPABASE_URL');
  if (!serviceKey) failed.push('SUPABASE_SECRET_KEY_or_SERVICE_ROLE_KEY');
  if (!authKey) failed.push('SUPABASE_ANON_KEY_or_PUBLISHABLE_KEY');
  if (!clientId || !/^\d+$/.test(clientId)) failed.push('STRAVA_CLIENT_ID');
  if (!clientSecret) failed.push('STRAVA_CLIENT_SECRET');
  if (encKey.length !== 32) failed.push('DOPAMINE_STRAVA_ENCRYPTION_KEY_format');
  if (!appUrl) failed.push('DOPAMINE_APP_ORIGIN_missing');
  let origin;
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (!['https:','http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          parsed.pathname !== '/' || parsed.search || parsed.hash ||
          (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1')) {
        throw Error('origin');
      }
      origin = parsed.origin;
    } catch (_) { failed.push('DOPAMINE_APP_ORIGIN_format'); }
  }
  if (failed.length) {
    console.error('[DOPAMINE Strava] Configuration invalide (NOMS SEULEMENT):', failed.join(', '));
    throw new AppError('server_not_configured',503);
  }
  return {url:url.replace(/\/$/,''),serviceKey,authKey,origin,clientId,clientSecret,encKey};
}
function noCache(res) {
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options','nosniff');
}
function json(res, status, value, headers={}) {
  noCache(res);
  for (const [k,v] of Object.entries(headers)) res.setHeader(k,v);
  res.status(status).json(value);
}
function respondError(res, error) {
  const status=error instanceof AppError?error.status:500;
  const code=error instanceof AppError?error.code:'service_unavailable';
  // Don't leak SQL, token or upstream errors to clients.
  json(res,status,{error:code});
}
function method(req,expected) {
  if(req.method!==expected)throw new AppError('method_not_allowed',405);
}
function sameOrigin(req,cfg) {
  const origin=req.headers?.origin;
  if(origin&&origin!==cfg.origin)throw new AppError('origin_not_allowed',403);
}
function body(req) {
  const raw=req.body;
  const size=Number(req.headers?.['content-length'] || 0);
  if(size>MAX_JSON)throw new AppError('request_invalid',413);
  if(raw==null)return {};
  if(typeof raw==='string'){
    if(raw.length>MAX_JSON)throw new AppError('request_invalid',413);
    try{return JSON.parse(raw);}catch(_){throw new AppError('request_invalid');}
  }
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||JSON.stringify(raw).length>MAX_JSON)throw new AppError('request_invalid');
  return raw;
}
async function timed(url,options={}){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),TIMEOUT_MS);
  try{return await fetch(url,{...options,signal:controller.signal,redirect:'error'});}
  catch(_){throw new AppError('request_timeout',504);}
  finally{clearTimeout(timer);}
}
async function safeJson(response){try{return await response.json();}catch(_){return null;}}
async function authenticatedUser(req,cfg){
  const authorization=req.headers?.authorization||'';
  if(!/^Bearer [A-Za-z0-9_.\-]+$/.test(authorization))throw new AppError('login_required',401);
  const response=await timed(cfg.url+'/auth/v1/user', {
    headers:{apikey:cfg.authKey,Authorization:authorization,Accept:'application/json'}
  });
  if(response.status===401||response.status===403)throw new AppError('login_required',401);
  if(!response.ok)throw new AppError('service_unavailable',503);
  const user=await safeJson(response);
  if(!UUID.test(String(user?.id||'')))throw new AppError('login_required',401);
  return String(user.id);
}
function dataUrl(cfg,uid,select='*'){
  const url=new URL(cfg.url+'/rest/v1/'+TABLE);
  url.searchParams.set('user_id','eq.'+uid);
  url.searchParams.set('select',select);
  url.searchParams.set('limit','1');
  return url;
}
function serviceHeaders(cfg,extra={}){
  // Supabase sb_secret_* keys are not JWTs: send only apikey for them.
  const headers={apikey:cfg.serviceKey,Accept:'application/json',...extra};
  if(cfg.serviceKey.startsWith('eyJ')) headers.Authorization='Bearer '+cfg.serviceKey;
  return headers;
}
async function dbGet(cfg,uid){
  const response=await timed(dataUrl(cfg,uid),{headers:serviceHeaders(cfg)});
  if(response.status===404)throw new AppError('storage_unavailable',503);
  if(!response.ok)throw new AppError('storage_unavailable',503);
  const records=await safeJson(response);
  if(!Array.isArray(records))throw new AppError('storage_unavailable',503);
  return records[0]||null;
}
async function dbPut(cfg, record){
  const url=new URL(cfg.url+'/rest/v1/'+TABLE);
  url.searchParams.set('on_conflict','user_id');
  const response=await timed(url,{
    method:'POST',headers:serviceHeaders(cfg,{
      'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=representation'
    }),body:JSON.stringify(record)
  });
  if(response.status===409)throw new AppError('connection_busy',409);
  if(!response.ok)throw new AppError('storage_unavailable',503);
  const data=await safeJson(response);
  return Array.isArray(data)?data[0]:null;
}
async function dbPatch(cfg,uid,version,change){
  const url=dataUrl(cfg,uid);
  url.searchParams.set('version','eq.'+version);
  const response=await timed(url,{method:'PATCH',headers:serviceHeaders(cfg,{
    'Content-Type':'application/json',Prefer:'return=representation'
  }),body:JSON.stringify(change)});
  if(!response.ok)throw new AppError('storage_unavailable',503);
  const data=await safeJson(response);
  return Array.isArray(data)?data[0]:null;
}
async function dbDelete(cfg,uid,connectionId){
  const url=dataUrl(cfg,uid);url.searchParams.set('connection_id','eq.'+connectionId);
  const response=await timed(url,{method:'DELETE',headers:serviceHeaders(cfg,{'Prefer':'return=representation'})});
  if(!response.ok)throw new AppError('storage_unavailable',503);
  const data=await safeJson(response);
  return Array.isArray(data)&&data.length>0;
}
function seal(cfg,text){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',cfg.encKey,iv);
  const ciphertext=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url');
}
function unseal(cfg,ciphertext){
  try{
    const encoded=Buffer.from(ciphertext,'base64url');
    if(encoded.length<29)throw Error('short');
    const iv=encoded.subarray(0,12),tag=encoded.subarray(12,28),encrypted=encoded.subarray(28);
    const decipher=crypto.createDecipheriv('aes-256-gcm',cfg.encKey,iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted),decipher.final()]).toString('utf8');
  }catch(_){throw new AppError('storage_unavailable',503);}
}
function oauthCookie(req){
  const str=String(req.headers?.cookie||'');
  const found=str.split(';').map(x=>x.trim()).find(x=>x.startsWith('dopa_strava_state='));
  return found?found.slice('dopa_strava_state='.length):'';
}
function cookieHeader(value,maxAge=600){
  return 'dopa_strava_state='+value+'; Path=/api/strava/callback; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;
}
function encodedState(cfg,obj){return seal(cfg,JSON.stringify(obj));}
function decodedState(cfg,encoded){
  const raw=unseal(cfg,encoded);let obj;
  try{obj=JSON.parse(raw);}catch(_){throw new AppError('oauth_state_invalid',400);}
  if(!UUID.test(String(obj.uid||''))||typeof obj.nonce!=='string'||obj.nonce.length<20||
    !Number.isSafeInteger(obj.exp)||obj.exp<Date.now()||obj.exp>Date.now()+11*60*1000){
    throw new AppError('oauth_state_invalid',400);
  }
  return obj;
}
function safeRedirect(res,cfg,state,reason){
  const u=new URL(cfg.origin+'/');u.searchParams.set('dopamine_strava',state);
  if(reason)u.searchParams.set('reason',reason);
  noCache(res);res.setHeader('Location',u.href);res.status(303).end();
}
function formatScopes(scopes){
  if(Array.isArray(scopes))return scopes.join(',');
  return String(scopes||'').trim();
}
function validAthlete(data){return ATHLETE.test(String(data?.athlete?.id||''));}
function validAuth(data){
  return typeof data?.access_token==='string'&&data.access_token.length>8&&
    typeof data?.refresh_token==='string'&&data.refresh_token.length>8&&
    Number.isSafeInteger(data.expires_at)&&data.expires_at>0;
}
async function exchange(cfg,params){
  const form=new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,...params});
  const response=await timed(STRAVA_WEB+'/oauth/token',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()
  });
  if(!response.ok){if(response.status===429)throw new AppError('provider_rate_limit',429);throw new AppError('reconnect_required',401);}
  const data=await safeJson(response);
  if(!validAuth(data))throw new AppError('reconnect_required',401);
  return data;
}
async function getValidAccess(cfg,row){
  // Une fonction serveur peut gerer une seule connexion a la fois;
  // la mise a jour optimiste evite qu'une reponse tardive ecrase un jeton plus recent.
  let current=row;
  for(let tries=0;tries<3;tries++){
    if(Number(current.expires_at) > Math.floor(Date.now()/1000)+180){
      return {row:current,access:unseal(cfg,current.access_encrypted)};
    }
    const token=unseal(cfg,current.refresh_encrypted);
    let next;
    try{next=await exchange(cfg,{grant_type:'refresh_token',refresh_token:token});}
    catch(e){
      // Une autre invocation peut avoir deja renouvele le jeton et invalide celui-ci.
      const refreshed=await dbGet(cfg,current.user_id);
      if(refreshed && Number(refreshed.version)>Number(current.version)) {current=refreshed;continue;}
      throw e;
    }
    const update=await dbPatch(cfg,current.user_id,current.version,{
      access_encrypted:seal(cfg,next.access_token),
      refresh_encrypted:seal(cfg,next.refresh_token),
      expires_at:next.expires_at,
      version:Number(current.version)+1,
      updated_at:new Date().toISOString()
    });
    if(update){current=update;return {row:current,access:next.access_token};}
    current=await dbGet(cfg,current.user_id);
    if(!current)throw new AppError('reconnect_required',401);
  }
  throw new AppError('connection_busy',409);
}
function allowedResource(resource){
  if(typeof resource!=='string'||resource.length>400)throw new AppError('resource_refused',400);
  let url;
  try{url=new URL(resource);}catch(_){throw new AppError('resource_refused',400);}
  if(url.origin!==STRAVA_WEB||url.hash||url.username||url.password)throw new AppError('resource_refused',400);
  const path=url.pathname;
  const params=url.searchParams;
  function exact(keys){return [...params.keys()].every(k=>keys.includes(k));}
  if(path==='/api/v3/athlete/activities'){
    if(!exact(['page','per_page'])||!/^\d+$/.test(params.get('page')||'1')||
      !/^\d+$/.test(params.get('per_page')||'30'))throw new AppError('resource_refused',400);
    const page=Number(params.get('page')||1),per=Number(params.get('per_page')||30);
    if(page<1||page>200||per<1||per>200)throw new AppError('resource_refused',400);
    return {url,kind:'list'};
  }
  const match=path.match(/^\/api\/v3\/activities\/([1-9]\d{0,19})(?:\/(zones|streams))?$/);
  if(!match)throw new AppError('resource_refused',400);
  const kind=match[2]||'detail';
  if(kind==='streams'){
    if(!exact(['keys','key_by_type'])||params.get('key_by_type')!=='true'||
      !/^[a-z_,]+$/.test(params.get('keys')||'')||
      [...(params.get('keys')||'').split(',')].some(s=>!['time','distance','latlng','altitude','velocity_smooth','heartrate','cadence','watts','temp'].includes(s))){
      throw new AppError('resource_refused',400);
    }
  }else if([...params.keys()].length)throw new AppError('resource_refused',400);
  return {url,kind,id:match[1]};
}
// The browser uses the original URL as a resource identifier. Only the server
// selects the destination for authenticated data requests. OAuth stays separate.
function stravaDataUrl(resource){
  const {url}=allowedResource(resource.href||resource);
  switch(process.env.DOPAMINE_STRAVA_ENDPOINT){
    case 'v3':
      url.pathname=url.pathname.slice('/api/v3'.length);
      url.hostname='v3.api.strava.com';
      break;
    case 'v3-with-prefix':
      url.hostname='v3.api.strava.com';
      break;
    // Unset, "current" or unknown: keep the validated www.strava.com URL.
  }
  return url.href;
}
async function stravaGet(url,access){
  const response=await timed(stravaDataUrl(url),{headers:{Authorization:'Bearer '+access,Accept:'application/json'}});
  if(response.status===429)throw new AppError('provider_rate_limit',429);
  if(response.status===401)throw new AppError('reconnect_required',401);
  if(response.status===403)throw new AppError('scope_missing',403);
  if(response.status===404)throw new AppError('resource_refused',400);
  if(!response.ok)throw new AppError('service_unavailable',502);
  return await safeJson(response);
}
function athleteOf(value){
  const raw=value?.athlete?.id_str??value?.athlete?.id;
  return raw==null?'':String(raw);
}
function checkAthlete(data,kind,athleteId){
  if(kind==='list'){
    if(!Array.isArray(data)||data.some(x=>athleteOf(x)!==athleteId))throw new AppError('activity_owner_mismatch',403);
  }else if(kind==='detail'){
    if(!data||athleteOf(data)!==athleteId)throw new AppError('activity_owner_mismatch',403);
  }
}
function expectedMatch(record,input){
  if(String(input?.expectedAthleteId||'')!==String(record.athlete_id)||
     !UUID.test(String(input?.expectedConnectionId||''))||
     String(input?.expectedConnectionId||'')!==String(record.connection_id)){
    throw new AppError('connection_changed',409);
  }
}
function ensureTokenCapabilities(record){
  if(!/(?:^|[\s,])activity:read(?:_all)?(?:$|[\s,])/.test(record.scope||''))throw new AppError('scope_missing',403);
}
async function withRoute(req,res,expected,fn){
  try{method(req,expected);const cfg=config();sameOrigin(req,cfg);return await fn(cfg);}
  catch(e){respondError(res,e);}
}
module.exports={
  AppError,config,body,json,withRoute,respondError,authenticatedUser,timed,
  dbGet,dbPut,dbDelete,seal,unseal,encodedState,decodedState,oauthCookie,cookieHeader,safeRedirect,
  exchange,validAuth,validAthlete,formatScopes,getValidAccess,allowedResource,stravaGet,checkAthlete,
  expectedMatch,ensureTokenCapabilities,athleteOf,TABLE,ATHLETE,UUID
};
