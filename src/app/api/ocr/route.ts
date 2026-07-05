import { NextRequest, NextResponse } from "next/server";
import { ai } from "@/ai/genkit";
import { z } from "zod";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: corsHeaders,
  });
}

const OCROutputSchema = z.object({
  transactions: z.array(z.object({
    amount: z.number(),
    date: z.string().describe("Data no formato YYYY-MM-DD"),
    establishment: z.string(),
    category: z.string(),
  }))
});

export async function POST(req: NextRequest) {
  try {
    const { imageBase64, mimeType = "image/jpeg" } = await req.json();

    if (!imageBase64) {
      return NextResponse.json(
        { error: "Imagem não fornecida" },
        { status: 400, headers: corsHeaders }
      );
    }

    const today = new Date().toISOString().split('T')[0];

    const systemInstruction = `Você é um assistente especialista em extração de dados de extratos bancários para o app Athena.
Sua missão é identificar TODAS as transações individuais na imagem.
Regras:
- Seja extremamente preciso com valores (números) e datas (YYYY-MM-DD).
- Se o ano não estiver na imagem, use o ano atual de ${today.split('-')[0]}.
- Categorias sugeridas: Alimentação, Transporte, Moradia, Saúde, Lazer, Compras, Serviços, Educação, Outros.
- Retorne os dados estritamente no formato JSON solicitado.`;

    try {
      const response = await ai.generate({
        model: 'googleai/gemini-2.5-flash',
        system: systemInstruction,
        prompt: [
          { text: "Analise este extrato bancário e extraia TODAS as transações individuais encontradas." },
          { media: { url: `data:${mimeType};base64,${imageBase64}` } }
        ],
        output: { schema: OCROutputSchema },
      });

      if (!response || !response.output) {
        throw new Error("A IA não retornou dados estruturados.");
      }

      return NextResponse.json({
        success: true,
        data: response.output,
      }, { headers: corsHeaders });

    } catch (genError: any) {
      console.error("[OCR API Model Error]:", genError);
      
      const fallback = await ai.generate({
        model: 'googleai/gemini-1.5-flash',
        system: systemInstruction,
        prompt: [
          { text: "Analise este extrato bancário e extraia as transações individuais." },
          { media: { url: `data:${mimeType};base64,${imageBase64}` } }
        ],
        output: { schema: OCROutputSchema },
      });

      return NextResponse.json({
        success: true,
        data: fallback.output,
      }, { headers: corsHeaders });
    }

  } catch (error: any) {
    console.error("[OCR API Critical Error]:", error);
    
    return NextResponse.json(
      { 
        error: "Erro na Athena. Verifique se a GEMINI_API_KEY no seu .env.local é válida.",
        detail: error.message 
      },
      { status: 500, headers: corsHeaders }
    );
  }
}