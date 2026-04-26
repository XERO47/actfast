// lib/state/defaultState.ts
import { DocumentState } from "../types/document";

export const defaultState: DocumentState = {
  templateId: "internship_offer_v1",
  fields: {
    company_name: "Acme Labs",
    candidate_name: "Rahul Sharma",
    position: "Software Engineering Intern",
    stipend: "₹20,000",
    duration: "3 Months",
    start_date: "1 March 2026",
  },
  clauses: {
    nda: false,
  },
  tone: "formal",
};
