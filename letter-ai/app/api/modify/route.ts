import { NextResponse } from "next/server";

export async function POST(req: Request) {
    try {
        const body = await req.json();

        if (!body?.latex || !body?.modification) {
            return NextResponse.json(
                { error: "Missing latex or modification" },
                { status: 400 }
            );
        }

        // Call FastAPI server
        const response = await fetch("http://127.0.0.1:8001/modify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                latex: body.latex,
                modification: body.modification,
                image_paths: body.image_paths || [],
                reference_path: body.reference_path || null
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error("FastAPI modification failed: " + errorText);
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error || "Failed to modify LaTeX");
        }

        return NextResponse.json({
            latex: result.latex,
            changed_page: result.changed_page || 1
        });
    } catch (err: any) {
        console.error("MODIFY ERROR:", err);
        return NextResponse.json(
            { error: err.message || "Failed to modify LaTeX" },
            { status: 500 }
        );
    }
}
