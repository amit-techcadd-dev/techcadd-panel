'use client'
// "My day" cards on the home screen, chosen by the person's roles. Each card opens the screen where the work is.
import type { HomeSection } from '@/modules/home/service'

const TONE: Record<string, { bg: string; fg: string }> = {
  blue: { bg: '#eff6ff', fg: '#1d4ed8' }, amber: { bg: '#fffbeb', fg: '#b45309' }, green: { bg: '#f0fdf4', fg: '#15803d' },
  violet: { bg: '#f5f3ff', fg: '#6d28d9' }, red: { bg: '#fef2f2', fg: '#b91c1c' },
}

export function RoleHome({ sections, roleLabel, onNavigate }: { sections: HomeSection[]; roleLabel: string; onNavigate: (m: string) => void }) {
  if (!sections.length) return null
  return (
    <section className="page-container" style={{ paddingBottom: 0 }} aria-label="My day">
      <p className="eyebrow">My day · {roleLabel}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
        {sections.map((s) => (
          <div key={s.title} className="panel" style={{ padding: 14 }}>
            <h2 style={{ fontSize: 12, margin: '0 0 10px', color: '#26334a' }}>{s.title}</h2>
            <div style={{ display: 'grid', gap: 6 }}>
              {s.tiles.map((t) => (
                <button key={t.label} onClick={() => onNavigate(t.goTo)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, border: 0, borderRadius: 7, padding: '9px 11px', background: TONE[t.tone].bg, textAlign: 'left', cursor: 'pointer' }}>
                  <span style={{ fontSize: 11, color: '#37445a' }}>{t.label}</span>
                  <strong style={{ fontSize: 15, color: TONE[t.tone].fg }}>{t.value}</strong>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
