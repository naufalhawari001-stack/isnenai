import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleChat,reserve} from './worker.mjs';
const request=(body,headers={})=>new Request('https://qa.example/api/chat',{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.10',...headers}});
function fixture(extra={}) {
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./rate-schema.sql',import.meta.url),'utf8'));
 const env={RATE_HMAC_KEY:'test-secret-not-production-0123456789abcdef',RATE_DB:{prepare(sql){const stmt=db.prepare(sql.replace(/\?(\d+)/g,'$p$1'));return {bind(...args){const p=Object.fromEntries(args.map((v,i)=>['$p'+(i+1),v]));return {first:async()=>stmt.get(p)}}}}},...extra};
 return {db,env};
}
const active={GEMINI_API_KEY:'TEST',GEMINI_FREE_ENABLED:'1',GEMINI_FREE_DAILY_LIMIT:'10',GEMINI_FREE_MULTIMODAL:'1'};
const noFetch=()=>assert.fail('unexpected upstream');
test('image command returns documented URL and no upstream',async()=>{
 const {env}=fixture();
 const r=await handleChat(request({message:'/gambar test'}),env,noFetch);
 assert.equal(r.status,200);
 const b=await r.json();assert.equal(b.generatedImageUrl,'https://image.pollinations.ai/prompt/test?width=512&height=512');assert.match(b.text,/Mencoba memuat/);assert.doesNotMatch(b.text,/selesai/);
});
test('missing key and key without verified enable flag never fetch',async()=>{
 assert.match((await (await handleChat(request({message:'halo'}),{},noFetch)).json()).text,/API Key/);
 assert.equal((await handleChat(request({message:'halo'}),{GEMINI_API_KEY:'TEST'},noFetch)).status,503);
});
test('mock Gemini multimodal, supported model and output cap',async()=>{
 const {env}=fixture(active);
 const mock=async(url,opts)=>{
   assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
   assert.equal(opts.headers['x-goog-api-key'],'TEST');
   const body=JSON.parse(opts.body);
   assert.equal(body.generationConfig.maxOutputTokens,768);
   assert.deepEqual(body.contents[0].parts,[{text:'describe'},{inlineData:{data:'AAAA',mimeType:'image/png'}}]);
   return Response.json({candidates:[{content:{parts:[{text:'private thought',thought:true},{text:'dummy response'}]}}]});
 };
 const r=await handleChat(request({message:'describe',imageBase64:'data:image/png;base64,AAAA',imageMimeType:'image/png'}),env,mock);
 assert.equal((await r.json()).text,'dummy response');
});
test('cross-origin, format, prompt caps and non-POST rejected',async()=>{
 assert.equal((await handleChat(request({message:'x'},{Origin:'https://other.example'}),{},noFetch)).status,403);
 assert.equal((await handleChat(request({message:123}),{},noFetch)).status,400);
 assert.equal((await handleChat(request({message:'a'.repeat(4001)}),{},noFetch)).status,413);
 assert.equal((await handleChat(request({message:'a'},{'Content-Length':'1000001'}),{},noFetch)).status,413);
 assert.equal((await handleChat(new Request('https://qa.example/api/chat'),{},noFetch)).status,405);
});
test('image prompt encoded, empty and long prompts rejected; rate guard',async()=>{
 const {env}=fixture();
 const r=await handleChat(request({message:'/gambar kucing & langit?'}),env,noFetch);
 assert.equal((await r.json()).generatedImageUrl,'https://image.pollinations.ai/prompt/kucing%20%26%20langit%3F?width=512&height=512');
 assert.equal((await handleChat(request({message:'/gambar   '}),env,noFetch)).status,400);
 assert.equal((await handleChat(request({message:'/gambar '+ 'x'.repeat(501)}),env,noFetch)).status,413);
 assert.equal((await handleChat(request({message:'/gambar repeat'}),env,noFetch)).status,429);
});
test('provider errors are counted and do not expose private payloads',async()=>{
 const {env}=fixture(active);
 const r=await handleChat(request({message:'halo'}),env,async()=>new Response('PRIVATE_ERROR',{status:429}));
 const b=await r.json();assert.match(b.text,/429/);assert.doesNotMatch(b.text,/PRIVATE_ERROR/);
 assert.equal((await handleChat(request({message:'halo'}),env,noFetch)).status,429);
});
test('atomic global and client limits, spacing and daily reset',async()=>{
 const {db,env}=fixture();
 const pol={day:3,gap:1000,clientDay:2,clientGap:2000};
 const a=request({});const b=request({}, {'CF-Connecting-IP':'192.0.2.11'});
 const t=Date.UTC(2026,11,31,1);
 const results=await Promise.all([reserve(a,env,'gemini',pol,t),reserve(b,env,'gemini',pol,t)]);
 assert.deepEqual(results.sort(),['allowed','limited']);
 assert.equal(await reserve(a,env,'gemini',pol,t+1000),'limited');
 assert.equal(await reserve(a,env,'gemini',pol,t+2000),'allowed');
 assert.equal(await reserve(a,env,'gemini',pol,t+4000),'limited');
 assert.equal(await reserve(b,env,'gemini',pol,t+4000),'allowed');
 assert.equal(await reserve(b,env,'gemini',pol,t+7000),'limited');
 const row=db.prepare('SELECT * FROM isnen_rate_limits').get();assert.equal(row.total,3);assert.doesNotMatch(row.clients,/192\.0\.2/);
 assert.equal(await reserve(a,env,'gemini',pol,t+86400000),'allowed');
 assert.equal(db.prepare('SELECT total FROM isnen_rate_limits').get().total,1);
});
test('missing IP/DB/HMAC fail closed; no provider request',async()=>{
 const {env}=fixture(active);
 assert.equal((await handleChat(request({message:'/gambar test'}),{},noFetch)).status,503);
 assert.equal((await handleChat(new Request('https://qa.example/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:'{"message":"halo"}'}),env,noFetch)).status,503);
 const req=request({message:'halo',imageBase64:'data:image/png;base64,AAAA'});
 assert.equal((await handleChat(req,{...env,GEMINI_FREE_MULTIMODAL:'0'},noFetch)).status,503);
 assert.equal((await handleChat(request({message:'halo',imageBase64:'data:image/png;base64,AAAA',imageMimeType:'image/jpeg'}),env,noFetch)).status,400);
});
