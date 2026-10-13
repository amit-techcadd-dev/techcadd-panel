import { can } from '../lib/auth/permissions'
let failed = 0
const t = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed++ }
t('super admin can delete branch', can('super_admin', 'delete', 'branch'))
t('branch manager cannot create branch', !can('branch_manager', 'create', 'branch'))
t('branch manager approves certificates', can('branch_manager', 'approve', 'certificate'))
t('accountant checks fees but does not take payments', can('accountant', 'clear', 'fee') && !can('accountant', 'create', 'fee'))
t('accountant cannot edit enquiries', !can('accountant', 'update', 'enquiry'))
t('trainer marks attendance', can('trainer', 'create', 'attendance'))
t('trainer cannot touch fees', !can('trainer', 'read', 'fee'))
t('student cannot read enquiries', !can('student', 'read', 'enquiry'))
t('student can request a certificate', can('student', 'create', 'certificate'))
t('nobody but super_admin deletes anything', !(['branch_manager','counselor','front_desk','accountant','trainer','student'] as const).some((r) => can(r, 'delete', 'fee')))
t('counselor takes payments but only requests fee changes', can('counselor', 'create', 'fee') && !can('counselor', 'update', 'fee'))
t('accountant approves fee changes', can('accountant', 'update', 'fee'))
t('counselor cannot raise fee remarks', !can('counselor', 'clear', 'fee'))
t('multi-role union works', can(['front_desk', 'accountant'], 'create', 'enquiry') && can(['front_desk', 'accountant'], 'clear', 'fee'))
process.exitCode = failed ? 1 : 0
