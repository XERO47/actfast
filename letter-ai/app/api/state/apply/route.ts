import { NextResponse } from "next/server";
import { applyUpdates } from "@/lib/state/applyUpdates";
import { compileLatex } from "@/lib/latex/compileClient";
import { generateLatexFromState } from "@/lib/latex/generateLatex";

export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (!body?.state || !body?.updates) {
      return NextResponse.json(
        { error: "Invalid payload" },
        { status: 400 }
      );
    }

    const nextState = applyUpdates(body.state, body.updates);

    // 1️⃣ Convert state → LaTeX string
    const latex = generateLatexFromState(nextState);

    // 2️⃣ Compile via FastAPI
    const pdfPath = await compileLatex(latex);

    return NextResponse.json({
      success: true,
      state: nextState,
      pdfPath,
    });
  } catch (err: any) {
    console.error("STATE APPLY ERROR:", err);
    console.error("Error stack:", err.stack);

    return NextResponse.json(
      {
        success: false,
        error: err.message || "Failed to apply updates or render PDF",
      },
      { status: 500 }
    );
  }
}
