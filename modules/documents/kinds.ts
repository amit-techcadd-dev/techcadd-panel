// Shared with the browser: labels and the row shape, no server code.
export const DOC_KINDS = { photo: 'Photo', id_proof: 'ID proof', marksheet: 'Marksheet / certificate', payment_proof: 'Payment proof', payment_slip: 'Paper slip', other: 'Other' } as const
export type DocKind = keyof typeof DOC_KINDS
export type DocumentRow = { id: string; kind: DocKind; fileName: string; mime: string; sizeBytes: number; uploadedAt: string; uploadedBy: string | null }
