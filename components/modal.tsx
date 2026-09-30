'use client'
import { X } from 'lucide-react'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.currentTarget === e.target && onClose()}>
      <div className="modal-card step-modal">
        <div className="modal-head"><div><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  )
}

export const Err = ({ msg }: { msg: string }) => (msg ? <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{msg}</p> : null)
