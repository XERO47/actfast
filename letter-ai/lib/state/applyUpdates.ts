import { DocumentState } from "../types/document";

export function applyUpdates(
  state: DocumentState,
  updates: any[]
): DocumentState {
  const next = structuredClone(state);

  for (const u of updates) {
    if (u.type === "field_update") {
      next.fields[u.key] = u.value;
    }
    if (u.type === "clause_toggle") {
      next.clauses[u.key] = u.value;
    }
    if (u.type === "tone_update") {
      next.tone = u.value;
    }
  }

  return next;
}
