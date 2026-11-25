// My HR → Leaderboards: the branch's people by tasks done and by students who joined, this month. Names and counts
// only. The top 10 of each, and one's own place when lower down.
import { ListChecks, Trophy, UserPlus } from 'lucide-react'
import type { StaffBoards } from '@/modules/hr/leaderboard'

const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

function Board<T extends { userId: string; name: string }>({ title, icon, rows, me, cols, empty }: {
  title: string; icon: React.ReactNode; rows: T[]; me: string; cols: [string, (r: T) => React.ReactNode][]; empty: string
}) {
  const at = rows.findIndex((r) => r.userId === me)
  const shown = rows.slice(0, 10).map((r, i) => ({ r, i }))
  if (at >= 10) shown.push({ r: rows[at], i: at })
  return (
    <div className="panel table-panel" style={{ flex: '1 1 320px', minWidth: 0 }}>
      <div className="panel-header"><div><h2 style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{icon} {title}</h2><span>{at >= 0 ? `You are #${at + 1} of ${rows.length}` : rows.length ? `${rows.length} on the board` : ''}</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th style={{ width: 40 }}>#</th><th>Name</th>{cols.map(([h]) => <th key={h} style={{ textAlign: 'right' }}>{h}</th>)}</tr></thead>
        <tbody>
          {shown.map(({ r, i }) => (
            <tr key={r.userId} style={r.userId === me ? { background: '#eef2ff' } : undefined}>
              <td>{i < 3 ? <Trophy size={14} color={['#d4a017', '#9ca3af', '#b45309'][i]} /> : i + 1}</td>
              <td><strong>{r.name}</strong>{r.userId === me && <small>You</small>}</td>
              {cols.map(([h, v]) => <td key={h} style={{ textAlign: 'right' }}>{v(r)}</td>)}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={2 + cols.length} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>{empty}</td></tr>}
        </tbody>
      </table></div>
    </div>
  )
}

export function StaffBoardsCard({ boards, me }: { boards: StaffBoards; me: string }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <h2 style={{ margin: '6px 0 0', fontSize: 16 }}>Leaderboards · {monthName(boards.month)}</h2>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <Board title="By tasks" icon={<ListChecks size={16} />} rows={boards.tasks} me={me} empty="No tasks done this month yet."
          cols={[['Done', (r) => <strong>{r.done}</strong>], ['On time', (r) => r.onTime], ['Overdue', (r) => (r.overdue ? <span className="text-red">{r.overdue}</span> : 0)]]} />
        <Board title="By students" icon={<UserPlus size={16} />} rows={boards.students} me={me} empty="No students joined this month yet."
          cols={[['Students joined', (r) => <strong>{r.joined}</strong>]]} />
      </div>
    </div>
  )
}
