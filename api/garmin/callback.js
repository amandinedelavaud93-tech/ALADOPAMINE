// Garmin Connect Starter • OAuth 2 PKCE
import {worker84,attach84} from './_detail84.js';
import receivePush from './_push.js';
import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
const origin='https://dopamine-teal.vercel.app', redirect_uri=origin+'/api/garmin/callback';
const page='/garmin-connect.html', name='__Host-adGarmin29';
const base='https://apis.garmin.com/partner-gateway/rest/user/';
const nonce=()=>randomBytes(32).toString('base64url');
function seal(key,label,obj){
  const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(label));
  return Buffer.concat([iv,c.update(JSON.stringify(obj)),c.final(),c.getAuthTag()]).toString('base64url');
}
function open(key,label,s){
  const b=Buffer.from(s,'base64url'),d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
  d.setAAD(Buffer.from(label));d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString());
}
async function request(url,options={}){
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(6000),redirect:'error'});
  if(!r.ok) throw Object.assign(Error('upstream'),{status:r.status});
  return r;
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  // Both paths share a single Vercel function. Push always verifies its own secret.
  const route = new URL(req.url,origin);
  if (route.pathname === '/api/garmin/push' || route.pathname.startsWith('/api/garmin/push/') || route.searchParams.get('ad75_delivery') === 'push' || req.query?.ad75_delivery === 'push') {
    return receivePush(req,res,(label,obj)=>seal(Buffer.from(process.env.GARMIN_KEY_HEX,'hex'),label,obj));
  }
  const reply=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))};
  const go=result=>{res.statusCode=303;res.setHeader('Location',page+'?result='+result);res.end()};
  const cookie=(v='',age=0)=>res.setHeader('Set-Cookie',name+'='+v+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Lax');
  // Remove surrounding paste whitespace before both OAuth steps.
  const client_id=(process.env.GARMIN_CLIENT_ID||'').trim();
  const client_secret=(process.env.GARMIN_CLIENT_SECRET||'').trim();
  let uid; const {
    GARMIN_KEY_HEX:hex,SUPABASE_ANON_KEY:anon}=process.env;
  const sup=(process.env.SUPABASE_URL||'').trim().replace(/\/+$/,'');
  const role=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
  const get=req.method==='GET';
  if(!get && req.method!=='POST')return reply(405,{error:'method'});
  if(!client_id||!client_secret||/[\r\n]/.test(client_id+client_secret)||!anon||!role||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(sup)||
    !/^[0-9a-f]{64}$/i.test(hex))
    return get?go('setup'):reply(503,{error:'setup'});
  const key=Buffer.from(hex,'hex');
  const token=async params=>{
    const v=await (await request('https://diauth.garmin.com/di-oauth2-service/oauth/token',{
      method:'POST',body:new URLSearchParams({client_id,client_secret,...params})})).json();
    if(!v.access_token||!v.refresh_token||!(v.expires_in>0))throw Error('tokens');
    return {access:v.access_token,refresh:v.refresh_token,expires:Date.now()+v.expires_in*1000};
  };
  if(!get&&req.body?.action==='worker84')return worker84(req,reply,{sup,role,key,open,seal,token});
  function flow(stage){
    const value=(req.headers.cookie||'').split('; ').find(x=>x.startsWith(name+'='));
    const f=open(key,stage,value?.slice(name.length+1));
    if((!get && f.uid!==uid)||Date.now()>f.until)throw Error('expired');
    return f;
  }
  if(get){
    try{
      const q=new URL(req.url,origin).searchParams,f=flow('start');
      if(q.get('state')!==f.state)return go('invalid');
      const code=q.get('code');
      if(!code||q.has('error')){cookie();return go('cancel')}
      if(code.length>1800)return go('invalid');
      cookie(seal(key,'finish',{...f,code}),120);
      return go('finish');
    }catch{return go('invalid')}
  }
  if(req.headers.origin!==origin||!req.headers.authorization?.startsWith('Bearer '))return reply(403,{error:'auth'});
  try{
    const me=await (await request(sup+'/auth/v1/user',{headers:{apikey:anon,Authorization:req.headers.authorization}})).json();
    if(!/^[a-f0-9-]{36}$/i.test(me.id))return reply(403,{error:'auth'});
    uid=me.id;
  }catch{return reply(401,{error:'auth'})}
  const action=req.body?.action;
  if(action==='attach84')return attach84(req,reply,{sup,role,uid});
  const db=(method,body)=>request(sup+'/rest/v1/ad_garmin_oauth29'+(method==='POST'?'':'?owner=eq.'+uid),{
    method,headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json'},body:JSON.stringify(body)});
  const garmin=(t,path,method='GET')=>request(base+path,{method,headers:{Authorization:'Bearer '+t.access}});
  try{
    const [row]=await (await db('GET')).json();
    const hash=id=>createHash('sha256').update(id).digest('hex');
    const status=r=>({linked:!!r,details:!!r?.details84,health:!!r?.health84,sync:!!r?.sync_since,feed:!!r?.feed_since,last:r?.received_at,outcome:r?.outcome});
    if(action==='myGarminId'){
      if(!row || row.owner!==uid)return reply(404,{error:'unlinked'});
      const {userId}=open(key,uid,row.sealed);
      if(typeof userId!=='string'||!userId.trim())return reply(409,{error:'invalid'});
      return reply(200,{userId});
    }
    if(action==='status')return reply(200,status(row));
    if(action==='settings' && row && typeof req.body.sync==='boolean' && typeof req.body.feed==='boolean'){
      const {sync,feed,consent}=req.body;
      if(sync&&row.outcome==='permission')return reply(403,{error:'withdrawn'});
      if(sync&&!/^[a-f0-9]{64}$/i.test(process.env.GARMIN_PUSH_SECRET||''))return reply(503,{error:'push'});
      if(sync&&!consent)return reply(400,{error:'invalid'});
      const t=open(key,uid,row.sealed);
      if(!t.userId||!t.permissions?.includes('ACTIVITY_EXPORT'))return reply(403,{error:'invalid'});
      const now=new Date().toISOString();
      if(sync&&req.body.health===true&&!t.permissions.includes('HEALTH_EXPORT'))return reply(403,{error:'health'});
      const patch={details84:sync&&req.body.details===true?(row.details84||now):null,health84:sync&&req.body.health===true?(row.health84||now):null,athlete_hash:hash(t.userId),sync_since:sync?(row.sync_since||now):null,
        feed_since:sync&&feed?(row.feed_since||now):null};
      await db('PATCH',patch);
      return reply(200,status((await (await db('GET')).json())[0]));
    }
    if(action==='disconnect'&&row){
      let t=open(key,uid,row.sealed);
      if(t.expires<Date.now()+600000){
        t={...t,...await token({grant_type:'refresh_token',refresh_token:t.refresh})};
        await db('PATCH',{sealed:seal(key,uid,t)});
      }
      try{await garmin(t,'registration','DELETE')}catch(e){if(e.status!==404)throw e}
      await db('DELETE');cookie();return reply(200,{linked:false});
    }
    if(row)return reply(409,{error:'already'});
    if(action==='start'&&req.body.consent===true){
      const verifier=nonce(),state=nonce();
      cookie(seal(key,'start',{uid,verifier,state,until:Date.now()+600000}),600);
      const query=new URLSearchParams({response_type:'code',client_id,redirect_uri,state,
        code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
      return reply(200,{url:'https://connect.garmin.com/oauth2Confirm?'+query});
    }
    if(action==='finish'){
      let f;
      try{f=flow('finish')}catch{return reply(400,{error:'invalid'})}
      cookie();
      let stage='token';
      try{
        const t=await token({grant_type:'authorization_code',code:f.code,code_verifier:f.verifier,redirect_uri});
        // Only retry idempotent Garmin reads on temporary network or server errors.
        async function read(path){
          for(let attempt=0;;attempt++){
            try{return await (await garmin(t,path)).json()}
            catch(e){
              if(attempt || !(e.status>=500 || e.name==='TimeoutError' || e.name==='TypeError'))throw e;
              await new Promise(resolve=>setTimeout(resolve,700));
            }
          }
        }
        stage='identity';
        const userId=(await read('id'))?.userId;
        if(typeof userId!=='string'||!userId.trim())throw Error('format');
        stage='permissions';
        const data=await read('permissions');
        const permissions=Array.isArray(data)?data:data?.permissions;
        if(!Array.isArray(permissions)||!permissions.every(p=>typeof p==='string'))throw Error('format');
        if(!permissions.includes('ACTIVITY_EXPORT')){
          stage='revoke';
          await garmin(t,'registration','DELETE');return reply(403,{error:'permission'});
        }
        stage='encrypt';
        const sealed=seal(key,uid,{...t,userId,permissions,notice:'2026-12-28'});
        stage='save';
        try{await db('POST',{owner:uid,sealed,athlete_hash:hash(userId)})}
        catch(e){
          // A timeout may happen after a committed insert. Never repeat the write.
          if(e.status && e.status<500)throw e;
          const rows=await (await db('GET')).json();
          if(rows[0]?.sealed!==sealed)throw e;
        }
        return reply(200,{linked:true});
      }catch(e){
        const reason=e.status||((e.name==='SyntaxError'||e.message==='format'||e.message==='tokens')?'format':e.name==='TimeoutError'?'timeout':'network');
        return reply(502,{error:'verify',stage,reason});
      }
    }
    return reply(400,{error:'invalid'});
  }catch{return reply(502,{error:action==='disconnect'?'revoke':'service'})}
}
