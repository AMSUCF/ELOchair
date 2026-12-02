import type { Issue } from "./api";

/**
 * The catalog key of the message for a rule issue (codes come from packages/schema validation).
 * A number field's range may have one end only, and the validator then sends only that end:
 * each shape has its own sentence, so that none shows an unfilled "{max}". The three issues
 * about a proposal's lead have a second sentence each, for a format that names the role itself.
 */
export function issueMessageKey(issue: Pick<Issue, "code" | "params">): string {
  if (issue.code === "out_of_range") {
    const hasMin = issue.params?.min !== undefined;
    const hasMax = issue.params?.max !== undefined;
    if (hasMin && !hasMax) return "issue_out_of_range_min";
    if (hasMax && !hasMin) return "issue_out_of_range_max";
  }
  // An issue about the lead that names the format's own word for that role (roles.ts) has a
  // sentence with the name in it; without one, the catalog's own sentence says "lead author".
  const aboutLead = ["no_lead", "multiple_leads", "lead_unconfirmed"].includes(issue.code);
  if (aboutLead && issue.params?.role !== undefined) return `issue_${issue.code}_as`;
  return `issue_${issue.code}`;
}
