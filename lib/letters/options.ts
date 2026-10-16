// The template drop-downs on a registration: the main company's Standard (no id) and every company's named templates,
// shown as "Company · Template". Another company's Standard is picked when the intern's letters are set up (Company).
type Ref = { id: string | null; kind: string; name: string; companyId: string; companyName: string }

export function registrationTemplateOptions<T extends Ref>(templates: T[], kind: string): { value: string; label: string; t: T }[] {
  const mine = templates.filter((t) => t.kind === kind)
  const main = mine[0]?.companyId // listTemplates puts the main company (techcadd) first
  return mine.filter((t) => t.id || t.companyId === main).map((t) => ({ value: t.id ?? '', label: `${t.companyName} · ${t.name}`, t }))
}
