import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    console.log("=== /api/generate called ===");
    const body = await req.json();
    console.log("Request body:", body);

    if (!body?.prompt) {
      return NextResponse.json(
        { error: "No prompt provided" },
        { status: 400 }
      );
    }

    // Call FastAPI server to generate LaTeX with timeout
    console.log("Calling FastAPI at http://127.0.0.1:8001/generate");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 900000); // 90 second timeout for complex documents

    try {
      const response = await fetch("http://127.0.0.1:8001/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: body.prompt,
          image_paths: body.image_paths || [],
          reference_path: body.reference_path || null
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      console.log("FastAPI response status:", response.status);

      if (!response.ok) {
        const errorText = await response.text();
        console.error("FastAPI error:", errorText);
        throw new Error("FastAPI generation failed: " + errorText);
      }

      const result = await response.json();
      console.log("FastAPI result success:", result.success);

      if (!result.success) {
        throw new Error(result.error || "Failed to generate LaTeX");
      }

      return NextResponse.json({
        latex: result.latex,
        session_id: result.session_id
      });
    } catch (fetchError: any) {
      clearTimeout(timeoutId);
      if (fetchError.name === 'AbortError') {
        throw new Error("FastAPI request timed out - is the server running on port 8001?");
      }
      throw fetchError;
    }
  } catch (err: any) {
    console.error("GENERATE ERROR:", err);
    return NextResponse.json(
      { error: err.message || "Failed to generate LaTeX" },
      { status: 500 }
    );
  }
}
