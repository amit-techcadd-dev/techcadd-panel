// Season timings (0191): the day maths on its own (days.ts) - which season a day falls in (also over the new year),
// a branch's own season before an every-branch one, overlaps, and the shift a season gives a day.
import { dayInfo, inSeason, mdText, seasonOn, seasonsOverlap, shiftFor } from '../modules/hr/days'

let failed = 0
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++ }

const B = '11111111-1111-1111-1111-111111111111'
const summer = { name: 'Summer', branchId: null, fromMd: '04-01', toMd: '10-31', shiftStart: '09:00', shiftEnd: '18:00', breakStart: null, breakEnd: null }
const winter = { name: 'Winter', branchId: null, fromMd: '11-01', toMd: '03-31', shiftStart: '09:30', shiftEnd: '17:30', breakStart: null, breakEnd: null }
const ownWinter = { ...winter, name: 'Branch winter', branchId: B, shiftStart: '10:00' }

check('1 April is summer', inSeason('2027-04-01', summer))
check('31 October is summer', inSeason('2027-10-31', summer))
check('1 November is not summer', !inSeason('2027-11-01', summer))
check('winter runs over the new year: 25 December', inSeason('2026-12-25', winter))
check('winter runs over the new year: 15 January', inSeason('2027-01-15', winter))
check('winter ends 31 March', inSeason('2027-03-31', winter) && !inSeason('2027-04-01', winter))
check('summer and winter do not overlap', !seasonsOverlap(summer, winter))
check('an overlap is seen', seasonsOverlap(summer, { fromMd: '10-15', toMd: '11-15' }))
check('an overlap over the new year is seen', seasonsOverlap(winter, { fromMd: '02-01', toMd: '02-10' }))
check('the branch’s own season wins', seasonOn([summer, winter, ownWinter], B, '2027-01-10')?.name === 'Branch winter')
check('another branch gets the every-branch season', seasonOn([summer, winter, ownWinter], '22222222-2222-2222-2222-222222222222', '2027-01-10')?.name === 'Winter')
check('no season on a day outside every season', seasonOn([summer], B, '2027-12-01') === null)
check('mdText', mdText('04-01') === '1 Apr' && mdText('11-30') === '30 Nov', [mdText('04-01'), mdText('11-30')])

const emp = { shiftStart: '10:00', shiftEnd: '19:00' }
const sh = shiftFor(emp, { shiftStart: winter.shiftStart, shiftEnd: winter.shiftEnd, breakStart: null, breakEnd: null, season: 'Winter' })
check('a season gives the day its hours', sh.start === '09:30' && sh.end === '17:30' && sh.season === 'Winter' && !sh.custom, sh)
check('a special day is still marked special', shiftFor(emp, { shiftStart: '11:00', shiftEnd: '15:00' }).custom === true)
const info = dayInfo({ day: '2026-12-01', today: '2026-12-09', rec: { checkIn: '09:45:00', checkOut: '17:30:00' }, shift: sh, weeklyOff: [0], graceMins: 0 })
check('late is counted against the season: 9:45 in a 9:30 season is 15 min late', info.timing.lateMins === 15, info.timing)
const own = dayInfo({ day: '2026-12-01', today: '2026-12-09', rec: { checkIn: '09:45:00', checkOut: '17:30:00' }, shift: shiftFor(emp), weeklyOff: [0], graceMins: 0 })
check('without the season the same day is on time (own shift 10:00)', own.timing.lateMins === 0, own.timing)

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED')
process.exit(failed ? 1 : 0)
