export const defaults = {
  brief: "Give the bottom line first, then the evidence and remaining uncertainty.\n\n{{input}}",
  challenge: "Identify the strongest counterargument and what evidence would change the conclusion.\n\n{{input}}",
};
const namePattern = /^[a-z][a-z0-9-]{0,31}$/u;
export function saveShortcut(rules, name, template) {
  name = name.trim().toLowerCase();
  template = template.trim();
  if (!namePattern.test(name)) throw Error("Use 1–32 letters, digits, or hyphens, starting with a letter.");
  if (!template || template.length > 4000) throw Error("Templates must be 1–4,000 characters.");
  if (!Object.hasOwn(rules, name) && Object.keys(rules).length >= 24) throw Error("Maximum 24 shortcuts.");
  return {...rules,[name]:template};
}
export function parseRules(raw) {
  if (raw === null) return {...defaults};
  const data = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Invalid saved shortcuts.");
  let rules = {};
  for (const [name, template] of Object.entries(data)) rules = saveShortcut(rules, name, template);
  return rules;
}
export function expand(rules, draft) {
  const match = /^!([a-z][a-z0-9-]{0,31})(?:\s+([\s\S]*))?$/iu.exec(draft.trim());
  if (!match || !Object.hasOwn(rules, match[1].toLowerCase())) return null;
  const template = rules[match[1].toLowerCase()];
  const input = match[2] ?? "";
  const result = template.includes("{{input}}")
    ? template.replaceAll("{{input}}", () => input)
    : [template, input].filter(Boolean).join("\n\n");
  if (result.length > 32000) throw Error("Expanded draft exceeds 32,000 characters.");
  return result.trim();
}
