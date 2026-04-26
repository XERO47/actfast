import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY!,
});

const LATEX_GENERATION_PROMPT = `
You are a LaTeX document generator. 

STRICT RULES:
- Output ONLY valid LaTeX code
- NO markdown fences (\`\`\`), NO explanations, NO extra text
- Use \\documentclass{article}
- Include \\usepackage{fontspec} and \\usepackage{geometry}
- Use \\setmainfont{Times New Roman} or another standard font
- Support Unicode characters (₹, €, etc.)
- Format professionally like an Overleaf document
- Use proper spacing and formatting

Generate clean, compilable LaTeX based on the user's description.
`;

export async function generateLatexFromPrompt(prompt: string): Promise<string> {
  const response = await ai.models.generateContent({
    model: "gemini-2.0-flash-exp",
    contents: [
      {
        role: "system",
        parts: [{ text: LATEX_GENERATION_PROMPT }],
      },
      {
        role: "user",
        parts: [{ text: prompt }],
      },
    ],
  });

  let latex = response.text?.trim() || "";

  // Remove markdown code fences if present
  latex = latex.replace(/```latex\n?/g, "").replace(/```\n?/g, "");

  return latex.trim();
}

const SYSTEM_PROMPT = `
You are an intent parser for a document editor.

STRICT RULES:
- Output ONLY valid JSON
- No explanations
- No markdown
- No LaTeX
- No extra text

Allowed update types:
1. field_update
2. clause_toggle
3. tone_update

Allowed fields:
company_name, candidate_name, position, stipend, duration, start_date

Allowed clauses:
nda

Allowed tones:
formal, neutral

If the instruction cannot be mapped safely, return:
{ "updates": [] }
`;

export async function parseIntent(
  instruction: string
): Promise<{ updates: any[] }> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: [
      {
        role: "system",
        parts: [{ text: SYSTEM_PROMPT }],
      },
      {
        role: "user",
        parts: [{ text: instruction }],
      },
    ],
  });

  const rawText = response.text?.trim();

  if (!rawText) {
    return { updates: [] };
  }

  try {
    return JSON.parse(rawText);
  } catch (err) {
    console.error("Gemini invalid JSON:", rawText);
    return { updates: [] };
  }
}
