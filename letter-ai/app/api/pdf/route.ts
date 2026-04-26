import fs from "fs";
import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const path = searchParams.get("path");

  console.log("PDF request for path:", path);

  if (!path) {
    console.error("No path provided");
    return new NextResponse("No path provided", { status: 400 });
  }

  if (!fs.existsSync(path)) {
    console.error("File not found:", path);
    return new NextResponse("Not found", { status: 404 });
  }

  console.log("Serving PDF from:", path);
  const file = fs.readFileSync(path);

  return new NextResponse(file, {
    headers: {
      "Content-Type": "application/pdf",
    },
  });
}
