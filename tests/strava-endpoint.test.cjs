'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('../api/strava/_backend.cjs');
const current='https://www.strava.com/api/v3';
const future='https://v3.api.strava.com';

test('Strava destination is server-controlled and reversible',async t=>{
  const original=process.env.DOPAMINE_STRAVA_ENDPOINT;
  t.after(()=>{
    if(original===undefined)delete process.env.DOPAMINE_STRAVA_ENDPOINT;
    else process.env.DOPAMINE_STRAVA_ENDPOINT=original;
  });
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.redirect,'error');
    calls.push(String(url));
    return Response.json([]);
  });
  delete process.env.DOPAMINE_STRAVA_ENDPOINT;
  for(const [mode,base] of [[undefined,current],['v3',future],['v3-with-prefix',future+'/api/v3'],['current',current],['https://example.org',current]]){
    if(mode)process.env.DOPAMINE_STRAVA_ENDPOINT=mode;
    for(const path of ['/athlete/activities?per_page=30&page=2','/activities/42','/activities/42/zones','/activities/42/streams?keys=time%2Cdistance&key_by_type=true']){
      const {url}=B.allowedResource(current+path);
      await B.stravaGet(url,'test');
      assert.equal(calls.pop(),base+path);
      assert.equal(url.href,current+path);
    }
  }
  process.env.DOPAMINE_STRAVA_ENDPOINT='v3';
  for(const bad of [future+'/athlete/activities','https://example.org/api/v3/athlete/activities',current+'/athlete/activities?page=201',current+'/oauth/token']){
    await assert.rejects(B.stravaGet(bad,'test'),{code:'resource_refused'});
  }
  assert.equal(calls.length,0);
  await B.exchange({clientId:'1',clientSecret:'test'},{}).catch(()=>{});
  assert.deepEqual(calls,['https://www.strava.com/oauth/token']);
});
