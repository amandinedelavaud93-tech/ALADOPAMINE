// Server-only preparation. No HTTP endpoint or Personal API fallback.
// Inputs must be normalized by a verified Garmin adapter. No Garmin wire format assumed.
export function business({auth,provider,store}) {
  async function owner(request) {
    const id=await auth.verifySession(request)
    if(typeof id!=='string'||!id.trim())throw Error('unauthorized')
    return id
  }
  return {
    async start(request) {
      const uid=await owner(request)
      await auth.requireFreshIntent(request,'connect')
      // Adapter owns PKCE and a short-lived, user-bound, single-use state.
      return provider.authorize(uid,['activity'])
    },
    async complete(request) {
      const uid=await owner(request)
      const grant=await provider.exchangeAndConsumeState(request,uid)
      if(!grant?.subject||!grant.vaultRef||!grant.scopes?.includes('activity'))throw Error('invalid_grant')
      return store.bindUnique(uid,grant.subject,grant.vaultRef)
    },
    async disconnect(request) {
      const uid=await owner(request)
      await auth.requireFreshIntent(request,'disconnect')
      // Freeze ingestion and durably queue remote revocation before contacting Garmin.
      const job=await store.freezeAndQueueRevocation(uid)
      if(job) {
        await provider.revoke(job.vaultRef)
        await store.finishRevocation(job.id)
      }
      return {connected:false}
    },
    async eraseRequest(request,scope) {
      const uid=await owner(request)
      if(!['garmin','account'].includes(scope))throw Error('scope')
      await auth.requireFreshIntent(request,'erase-'+scope)
      await store.freezeAndQueueErasure(uid,scope)
      return {status:'requested'}
    },
    async receive(request) {
      const event=await provider.verifyAndNormalize(request)
      if(!event?.verified||event.verified!==true||event.kind!=='activity')throw Error('unverified')
      const {subject,activityId}=event
      if(![subject,activityId].every(v=>typeof v==='string'&&v.trim()&&v.length<=200))throw Error('identity')
      // The store resolves the account via the active provider link. Never accept a client UID.
      return store.enqueueActive(subject,activityId)
    }
  }
}

// Classification only. New deliveries stay outside sessions, coach, feed and XP.
// Compare the full candidate set within the owner, including manual FIT, Strava and Zwift.
export function reconcile(incoming,rows) {
  const {uid,subject,activityId,sha256,sport,startMs,durationSec}=incoming
  if(![uid,subject,activityId].every(x=>typeof x==='string'&&x.trim()))throw Error('identity')
  const own=rows.filter(x=>x.uid===uid)
  const exact=own.filter(x=>(x.subject===subject&&x.activityId===activityId)||
    (typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)&&x.sha256===sha256))
  if(exact.length)return exact.length===1?'existing':'review'
  if(!sport||!Number.isSafeInteger(startMs)||!Number.isFinite(durationSec)||durationSec<=0)return 'review'
  for(const x of own) {
    if(!Number.isSafeInteger(x.startMs)||!Number.isFinite(x.durationSec)||x.durationSec<=0)return 'review'
    const overlap=Math.min(startMs+durationSec*1000,x.startMs+x.durationSec*1000)-Math.max(startMs,x.startMs)
    if(overlap>0||Math.abs(x.startMs-startMs)<=120000)return 'review'
  }
  return 'candidate'
}
