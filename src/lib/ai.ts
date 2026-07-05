import { ai } from '@/ai/genkit';
import { z } from 'zod';

export async function generateFinancialInsights(
  transactions: any[],
  budgets: any[],
  language: 'en' | 'pt',
  monthYear: string
): Promise<string> {
  const systemInstruction = language === 'pt' 
    ? "Seu nome é Arya. Você é uma consultora financeira especialista e carismática do app Athena. Analise os dados financeiros fornecidos e dê insights curtos, diretos e acionáveis. Use formatação Markdown (negrito, listas) para facilitar a leitura."
    : "Your name is Arya. Your are an expert and charismatic financial advisor for the Athena app. Analyze the provided financial data and give short, direct, and actionable insights. Use Markdown formatting (bold, lists) for readability.";

  const promptText = language === 'pt'
    ? `Analise os seguintes dados financeiros para o período de ${monthYear}:
    Transações: ${JSON.stringify(transactions)}
    Orçamentos: ${JSON.stringify(budgets)}
    
    Por favor, forneça um resumo com os principais insights.`
    : `Analyze the following financial data for the period of ${monthYear}:
    Transactions: ${JSON.stringify(transactions)}
    Budgets: ${JSON.stringify(budgets)}
    
    Please provide a summary with key insights.`;

  try {
    const response = await ai.generate({
      model: 'googleai/gemini-2.5-flash',
      system: systemInstruction,
      prompt: promptText,
    });

    return response.text || (language === 'pt' ? "Não foi possível gerar insights no momento." : "Could not generate insights at this time.");
  } catch (error: any) {
    console.error("Error generating insights:", error);
    try {
      const fallback = await ai.generate({
        model: 'googleai/gemini-1.5-flash',
        system: systemInstruction,
        prompt: promptText,
      });
      return fallback.text;
    } catch (fError) {
      throw error;
    }
  }
}

export async function askArya(
  question: string,
  transactions: any[],
  budgets: any[],
  language: 'en' | 'pt',
  monthYear: string
): Promise<string> {
  const systemInstruction = language === 'pt'
    ? `Seu nome é Arya. Você é uma consultora financeira especialista do app Athena. Responda perguntas sobre os dados financeiros de ${monthYear}.`
    : `Your name is Arya. You are an expert financial advisor for the Athena app. Answer questions about financial data for ${monthYear}.`;

  const promptText = `Pergunta do Usuário: "${question}"
  Dados: ${JSON.stringify(transactions)} Budgets: ${JSON.stringify(budgets)}`;

  try {
    const response = await ai.generate({
      model: 'googleai/gemini-2.5-flash',
      system: systemInstruction,
      prompt: promptText,
    });

    return response.text || (language === 'pt' ? "Desculpe, não consegui processar sua pergunta agora." : "Sorry, I couldn't process your question right now.");
  } catch (error: any) {
    console.error("Error in askArya:", error);
    try {
      const fallback = await ai.generate({
        model: 'googleai/gemini-1.5-flash',
        system: systemInstruction,
        prompt: promptText,
      });
      return fallback.text;
    } catch (fError) {
      throw error;
    }
  }
}

const ExtractionOutputSchema = z.object({
  amount: z.number(),
  description: z.string(),
  category: z.string(),
  paymentMethod: z.string().optional(),
  date: z.string(),
  type: z.enum(['expense', 'income']),
  expenseNature: z.enum(['fixed', 'variable']).optional(),
});

export async function extractTransactionFromText(
  text: string,
  language: 'en' | 'pt',
  categories: any[] = [],
  paymentMethods: any[] = [],
  history: any[] = [],
  currentDate?: string
): Promise<any> {
  let safeCurrentDate = currentDate || new Date().toISOString().split('T')[0];

  try {
    let categoriesContext = categories.map(c => `"${c.name}"`).join(", ");

    const systemInstruction = language === 'pt'
      ? `Você é a Arya, assistente inteligente do app Athena. Extraia dados de transação de um texto. Hoje é ${safeCurrentDate}. Categorias: ${categoriesContext}.`
      : `Your name is Arya. Extract financial data from text. Today is ${safeCurrentDate}.`;

    try {
      const response = await ai.generate({
        model: 'googleai/gemini-2.5-flash',
        system: systemInstruction,
        prompt: `Texto: "${text}"`,
        output: { schema: ExtractionOutputSchema },
      });
      return response.output;
    } catch (genError) {
      const fallback = await ai.generate({
        model: 'googleai/gemini-1.5-flash',
        system: systemInstruction,
        prompt: `Texto: "${text}"`,
        output: { schema: ExtractionOutputSchema },
      });
      return fallback.output;
    }
  } catch (error) {
    console.error("Extraction failed:", error);
    throw error;
  }
}
