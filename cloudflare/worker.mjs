const json = (value, status=200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
const MAX_BYTES = 1000000; // Bound CPU, memory and payload before provider.
const MAX_PROMPT = 4000;
const MAX_IMAGE64 = 900000; // Base64, about 675 KiB decoded.
const MAX_OUTPUT_TOKENS = 768;
const RATE_SQL = `INSERT INTO isnen_rate_limits(scope,day,total,last_ms,clients)
VALUES (?1,?2,1,?3,json_object(?4,json_object('n',1,'t',?3)))
ON CONFLICT(scope) DO UPDATE SET
 day=excluded.day,
 total=CASE WHEN day<>excluded.day THEN 1 ELSE total+1 END,
 last_ms=excluded.last_ms,
 clients=CASE WHEN day<>excluded.day THEN excluded.clients ELSE
  json_set(clients,'$."'||?4||'"',json_object(
   'n',coalesce(json_extract(clients,'$."'||?4||'".n'),0)+1,'t',?3)) END
WHERE (day<>excluded.day OR total<?5)
 AND last_ms<=?3-?6
 AND (day<>excluded.day OR (
  coalesce(json_extract(clients,'$."'||?4||'".n'),0)<?7
  AND coalesce(json_extract(clients,'$."'||?4||'".t'),0)<=?3-?8))
RETURNING total`;
const encoder=new TextEncoder();
export async function reserve(request,env,scope,policy,now=Date.now()) {
  const ip=request.headers.get('CF-Connecting-IP');
  if(!ip||ip.length>64||!env.RATE_DB||typeof env.RATE_HMAC_KEY!=='string'||env.RATE_HMAC_KEY.length<32) return 'unavailable';
  try {
    const day=new Date(now).toISOString().slice(0,10);
    const key=await crypto.subtle.importKey('raw',encoder.encode(env.RATE_HMAC_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(day+':'+ip)));
    const client=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
    const row=await env.RATE_DB.prepare(RATE_SQL).bind(scope,day,now,client,policy.day,policy.gap,policy.clientDay,policy.clientGap).first();
    return row?'allowed':'limited';
  } catch { return 'unavailable'; }
}
function limitResponse(state,scope) {
  const text=scope==='classic'?'Batas gambar gratis: 3 per hari/klien, jeda 45 detik, dan 30 per hari untuk seluruh aplikasi. Coba lagi setelah jeda atau reset harian UTC.':'Batas chat gratis: 2 per hari/klien, jeda 60 detik, dan kuota harian bersama. Coba lagi setelah jeda atau reset harian UTC.';
  return state==='limited'?json({text},429):
  json({text:'Pembatas penggunaan sementara tidak tersedia. Silakan coba lagi nanti.'},503);
}
async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('empty');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new RangeError('body too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let pos = 0;
  for (const value of chunks) { body.set(value,pos); pos += value.length; }
  return JSON.parse(new TextDecoder().decode(body));
}

export async function handleChat(request,env,fetchGoogle=fetch) {
  if (request.method !== 'POST') return json({text:'Metode tidak diizinkan'},405);
  // Keep original same-origin browser flow. Direct non-browser API callers have no Origin.
  const origin=request.headers.get('Origin');
  if(origin && origin!==new URL(request.url).origin) return json({text:'Origin tidak diizinkan'},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||'')) return json({text:'Format permintaan harus JSON'},415);
  const length=Number(request.headers.get('content-length'));if(length>MAX_BYTES) return json({text:'Ukuran permintaan terlalu besar'},413);
  let body;
  try { body = await readJson(request); } catch(error) {
    return json({text:'Format atau ukuran permintaan tidak valid'},error instanceof RangeError?413:400);
  }
  if (!body || typeof body!=='object' || Array.isArray(body)) return json({text:'Format permintaan tidak valid'},400);
  const {message='', imageBase64, imageMimeType} = body;
  if(typeof message!=='string'||(imageBase64!=null&&typeof imageBase64!=='string')||(imageMimeType!=null&&typeof imageMimeType!=='string')) return json({text:'Format permintaan tidak valid'},400);
  if(message.length>MAX_PROMPT) return json({text:'Pesan maksimal 4000 karakter'},413);
  if(message.startsWith('/gambar ')) {
    const prompt = message.replace('/gambar ','').trim();
    if (!prompt || prompt === '.' || prompt === '..') return json({text:'Masukkan deskripsi gambar setelah /gambar.'},400);
    if(prompt.length>500) return json({text:'Deskripsi gambar maksimal 500 karakter.'},413);
    const quota=await reserve(request,env,'classic',{day:30,gap:1000,clientDay:3,clientGap:45000});
    if(quota!=='allowed') return limitResponse(quota,'classic');
    // Pollinations Free API Classic: the browser requests the image directly;
    // we have not generated or confirmed an image at this point.
    return json({text:'🎨 **Mencoba memuat gambar gratis.** Gambar menggunakan layanan Pollinations. Jika tidak tampil, layanan mungkin tidak tersedia atau mencapai batas. Maksimal 3 gambar per hari/klien, jeda 45 detik.',generatedImageUrl:'https://image.pollinations.ai/prompt/'+encodeURIComponent(prompt)+'?width=512&height=512'});
  }
  if(!env.GEMINI_API_KEY) return json({text:'Eror: API Key Gemini belum dipasang di server!'});
  // Gate remains disabled even after secret entry until account free quota is verified.
  const cap=Number(env.GEMINI_FREE_DAILY_LIMIT);
  if(env.GEMINI_FREE_ENABLED!=='1'||!Number.isInteger(cap)||cap<1||cap>10) return json({text:'Chat Gemini belum diaktifkan. Kuota gratis harus diverifikasi dahulu.'},503);
  const parts=[{text:message||(imageBase64?'Jelaskan gambar ini':'Halo')}];
  if(imageBase64) {
    const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageBase64);
    if(!match||match[2].length%4!==0||(imageMimeType&&imageMimeType!==match[1])) return json({text:'Gunakan gambar PNG, JPEG atau WebP yang valid.'},400);
    if(match[2].length>MAX_IMAGE64) return json({text:'Ukuran gambar terlalu besar (maksimal sekitar 675 KiB).'},413);
    if(env.GEMINI_FREE_MULTIMODAL!=='1') return json({text:'Analisis gambar belum diaktifkan. Kuota gratis gambar harus diverifikasi dahulu.'},503);
    parts.push({inlineData:{data:match[2],mimeType:match[1]}});
  }
  const quota=await reserve(request,env,'gemini',{day:cap,gap:60000,clientDay:2,clientGap:60000});
  if(quota!=='allowed') return limitResponse(quota,'gemini');
  try {
    const r = await fetchGoogle('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},
      body:JSON.stringify({contents:[{role:'user',parts}],generationConfig:{maxOutputTokens:MAX_OUTPUT_TOKENS}}),
      signal: AbortSignal.timeout(45000)
    });
    if(!r.ok) return json({text:'Eror Backend: layanan Gemini merespons '+r.status});
    const result=await r.json();
    const text=result.candidates?.[0]?.content?.parts?.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');
    return json({text:text||'Eror Backend: jawaban Gemini tidak tersedia'});
  } catch { return json({text:'Eror Backend: layanan Gemini belum dapat dihubungi'}); }
}
export default {
  async fetch(request,env) {
    if(new URL(request.url).pathname==='/api/chat') return handleChat(request,env);
    return env.ASSETS.fetch(request);
  }
};
