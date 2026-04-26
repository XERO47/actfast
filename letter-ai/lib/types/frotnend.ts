export type DocumentState = {
  templateId: "internship_offer_v1";
  fields: {
    company_name: string;
    candidate_name: string;
    position: string;
    stipend: string;
    duration: string;
    start_date: string;
  };
  clauses: {
    nda: boolean;
  };
  tone: "formal" | "neutral";
};
