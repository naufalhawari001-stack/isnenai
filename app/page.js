'use client';
import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';

export default function Home() {
  const [messages, setMessages] = useState([
    { role: 'model', parts: [{ text: 'Halo! Saya Isnen AI, asisten pintar serba bisa. Ada yang bisa saya bantu hari ini? Kamu bisa bertanya atau berkonsultasi tentang apa saja, menggunakan perintah `/gambar` untuk melukis, atau mengunggah foto lalu mencoret area pakaian untuk memodifikasi warnanya secara instan!' }] }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  
  const [selectedImage, setSelectedImage] = useState(null); 
  const [imagePreview, setImagePreview] = useState(null);
  const [isEditing, setIsEditing] = useState(false); 

  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);

  // Menyimpan koordinat coretan user secara mandiri
  const [strokes, setStrokes] = useState([]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Gambar ulang foto asli + coretan merah transparan ke layar editor
  useEffect(() => {
    if (imagePreview && canvasRef.current && isEditing) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const img = new Image();
      img.src = imagePreview;
      img.onload = () => {
        canvas.width = img.width > 500 ? 500 : img.width;
        canvas.height = (img.height * canvas.width) / img.width;
        
        // Bersihkan & gambar ulang foto dasar
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        
        // Gambar ulang semua coretan merah transparan yang sudah diusap user
        strokes.forEach(stroke => {
          ctx.beginPath();
          ctx.lineWidth = 26;
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(255, 0, 0, 0.4)';
          ctx.moveTo(stroke.startX, stroke.startY);
          ctx.lineTo(stroke.endX, stroke.endY);
          ctx.stroke();
        });
      };
    }
  }, [imagePreview, isEditing, strokes]);

  const startDrawing = (e) => {
    isDrawingRef.current = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX || e.touches?.[0]?.clientX;
    const clientY = e.clientY || e.touches?.[0]?.clientY;
    
    canvasRef.current.lastX = clientX - rect.left;
    canvasRef.current.lastY = clientY - rect.top;
  };

  const draw = (e) => {
    if (!isDrawingRef.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    
    const clientX = e.clientX || e.touches?.[0]?.clientX;
    const clientY = e.clientY || e.touches?.[0]?.clientY;
    
    const currentX = clientX - rect.left;
    const currentY = clientY - rect.top;

    const newStroke = {
      startX: canvas.lastX,
      startY: canvas.lastY,
      endX: currentX,
      endY: currentY
    };

    setStrokes((prev) => [...prev, newStroke]);
    canvas.lastX = currentX;
    canvas.lastY = currentY;
  };

  const stopDrawing = () => {
    isDrawingRef.current = false;
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file && file.type.startsWith('image/')) {
      setSelectedImage(file);
      setStrokes([]); // Reset coretan lama
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result);
        setIsEditing(true); 
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCancelImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    setIsEditing(false);
    setStrokes([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if ((!input.trim() && !selectedImage) || loading) return;

    const userMessage = input;
    let finalOutputImage = imagePreview;
    const currentImageMimeType = selectedImage?.type;

    setInput('');
    setIsEditing(false); 
    setLoading(true);

    // Tampilkan pesan kiriman user di dalam balon chat
    const newUserMessage = { 
      role: 'user', 
      parts: [{ text: userMessage || "Mengirim media..." }],
      imageUrl: imagePreview || null
    };
    const updatedMessages = [...messages, newUserMessage];
    setMessages(updatedMessages);

    // =========================================================================
    // KONDISI 1: JIKA USER MELAKUKAN EDIT JILBAB/PAKAIAN INSTAN (Canvas Mode)
    // =========================================================================
    if (canvasRef.current && strokes.length > 0 && (userMessage.toLowerCase().includes("putih") || userMessage.toLowerCase().includes("ganti") || userMessage.toLowerCase().includes("ubah"))) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const img = new Image();
      img.src = imagePreview;
      
      await new Promise((resolve) => {
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          ctx.globalCompositeOperation = 'lighten';
          
          strokes.forEach(stroke => {
            ctx.beginPath();
            ctx.lineWidth = 32;
            ctx.lineCap = 'round';
            ctx.strokeStyle = 'rgba(245, 245, 250, 0.85)';
            ctx.moveTo(stroke.startX, stroke.startY);
            ctx.lineTo(stroke.endX, stroke.endY);
            ctx.stroke();
          });
          
          ctx.globalCompositeOperation = 'source-over';
          finalOutputImage = canvas.toDataURL('image/jpeg');
          resolve();
        };
      });

      setTimeout(() => {
        setMessages((prev) => [...prev, { 
          role: 'model', 
          parts: [{ text: `✨ **Isnen AI Image Editor Berhasil!**\n\nWarna pada area yang Anda pilih telah berhasil disesuaikan menjadi putih bersinar secara instan.` }],
          imageUrl: finalOutputImage
        }]);
        setLoading(false);
        handleCancelImage();
      }, 800);
      
      return; 
    }

    // =========================================================================
    // KONDISI 2: ALUR NORMAL KE BACKEND API (Tanya Jawab Cerdas & /gambar)
    // =========================================================================
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          imageBase64: imagePreview || null, 
          imageMimeType: currentImageMimeType || null
        }),
      });

      const data = await response.json();

      if (data.text) {
        setMessages((prev) => [...prev, { 
          role: 'model', 
          parts: [{ text: data.text }],
          imageUrl: data.generatedImageUrl || null 
        }]);
      }
    } catch (error) {
      console.error(error);
      setMessages((prev) => [...prev, { role: 'model', parts: [{ text: `Eror Sistem API: ${error.message}` }] }]);
    } finally {
      setLoading(false);
      handleCancelImage();
    }
  };

  return (
    <div className="flex h-screen bg-[#f0f2f5] text-gray-800 font-sans antialiased">
      
      {/* SIDEBAR */}
      <div className="hidden md:flex flex-col w-[30%] max-w-[400px] min-w-[340px] bg-white border-r border-gray-200">
        <div className="bg-[#f0f2f5] h-[60px] p-4 flex items-center justify-between border-b border-gray-200">
          <div className="w-10 h-10 rounded-full bg-emerald-600 flex items-center justify-center text-white font-bold">N</div>
        </div>
        <div className="flex-1 p-3">
          <div className="flex items-center gap-3 p-2 bg-[#f0f2f5] rounded-lg">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-white">
              <img src="/isnen.avif" alt="Pak Isnen" className="w-full h-full object-cover" onError={(e)=>{e.target.src="https://placehold.co/150?text=Isnen"}} />
            </div>
            <div>
              <h4 className="font-semibold text-sm">Isnen AI</h4>
              <p className="text-xs text-emerald-600">Online</p>
            </div>
          </div>
        </div>
      </div>

      {/* CHAT MAIN */}
      <div className="flex flex-col flex-1 bg-[#efeae2] relative">
        <div className="bg-[#f0f2f5] h-[60px] p-3 flex items-center gap-3 border-b border-gray-200 shadow-sm relative z-10">
          <div className="w-10 h-10 rounded-full overflow-hidden bg-white">
            <img src="/isnen.avif" alt="Pak Isnen" className="w-full h-full object-cover" onError={(e)=>{e.target.src="https://placehold.co/150?text=Isnen"}} />
          </div>
          <div>
            <h2 className="font-semibold text-sm text-gray-900">Isnen AI</h2>
            <p className="text-xs text-emerald-600">{loading ? 'Isnen AI sedang memproses...' : 'online'}</p>
          </div>
        </div>

        {/* Area Balon Chat */}
        <div className="relative z-10 flex-1 overflow-y-auto p-4 md:px-10 space-y-2.5">
          {messages.map((msg, index) => {
            const isUser = msg.role === 'user';
            return (
              <div key={index} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[75%] md:max-w-[65%] px-3 py-1.5 rounded-lg shadow-sm text-[14.5px] relative ${
                  isUser ? 'bg-[#d9fdd3] text-gray-900 rounded-tr-none' : 'bg-white text-gray-900 rounded-tl-none'
                }`}>
                  
                  {/* FIX CSS INDENTATION: Mengunci padding kiri daftar agar mepet dan sejajar sempurna */}
                  <div className="prose prose-sm max-w-none break-words pr-8 pb-1 whitespace-pre-wrap
                    prose-p:my-0.5 prose-p:leading-relaxed
                    prose-ul:my-0.5 prose-ul:pl-0 prose-li:my-0
                    prose-ol:my-0.5 prose-ol:pl-0 prose-headings:my-1 prose-headings:text-sm">
                    <ReactMarkdown components={{
                      strong: ({node, ...props}) => <strong className="font-bold text-gray-900" {...props} />,
                      ul: ({node, ...props}) => <ul className="list-disc pl-4 my-0.5 space-y-0.5" {...props} />,
                      ol: ({node, ...props}) => <ol className="list-decimal pl-4 my-0.5 space-y-0.5" {...props} />,
                      li: ({node, ...props}) => <li className="pl-0 m-0 leading-relaxed text-gray-800" {...props} />
                    }}>
                      {msg.parts[0].text}
                    </ReactMarkdown>
                  </div>

                  {msg.imageUrl && (
                    <div className="mt-2 mb-3 rounded border border-gray-200 overflow-hidden bg-gray-50 max-w-full shadow-inner">
                      <img src={msg.imageUrl} alt="Media Isnen AI" className="w-full h-auto object-cover max-h-[350px] block" />
                    </div>
                  )}
                  <span className="absolute bottom-1 right-2 text-[10px] text-gray-400 select-none">22:15</span>
                </div>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* WINDOW EDITOR CANVAS MODAL */}
        {isEditing && imagePreview && (
          <div className="absolute inset-0 bg-black/80 z-30 flex flex-col items-center justify-center p-4">
            <div className="bg-white rounded-lg p-4 max-w-lg w-full flex flex-col items-center shadow-2xl">
              <div className="flex justify-between w-full mb-3 border-b pb-2">
                <h3 className="font-bold text-sm text-gray-700">🎨 Isnen Instan Editor (Usap area jilbab)</h3>
                <button type="button" onClick={handleCancelImage} className="text-red-500 font-bold text-sm hover:underline">Batal</button>
              </div>
              <div className="border bg-gray-900 rounded overflow-hidden cursor-crosshair relative">
                <canvas ref={canvasRef} onMouseDown={startDrawing} onMouseUp={stopDrawing} onMouseOut={stopDrawing} onMouseMove={draw} onTouchStart={startDrawing} onTouchEnd={stopDrawing} onTouchMove={draw} className="max-w-full h-auto block mx-auto" />
              </div>
              <div className="w-full mt-4 flex flex-col gap-2">
                <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ketik perintah (contoh: ganti warna jilbab jadi putih)" className="w-full border rounded-lg px-3 py-2.5 text-sm outline-none focus:border-emerald-500" />
                <button onClick={handleSendMessage} className="w-full bg-[#00a884] hover:bg-[#008f72] text-white py-2.5 rounded-lg text-sm font-semibold transition">Ganti Warna Instan ➔</button>
              </div>
            </div>
          </div>
        )}

        {/* Input Bar Bawah */}
        <form onSubmit={handleSendMessage} className="relative z-10 bg-[#f0f2f5] p-2.5 flex items-center gap-3 border-t border-gray-200">
          <input type="file" accept="image/*" ref={fileInputRef} onChange={handleImageChange} className="hidden" />
          <button type="button" onClick={() => fileInputRef.current?.click()} className="text-xl pl-2 text-gray-500 hover:text-gray-700">📎</button>
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ketik pesan atau /gambar..." className="flex-1 bg-white py-2 px-3 rounded-lg text-sm outline-none" disabled={loading} />
          <button type="submit" className="bg-[#00a884] text-white w-9 h-9 rounded-full flex items-center justify-center shadow-sm" disabled={loading || !input.trim()}>➔</button>
        </form>

      </div>
    </div>
  );
}