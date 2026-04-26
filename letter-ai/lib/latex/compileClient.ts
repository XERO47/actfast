export async function compileLatex(latex: string): Promise<string> {
  const res = await fetch("http://127.0.0.1:8001/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ latex }),
  });

  if (!res.ok) {
    throw new Error("LaTeX compiler service unreachable");
  }

  const result = await res.json();

  if (!result.success) {
    throw new Error(result.error || "LaTeX compilation failed");
  }

  return result.pdf_path;
}
