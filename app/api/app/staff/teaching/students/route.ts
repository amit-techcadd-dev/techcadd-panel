import { findStudentsAction } from '@/app/actions'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// ?q= name, phone or registration ID: active students to put in a batch ({ id, label }, 20 at most).
export const GET = staffRoute('Batches', async ({ url }) => findStudentsAction((url.searchParams.get('q') ?? '').slice(0, 100)))
