import { NextResponse } from "next/server";
import { parseIntent } from "@/lib/intent/gemini";

export async function POST(req: Request) {
  const { instruction } = await req.json();
  const intent = await parseIntent(instruction);
  return NextResponse.json(intent);
}
