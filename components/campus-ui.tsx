// Small pieces both sides of Campus Connect share: the icon of each activity, and what a page shows when it has nothing yet.
import { Bot, BriefcaseBusiness, Compass, Factory, Inbox, Mic, PartyPopper, Presentation, Wrench, type LucideIcon } from 'lucide-react'
import type { ActivityKind } from '@/lib/db/schema/campus'

export const ACTIVITY_ICON: Record<ActivityKind, LucideIcon> = {
  technical_seminar: Presentation, workshop: Wrench, industrial_visit: Factory, college_event: PartyPopper,
  guest_lecture: Mic, placement_drive: BriefcaseBusiness, career_guidance: Compass, tech_demo: Bot,
}

export function EmptyState({ Icon = Inbox, title, text, children }: { Icon?: LucideIcon; title?: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="cc-state">
      <span><Icon size={24} aria-hidden /></span>
      {title && <strong>{title}</strong>}
      <p>{text}</p>
      {children}
    </div>
  )
}
