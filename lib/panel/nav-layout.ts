// Each person's own sidebar: their groups (renamed, reordered, added), the order of the pages in them and the pages
// they hide. Shared by the server (validating what is saved) and the browser (the menu and its editor). It only ever
// arranges: what a person may open still comes from their permissions (MODULES[].allowed), so a page they lose
// disappears and a page they gain shows up in its usual group.
import { can } from '@/lib/auth/permissions'
import { MODULES, type ModuleKey } from './modules'

export type NavLayout = { groups: { title: string; items: string[] }[]; hidden: string[] }
export type NavGroup = { title: string; items: ModuleKey[] }

export const DEFAULT_GROUPS = ['Overview', 'Teaching', 'HR', 'Admissions', 'RM Team', 'Documents', 'Events', 'Reports', 'Management', 'Administration']
const KEYS = new Set<string>(MODULES.map((m) => m.key))
export const MAX_GROUPS = 20

/** The pages a role may open (its ticks), for arranging the role's menu (0192). */
export function modulesForRole(role: { key: string; kind: string; permissions: readonly string[] }): ModuleKey[] {
  const isSuper = role.kind === 'super'
  const who = { role: role.key, perms: role.permissions }
  return MODULES.filter((m) => (isSuper || m.allowed((a, r) => can(who, a, r))) && (!m.headOffice || isSuper)).map((m) => m.key)
}

/** The standard menu: the pages this person may open, in their usual groups. */
export function defaultGroups(modules: readonly ModuleKey[]): NavGroup[] {
  return DEFAULT_GROUPS.map((title) => ({ title, items: MODULES.filter((m) => m.group === title && modules.includes(m.key)).map((m) => m.key) }))
    .filter((g) => g.items.length)
}

/**
 * The menu as this person arranged it, over the pages they may open now: their groups in their order (empty ones are
 * kept, so the editor shows them; the sidebar skips them), then every page they may open but did not place, added to
 * the group of its usual name (or a new one at the end). `hidden` = the pages they chose not to see.
 */
export function arrangeNav(modules: readonly ModuleKey[], layout: NavLayout | null): { groups: NavGroup[]; hidden: ModuleKey[] } {
  if (!layout) return { groups: defaultGroups(modules), hidden: [] }
  const mine = new Set<string>(modules)
  const placed = new Set<string>()
  const groups: NavGroup[] = layout.groups.map((g) => ({
    title: g.title,
    items: g.items.filter((k): k is ModuleKey => mine.has(k) && !placed.has(k) && (placed.add(k), true)),
  }))
  for (const m of MODULES) {
    if (!mine.has(m.key) || placed.has(m.key)) continue
    let g = groups.find((x) => x.title === m.group)
    if (!g) groups.push((g = { title: m.group, items: [] }))
    g.items.push(m.key)
  }
  return { groups, hidden: layout.hidden.filter((k): k is ModuleKey => mine.has(k)) }
}

/** A layout as saved: known pages only, each once, sensible titles; throws on anything else. */
export function cleanLayout(raw: unknown): NavLayout {
  const r = raw as NavLayout
  if (!r || !Array.isArray(r.groups) || !Array.isArray(r.hidden)) throw new Error('Invalid menu')
  if (r.groups.length > MAX_GROUPS) throw new Error(`At most ${MAX_GROUPS} groups`)
  const seen = new Set<string>()
  const groups = r.groups.map((g) => {
    const title = String(g?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)
    if (!title) throw new Error('Every group needs a name')
    const items = (Array.isArray(g.items) ? g.items : []).map(String).filter((k) => KEYS.has(k) && !seen.has(k) && (seen.add(k), true))
    return { title, items }
  })
  const hidden = [...new Set(r.hidden.map(String).filter((k) => KEYS.has(k) && k !== 'Dashboard'))] // the home page always stays
  return { groups, hidden }
}
