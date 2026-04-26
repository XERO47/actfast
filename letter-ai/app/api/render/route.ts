import { NextResponse } from "next/server";
import { defaultState } from "@/lib/state/defaultState";
import { renderPDF } from "@/lib/latex/render";

export async function POST() {
  const pdfPath = await renderPDF(defaultState);

  return NextResponse.json({
    success: true,
    pdfPath,
  });
}
