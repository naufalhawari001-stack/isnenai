import test from 'node:test';
import assert from 'node:assert/strict';
import {handleChat} from './worker.mjs';
const request=(body,headers={})=>new Request('https://qa.example/api/chat',{method:'POST',body:JSON.stringify(body),headers});
test('image command no upstream fetch',async()=>{
 const r=await handleChat(request({message:'/gambar test'}),{},()=>assert.fail('upstream'));
 const b=await r.json();
 assert.equal(r.status,200);assert.equal(b.generatedImageUrl,'https://image.pollinations.ai/prompt/test?width=512&height=512');assert.match(b.text,/Mencoba memuat/);assert.doesNotMatch(b.text,/selesai/);
});
test('missing key no upstream fetch',async()=>{
 const r=await handleChat(request({message:'halo'}),{},()=>assert.fail('upstream'));
 assert.match((await r.json()).text,/API Key/);
});
test('Gemini text and multimodal contract',async()=>{
 const mock=async(url,opts)=>{
   assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
   assert.equal(opts.headers['x-goog-api-key'],'TEST');
   const parts=JSON.parse(opts.body).contents[0].parts;
   assert.deepEqual(parts,[{text:'describe'},{inlineData:{data:'AAAA',mimeType:'image/png'}}]);
   return Response.json({candidates:[{content:{parts:[{text:'not output',thought:true},{text:'dummy response'}]}}]});
 };
 const r=await handleChat(request({message:'describe',imageBase64:'data:image/png;base64,AAAA',imageMimeType:'image/png'}),{GEMINI_API_KEY:'TEST'},mock);
 assert.equal((await r.json()).text,'dummy response');
});
test('cross-origin, malformed and non-POST rejected',async()=>{
 assert.equal((await handleChat(request({message:'x'},{Origin:'https://other.example'}),{})).status,403);
 assert.equal((await handleChat(request({message:123}),{})).status,400);
 assert.equal((await handleChat(new Request('https://qa.example/api/chat'),{})).status,405);
});

test('image prompt encoded and empty prompt rejected without generation',async()=>{
 const noFetch=()=>assert.fail('upstream');
 const r=await handleChat(request({message:'/gambar kucing & langit?'}),{},noFetch);
 assert.equal((await r.json()).generatedImageUrl,'https://image.pollinations.ai/prompt/kucing%20%26%20langit%3F?width=512&height=512');
 const empty=await handleChat(request({message:'/gambar   '}),{},noFetch);
 assert.equal(empty.status,400);assert.equal((await empty.json()).generatedImageUrl,undefined);
});
test('provider errors do not expose private payloads',async()=>{
 const r=await handleChat(request({message:'halo'}),{GEMINI_API_KEY:'TEST'},async()=>new Response('PRIVATE_ERROR',{status:429}));
 const b=await r.json();assert.match(b.text,/429/);assert.doesNotMatch(b.text,/PRIVATE_ERROR/);
});
