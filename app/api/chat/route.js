import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextResponse } from "next/server";

export async function POST(req) {
  try {
    const { message, imageBase64, imageMimeType } = await req.json();
    const promptTeks = message || "";

    // ========================================================
    // FITUR 1: TEXT-TO-IMAGE GRATIS VIA /gambar
    // ========================================================
    if (promptTeks.startsWith("/gambar ")) {
      const promptGambar = promptTeks.replace("/gambar ", "").trim();
      const urlHasilGambar = `https://image.pollinations.ai/p/${encodeURIComponent(promptGambar)}?width=512&height=512&seed=${Math.floor(Math.random() * 100000)}&nologo=true`;

      return NextResponse.json({ 
        text: `🎨 **Isnen AI selesai menggambar!**\n\nBerikut hasil lukisan gratis untuk instruksi: *"${promptGambar}"*`,
        generatedImageUrl: urlHasilGambar 
      });
    }

    // ========================================================
    // FITUR 2: MULTIMODAL & CHAT TEKS GEMINI ASLI
    // ========================================================
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ text: "Eror: API Key Gemini belum dipasang di .env.local!" });
    }

    const ai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = ai.getGenerativeModel({ model: "gemini-2.5-flash" });

    let contents;
    if (imageBase64) {
      const cleanImage = imageBase64.split(",")[1];
      contents = [
        promptTeks || "Jelaskan gambar ini",
        { inlineData: { data: cleanImage, mimeType: imageMimeType || "image/jpeg" } }
      ];
    } else {
      contents = promptTeks || "Halo";
    }

    const result = await model.generateContent(contents);
    return NextResponse.json({ text: result.response.text() });

  } catch (error) {
    console.error("EROR BACKEND:", error);
    return NextResponse.json({ text: `Eror Backend: ${error.message}` });
  }
}