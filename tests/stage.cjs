const {PGlite}=require('@electric-sql/pglite')
const assert=require('node:assert/strict')
;(async()=>{
 const db=new PGlite(),id='00000000-0000-4000-8000-000000000001'
 await db.exec("create role anon; create role authenticated; create schema auth;create table auth.users(id uuid primary key);insert into auth.users values ('"+id+"')")
 await db.exec(require('fs').readFileSync('sql/garmin-preparation.sql','utf8'))
 await db.exec("insert into ad_garmin_stage.links(owner_id,subject,vault_ref,active) values('"+id+"','s','ref',true)")
 const enqueue=async()=> (await db.query("select ad_garmin_stage.enqueue('s','42') as added")).rows[0].added
 assert.equal(await enqueue(),true)
 assert.equal(await enqueue(),false)
 await db.query("select ad_garmin_stage.freeze($1,'disconnect')",[id])
 assert.equal(await enqueue(),false)
 assert.equal((await db.query("select ad_garmin_stage.enqueue('s','43') as added")).rows[0].added,false)
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role)
  await assert.rejects(enqueue,/permission denied/)
  await db.exec('reset role')
 }
 await db.close()
 console.log('OK · replay, freeze, roles')
})().catch(e=>{console.error(e.message);process.exitCode=1})
