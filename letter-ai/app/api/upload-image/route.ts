import { NextResponse } from "next/server";

export async function POST(req: Request) {
    try {
        const formData = await req.formData();
        const file = formData.get('file') as File;

        if (!file) {
            return NextResponse.json(
                { error: "No file provided" },
                { status: 400 }
            );
        }

        // Forward to FastAPI
        const fastApiFormData = new FormData();
        fastApiFormData.append('file', file);

        const response = await fetch("http://127.0.0.1:8001/upload-image", {
            method: "POST",
            body: fastApiFormData,
        });

        if (!response.ok) {
            throw new Error("Failed to upload image to backend");
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error || "Upload failed");
        }

        return NextResponse.json({
            success: true,
            image_id: result.image_id,
            image_path: result.image_path,
        });
    } catch (err: any) {
        console.error("Upload error:", err);
        return NextResponse.json(
            { error: err.message || "Failed to upload image" },
            { status: 500 }
        );
    }
}
