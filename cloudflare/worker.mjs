const json = (value, status=200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
const MAX_BYTES = 4500000; // Existing Vercel function payload limit.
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
  let body;
  try { body = await readJson(request); } catch(error) {
    return json({text:'Format atau ukuran permintaan tidak valid'},error instanceof RangeError?413:400);
  }
  if (!body || typeof body!=='object' || Array.isArray(body)) return json({text:'Format permintaan tidak valid'},400);
  const {message='', imageBase64, imageMimeType} = body;
  if(typeof message!=='string'||(imageBase64!=null&&typeof imageBase64!=='string')||(imageMimeType!=null&&typeof imageMimeType!=='string')) return json({text:'Format permintaan tidak valid'},400);
  if(message.startsWith('/gambar ')) {
    const prompt = message.replace('/gambar ','').trim();
    const seed = Math.floor(Math.random()*100000); // Non-security random image seed.
    return json({text:'🎨 **Isnen AI selesai menggambar!**\n\nBerikut hasil lukisan gratis untuk instruksi: *"'+prompt+'"*',generatedImageUrl:'https://image.pollinations.ai/p/'+encodeURIComponent(prompt)+'?width=512&height=512&seed='+seed+'&nologo=true'});
  }
  if(!env.GEMINI_API_KEY) return json({text:'Eror: API Key Gemini belum dipasang di server!'});
  const parts=[{text:message||(imageBase64?'Jelaskan gambar ini':'Halo')}];
  if(imageBase64) {
    const cleanImage=imageBase64.split(',')[1];
    if(!cleanImage) return json({text:'Format gambar tidak valid'},400);
    parts.push({inlineData:{data:cleanImage,mimeType:imageMimeType||'image/jpeg'}});
  }
  try {
    const r = await fetchGoogle('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},
      body:JSON.stringify({contents:[{role:'user',parts}]}),
      signal: AbortSignal.timeout(45000)
    });
    if(!r.ok) return json({text:'Eror Backend: layanan Gemini merespons '+r.status});
    const result=await r.json();
    const text=result.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('');
    return json({text:text||'Eror Backend: jawaban Gemini tidak tersedia'});
  } catch { return json({text:'Eror Backend: layanan Gemini belum dapat dihubungi'}); }
}
export default {
  async fetch(request,env) {
    if(new URL(request.url).pathname==='/api/chat') return handleChat(request,env);
    return env.ASSETS.fetch(request);
  }
};
