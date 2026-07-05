import {genkit} from 'genkit';
import {googleAI} from '@genkit-ai/google-genai';

if (typeof window === 'undefined') {
  require('dotenv').config();
}

const cleanEnvVar = (val: string | undefined) => {
  if (!val) return undefined;
  return val.replace(/["'\\ ]/g, '').trim();
};

const apiKey = cleanEnvVar(process.env.GEMINI_API_KEY);

if (typeof window === 'undefined' && !apiKey) {
  console.error("❌ CRITICAL: GEMINI_API_KEY não encontrada! Verifique seu arquivo .env.local");
}

export const ai = genkit({
  plugins: [
    googleAI({
      apiKey: apiKey,
    }),
  ],
});