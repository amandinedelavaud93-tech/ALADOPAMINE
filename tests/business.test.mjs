import test from 'node:test'
import assert from 'node:assert/strict'
import {business,reconcile} from '../lib/garmin-business.mjs'
const a={uid:'one',subject:'s',activityId:'42',sport:'bike',startMs:10000000,durationSec:3000,sha256:'a'.repeat(64)}
test('owner isolation, replays, FIT, overlap and unknown timing',()=>{
 assert.equal(reconcile(a,[a]),'existing')
 assert.equal(reconcile(a,[{...a,uid:'two'}]),'candidate')
 assert.equal(reconcile(a,[{uid:'one',sha256:a.sha256}]),'existing')
 assert.equal(reconcile(a,[a,a]),'review')
 for(const source of ['Strava','Zwift','Garmin'])assert.equal(reconcile(a,[{uid:'one',source,startMs:a.startMs+90000,durationSec:3200}]),'review')
 assert.equal(reconcile(a,[{uid:'one'}]),'review')
})
test('unverified requests never enter queue',async()=>{
 const api=business({provider:{verifyAndNormalize:async()=>({verified:false})},auth:{verifySession:async()=>null}})
 await assert.rejects(api.receive({}),/unverified/)
 await assert.rejects(api.start({}),/unauthorized/)
})
test('freeze before remote failure and no cross-account erasure',async()=>{
 const calls=[]
 const api=business({auth:{verifySession:async()=>a.uid,requireFreshIntent:async()=>{}},
 provider:{revoke:async()=>{throw Error('offline')},verifyAndNormalize:async()=>({...a,kind:'activity',verified:true})},
 store:{freezeAndQueueRevocation:async uid=>{calls.push(uid);return {id:1,vaultRef:'ref'}},freezeAndQueueErasure:async(uid,s)=>calls.push(uid,s),enqueueActive:async(...ids)=>calls.push(...ids)}})
 await api.receive({uid:'two'})
 await assert.rejects(api.disconnect({}),/offline/)
 await api.eraseRequest({uid:'two'},'account')
 assert.deepEqual(calls,['s','42','one','one','account'])
})
