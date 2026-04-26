import fs from "fs";
import path from "path";
import { exec } from "child_process";
import os from "os";
import { DocumentState } from "../types/document";

export async function renderPDF(state: DocumentState): Promise<string> {
  // Use OS temp directory (works on Windows, Linux, macOS)
  const workDir = path.join(os.tmpdir(), `render-${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  let template = fs.readFileSync(
    path.join(process.cwd(), "lib/latex/template.tex"),
    "utf8"
  );

  // simple variable replacement
  Object.entries(state.fields).forEach(([key, value]) => {
    template = template.replaceAll(`{{{${key}}}}`, value);
  });

  // NDA conditional
  template = state.clauses.nda
    ? template.replace("{% if nda %}", "").replace("{% endif %}", "")
    : template.replace(
        /{% if nda %}[\s\S]*?{% endif %}/g,
        ""
      );

  const texPath = path.join(workDir, "doc.tex");
  fs.writeFileSync(texPath, template);

  // Debug: Log the generated TeX content
  console.log("=== Generated TeX (first 500 chars) ===");
  console.log(template.substring(0, 500));
  console.log("=== End of TeX preview ===");

  // Use local tectonic.exe from project root
  const tectonicPath = path.join(process.cwd(), "tectonic.exe");
  
  // Set up tectonic cache directory in project (so it can download packages)
  const tectonicCache = path.join(process.cwd(), ".tectonic-cache");
  fs.mkdirSync(tectonicCache, { recursive: true });

  await new Promise((resolve, reject) => {
    exec(
      `"${tectonicPath}" -X compile doc.tex`,
      { 
        cwd: workDir, 
        timeout: 60000, // Increased timeout for first run (downloads packages)
        env: {
          ...process.env,
          TECTONIC_CACHE_DIR: tectonicCache,
        }
      },
      (err, stdout, stderr) => {
        if (err) {
          console.error("Tectonic error:", err);
          console.error("Stdout:", stdout);
          console.error("Stderr:", stderr);
          reject(new Error(`PDF compilation failed: ${stderr || err.message}`));
        } else {
          resolve(true);
        }
      }
    );
  });

  const pdfPath = path.join(workDir, "doc.pdf");
  
  // Verify PDF was created
  if (!fs.existsSync(pdfPath)) {
    throw new Error("PDF file was not generated");
  }

  return pdfPath;
}
