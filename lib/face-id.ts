'use client'
// Face ID in the browser (the branch tablet): face-api (MIT, @vladmandic/face-api) with its models served from
// /models/face. It finds the face, its 68 landmarks and its 128 "face numbers" (descriptor). The numbers - never the
// picture - go to the server, which matches them against the employee's enrolled looks.
// Liveness: the person must blink and turn their head the way asked, read from the landmarks - a printed photo or a
// picture on a phone does neither. A video replayed on another screen could rarely still pass; the check-in picture is
// kept for HR.
type FaceApi = typeof import('@vladmandic/face-api')
let api: Promise<FaceApi> | null = null

/** Loads the library and its three models once (about 7 MB, cached by the browser after the first time). */
export function loadFaceId(): Promise<FaceApi> {
  api ??= (async () => {
    const f = await import('@vladmandic/face-api')
    await (f.tf as unknown as { ready: () => Promise<void> }).ready()
    await Promise.all([
      f.nets.tinyFaceDetector.loadFromUri('/models/face'),
      f.nets.faceLandmark68Net.loadFromUri('/models/face'),
      f.nets.faceRecognitionNet.loadFromUri('/models/face'),
    ])
    return f
  })().catch((e) => { api = null; throw e })
  return api
}

type Pt = { x: number; y: number }
const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
/** Eye openness (eye aspect ratio): about 0.3 open, under 0.2 closed. */
const ear = (p: Pt[]) => (d(p[1], p[5]) + d(p[2], p[4])) / (2 * d(p[0], p[3]))

export type Look = {
  /** one face, big enough, inside the frame */
  ok: boolean; reason?: string
  /** eyes' openness (average of both) */
  eyes: number
  /** head turn: about 0 straight; negative one way, positive the other (mirror-independent: the person's own left is < 0) */
  yaw: number
  box?: { x: number; y: number; width: number; height: number }
}

/** One look at the video: the face, eye openness and head turn (no face numbers: cheap, many times a second). */
export async function look(f: FaceApi, v: HTMLVideoElement): Promise<Look> {
  const opts = new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })
  const all = await f.detectAllFaces(v, opts).withFaceLandmarks()
  if (!all.length) return { ok: false, reason: 'Look at the camera', eyes: 0, yaw: 0 }
  if (all.length > 1) return { ok: false, reason: 'One person at a time, please', eyes: 0, yaw: 0 }
  const r = all[0]
  const box = r.detection.box
  if (box.width < v.videoWidth * 0.18) return { ok: false, reason: 'Come a little closer', eyes: 0, yaw: 0, box }
  const p = r.landmarks.positions
  const eyes = (ear(p.slice(36, 42)) + ear(p.slice(42, 48))) / 2
  const mid = { x: (p[36].x + p[45].x) / 2, y: (p[36].y + p[45].y) / 2 }
  // the camera image is the person's own view mirrored: the nose to the image's right = their left
  const yaw = -(p[30].x - mid.x) / d(p[36], p[45])
  return { ok: true, eyes, yaw, box: { x: box.x, y: box.y, width: box.width, height: box.height } }
}

/** The face numbers of the one face now in the video (null: no single clear face). */
export async function faceNumbers(f: FaceApi, v: HTMLVideoElement): Promise<number[] | null> {
  const opts = new f.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 })
  const all = await f.detectAllFaces(v, opts).withFaceLandmarks().withFaceDescriptors()
  if (all.length !== 1) return null
  return Array.from(all[0].descriptor)
}

export type Challenge = 'blink' | 'left' | 'right'
/** Blink, then turn one way (picked at random each time, so a recording made earlier is unlikely to fit). */
export const challenges = (): Challenge[] => ['blink', Math.random() < 0.5 ? 'left' : 'right']
export const CHALLENGE_TEXT: Record<Challenge, string> = { blink: 'Blink your eyes', left: 'Turn your head to your LEFT', right: 'Turn your head to your RIGHT' }

/** Has this run of looks done the challenge? blink: eyes open, then closed, then open; a turn: far enough that way. */
export function passed(c: Challenge, run: Look[]): boolean {
  const ok = run.filter((l) => l.ok)
  if (c === 'blink') {
    const i = ok.findIndex((l) => l.eyes > 0.25)
    const j = i < 0 ? -1 : ok.findIndex((l, k) => k > i && l.eyes < 0.19)
    return j > 0 && ok.some((l, k) => k > j && l.eyes > 0.23)
  }
  return ok.some((l) => (c === 'left' ? l.yaw < -0.22 : l.yaw > 0.22))
}

/** A JPEG of the video frame (the check-in picture). */
export function snapshot(v: HTMLVideoElement, max = 640): Promise<Blob | null> {
  const s = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s)
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8))
}

/**
 * The whole scan: the challenges one after another (calling onStep with what to show), then the face numbers of a
 * straight look. Gives up after `ms`.
 */
export async function liveScan(v: HTMLVideoElement, onStep: (text: string, done: number, total: number) => void, ms = 20_000) {
  const f = await loadFaceId()
  const list = challenges()
  const end = Date.now() + ms
  const sleep = (t: number) => new Promise((r) => setTimeout(r, t))
  for (let i = 0; i < list.length; i++) {
    const run: Look[] = []
    onStep(CHALLENGE_TEXT[list[i]], i, list.length)
    while (!passed(list[i], run)) {
      if (Date.now() > end) throw new Error('Time is up: press the button and try again')
      const l = await look(f, v)
      run.push(l)
      if (!l.ok && l.reason) onStep(`${CHALLENGE_TEXT[list[i]]} · ${l.reason}`, i, list.length)
      await sleep(70)
    }
  }
  onStep('Now look straight at the camera', list.length, list.length)
  while (Date.now() < end) {
    const l = await look(f, v)
    if (l.ok && Math.abs(l.yaw) < 0.12 && l.eyes > 0.2) {
      const numbers = await faceNumbers(f, v)
      if (numbers) return { numbers, liveness: { blink: true as const, turn: true as const }, photo: await snapshot(v) }
    }
    await sleep(100)
  }
  throw new Error('Time is up: press the button and try again')
}
