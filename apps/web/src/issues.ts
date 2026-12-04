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

/**
 * The question an issue is about, where it is about a question of the format's own form (a
 * path "fields.<key>"): that question's label, as the configuration gives it. A list of what
 * keeps a proposal from being submitted says it before the issue's sentence ("The space the
 * work needs: This is required."), because two questions that both lack an answer are
 * otherwise two lines of the same words. Nothing for any other issue (the title, the
 * abstract, the people, the way of taking part), which reads as it did, and nothing for a key
 * the format has no question under.
 */
export function questionLabel(
  path: string,
  fields: readonly { key: string; label: Record<string, string> }[] | undefined,
): Record<string, string> | undefined {
  const [list, key] = path.split(".");
  if (list !== "fields" || !key) return undefined;
  return fields?.find((f) => f.key === key)?.label;
}
