import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (!body?.latex) {
      return NextResponse.json(
        { error: "No LaTeX provided" },
        { status: 400 }
      );
    }

    // Call FastAPI server to compile LaTeX
    const response = await fetch("http://127.0.0.1:8001/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latex: body.latex,
        image_paths: body.image_paths || []
      }),
    });

    if (!response.ok) {
      throw new Error("FastAPI compilation failed");
    }

    const result = await response.json();

    if (!result.success) {
      throw new Error(result.error || "Failed to compile PDF");
    }

    return NextResponse.json({ pdfPath: result.pdf_path });
  } catch (err: any) {
    console.error("COMPILE ERROR:", err);
    return NextResponse.json(
      { error: err.message || "Failed to compile PDF" },
      { status: 500 }
    );
  }
}
