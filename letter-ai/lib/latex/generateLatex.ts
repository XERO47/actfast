import fs from "fs";
import path from "path";
import { DocumentState } from "@/lib/types/document";

export function generateLatexFromState(state: DocumentState): string {
  let template = fs.readFileSync(
    path.join(process.cwd(), "lib/latex/template.tex"),
    "utf-8"
  );

  // Replace fields - markers use {{{key}}} so we replace with {value} to maintain structure
  Object.entries(state.fields).forEach(([key, value]) => {
    // Don't escape - fontspec handles Unicode
    template = template.replaceAll(`{{${key}}}`, value);
  });

  // NDA clause
  template = state.clauses.nda
    ? template.replace("{% if nda %}", "").replace("{% endif %}", "")
    : template.replace(
        /{% if nda %}[\s\S]*?{% endif %}/g,
        ""
      );

  return template;
}
