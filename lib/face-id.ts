'use client'
// Face ID in the browser (the branch tablet), three machine-learning models, all run on the tablet itself:
//  - MediaPipe Face Landmarker (Google, Apache-2.0, /face/face_landmarker.task): 478 points of the face and its
//    "blendshapes" (how closed each eye is, 0..1), many times a second: the live guide, the blink and the head turn.
//    When it cannot start (an old tablet), face-api's own 68 points do this instead.
//  - face-api (MIT, @vladmandic/face-api, /models/face): SSD MobileNet finds the face precisely, then its 68 points
//    align it and the recognition network gives its 128 "face numbers" (descriptor). The numbers - never the picture -
//    go to the server, which matches them against the employee's enrolled looks (and the looks it learnt since).
// Liveness: the person must blink and turn their head the way asked - a printed photo or a picture on a phone does
// neither. A video replayed on another screen could rarely still pass; the check-in picture is kept for HR.
// Quality: every look says whether the face is fit to use (one face, near enough, not too near, in the middle, light
// enough) - the screen shows it green when it is - and the face numbers are the average of a few frames, so one
// blurred frame does not spoil a match.
import type { FaceLandmarker } from '@mediapipe/tasks-vision'
type FaceApi = typeof import('@vladmandic/face-api')
let api: Promise<FaceApi> | null = null
let mesh: FaceLandmarker | null = null
let meshLoading: Promise<FaceLandmarker | null> | null = null
let meshTs = 0 // the landmarker wants a rising time stamp with every frame

/** MediaPipe's Face Landmarker (null when this device cannot run it: face-api's points are used instead). */
function loadMesh(): Promise<FaceLandmarker | null> {
  meshLoading ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
    const real = console.error // its start is announced through console.error ("INFO: Created TensorFlow Lite ...")
    console.error = (...a: unknown[]) => { if (!String(a[0]).startsWith('INFO:')) real(...a) }
    const files = await FilesetResolver.forVisionTasks('/api/face-wasm')
    const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/face/face_landmarker.task', delegate }, runningMode: 'VIDEO', numFaces: 2,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5, outputFaceBlendshapes: true,
    })
    // the CPU (WebAssembly): face-api already uses the GPU, and two GPU users stall each other on tablets
    mesh = await make('CPU')
    return mesh
  })().catch(() => null)
  return meshLoading
}

/** Loads the models once (about 15 MB, cached by the browser after the first time). */
export function loadFaceId(): Promise<FaceApi> {
  api ??= (async () => {
    const f = await import('@vladmandic/face-api')
    await (f.tf as unknown as { ready: () => Promise<void> }).ready()
    await Promise.all([
      f.nets.tinyFaceDetector.loadFromUri('/models/face'),
      // SSD MobileNet: finds and frames the face precisely for the face numbers, so the same face gives the same numbers
      // on the tablet and on another camera (the tiny detector's looser box made them drift)
      f.nets.ssdMobilenetv1.loadFromUri('/models/face'),
      f.nets.faceLandmark68Net.loadFromUri('/models/face'),
      f.nets.faceRecognitionNet.loadFromUri('/models/face'),
      loadMesh(),
    ])
    await warmUp(f)
    return f
  })().catch((e) => { api = null; throw e })
  return api
}

type Pt = { x: number; y: number }
const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
/** Eye openness (eye aspect ratio): about 0.3 open, lower when closed (how low depends on the face). */
const ear = (p: Pt[]) => (d(p[1], p[5]) + d(p[2], p[4])) / (2 * d(p[0], p[3]))
export const sleep = (t: number) => new Promise((r) => setTimeout(r, t))

export type Box = { x: number; y: number; width: number; height: number }
export type Look = {
  /** a face fit to use: one, near enough, not too near, in the middle, in enough light */
  ok: boolean
  /** what to do when it is not (or a face was found but is not fit) */
  reason?: string
  /** a face was found (ok or not): the guide shows its box */
  face: boolean
  /** eyes' openness: with MediaPipe 0 closed .. 1 open; else the eye aspect ratio (about 0.3 open) */
  eyes: number
  /** MediaPipe: how closed the eyes are, 0..1 (null: not known, face-api's points only) */
  blink: number | null
  /** head turn: about 0 straight; the person's own left < 0, right > 0 */
  yaw: number
  box?: Box
  /** the video's own size, for drawing the box */
  vw: number; vh: number
}

let probe: HTMLCanvasElement | null = null
/** Average brightness (0-255) of the face, from a tiny copy of it. */
function brightness(v: HTMLVideoElement, b: Box): number {
  probe ??= document.createElement('canvas')
  probe.width = 16; probe.height = 16
  const c = probe.getContext('2d', { willReadFrequently: true })
  if (!c) return 128
  c.drawImage(v, b.x, b.y, b.width, b.height, 0, 0, 16, 16)
  const px = c.getImageData(0, 0, 16, 16).data
  let s = 0
  for (let i = 0; i < px.length; i += 4) s += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
  return s / (px.length / 4)
}

/** Is the face fit to use: one, near enough, not too near, in the middle, in enough light? */
function judge(v: HTMLVideoElement, base: Omit<Look, 'ok' | 'reason'> & { box: Box }, second: Box | null, score: number): Look {
  const { box: bx, vw, vh } = base
  if (second && second.width > bx.width * 0.6) return { ...base, ok: false, reason: 'One person at a time, please' }
  const cx = (bx.x + bx.width / 2) / vw, cy = (bx.y + bx.height / 2) / vh
  if (bx.width < vw * 0.17) return { ...base, ok: false, reason: 'Come a little closer' }
  if (bx.width > vw * 0.72) return { ...base, ok: false, reason: 'Move back a little' }
  if (cx < 0.22 || cx > 0.78 || cy < 0.18 || cy > 0.82) return { ...base, ok: false, reason: 'Keep your face in the middle' }
  const light = brightness(v, bx)
  if (light < 55) return { ...base, ok: false, reason: 'More light on your face, please' }
  if (light > 235) return { ...base, ok: false, reason: 'Too bright: step out of the direct light' }
  if (score < 0.55) return { ...base, ok: false, reason: 'Hold still and look at the camera' }
  return { ...base, ok: true }
}

/** MediaPipe: 478 points and the blendshapes of the faces in the frame. */
function meshLook(m: FaceLandmarker, v: HTMLVideoElement): Look {
  const vw = v.videoWidth, vh = v.videoHeight
  meshTs = Math.max(meshTs + 1, performance.now())
  const r = m.detectForVideo(v, meshTs)
  if (!r.faceLandmarks.length) return { ok: false, face: false, reason: 'Look at the camera', eyes: 0, blink: null, yaw: 0, vw, vh }
  const boxes = r.faceLandmarks.map((lm) => {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0
    for (const q of lm) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y }
    return { x: x0 * vw, y: y0 * vh, width: (x1 - x0) * vw, height: (y1 - y0) * vh }
  })
  const order = boxes.map((b, i) => ({ i, a: b.width * b.height })).sort((a, b) => b.a - a.a)
  const i = order[0].i
  const lm = r.faceLandmarks[i]
  const P = (k: number) => ({ x: lm[k].x * vw, y: lm[k].y * vh })
  const a = P(33), b = P(263), nose = P(1)
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  // the raw camera picture is not mirrored: the nose to the picture's right = the person's own left
  const yaw = -(nose.x - mid.x) / d(a, b)
  const cats = r.faceBlendshapes?.[i]?.categories ?? []
  const score = (n: string) => cats.find((c) => c.categoryName === n)?.score
  const l = score('eyeBlinkLeft'), rt = score('eyeBlinkRight')
  const blink = l !== undefined && rt !== undefined ? (l + rt) / 2 : null
  return judge(v, { face: true, eyes: blink === null ? 1 : 1 - blink, blink, yaw, box: boxes[i], vw, vh }, order[1] ? boxes[order[1].i] : null, 1)
}

/** One look at the video: the face, whether it is fit to use, eyes and head turn (no face numbers: cheap). */
export async function look(f: FaceApi, v: HTMLVideoElement): Promise<Look> {
  const vw = v.videoWidth, vh = v.videoHeight
  const none = (reason: string): Look => ({ ok: false, face: false, reason, eyes: 0, blink: null, yaw: 0, vw, vh })
  if (!vw || !vh) return none('Starting the camera…')
  if (mesh) { try { return meshLook(mesh, v) } catch { /* a frame it could not read: face-api's points below */ } }
  const opts = new f.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 })
  const all = await f.detectAllFaces(v, opts).withFaceLandmarks()
  if (!all.length) return none('Look at the camera')
  // the biggest face is the one in front; another clear face near it = two people
  all.sort((a, b) => b.detection.box.area - a.detection.box.area)
  const r = all[0]
  const bx = r.detection.box
  const p = r.landmarks.positions
  const eyes = (ear(p.slice(36, 42)) + ear(p.slice(42, 48))) / 2
  const mid = { x: (p[36].x + p[45].x) / 2, y: (p[36].y + p[45].y) / 2 }
  const yaw = -(p[30].x - mid.x) / d(p[36], p[45])
  const two = all[1]?.detection.box
  return judge(v, { face: true, eyes, blink: null, yaw, box: { x: bx.x, y: bx.y, width: bx.width, height: bx.height }, vw, vh },
    two ? { x: two.x, y: two.y, width: two.width, height: two.height } : null, r.detection.score)
}

const descriptorDistance = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0))

/** The face numbers of the one face now in the video (null: no single clear face). */
export async function faceNumbers(f: FaceApi, v: HTMLVideoElement): Promise<number[] | null> {
  // 'none': no face; 'two': two clear faces (never read either)
  const run = async (opts: Parameters<FaceApi['detectAllFaces']>[1]): Promise<number[] | 'none' | 'two'> => {
    const all = await f.detectAllFaces(v, opts).withFaceLandmarks().withFaceDescriptors()
    if (!all.length) return 'none'
    all.sort((x, y) => y.detection.box.area - x.detection.box.area)
    if (all.length > 1 && all[1].detection.box.width > all[0].detection.box.width * 0.6) return 'two'
    return Array.from(all[0].descriptor)
  }
  // the precise detector first; the tiny one only when it finds no face at all (very dim light) - never when it saw two
  const ssd = await run(new f.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 2 }))
  if (ssd === 'two') return null
  const got = ssd === 'none' ? await run(new f.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 })) : ssd
  return Array.isArray(got) ? got : null
}

/**
 * The first run of each network compiles it for the GPU, which can take many seconds on a tablet: done once while
 * "Starting…" shows, on a blank picture, so the first real scan is quick.
 */
async function warmUp(f: FaceApi) {
  const c = document.createElement('canvas')
  c.width = 416; c.height = 416
  const g = c.getContext('2d')!
  g.fillStyle = '#888'; g.fillRect(0, 0, 416, 416)
  try {
    await f.detectAllFaces(c, new f.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 })).withFaceLandmarks().withFaceDescriptors()
    await f.detectAllFaces(c, new f.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 2 }))
    await f.computeFaceDescriptor(c) // the recognition network (no face is found on a blank picture)
  } catch { /* warming is only a speed-up */ }
}

/** A promise that gives up after `ms` (a stalled GPU must not freeze the screen). */
export function within<T>(p: Promise<T>, ms: number, what = 'The face scan is taking too long'): Promise<T> {
  return Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(what)), ms))])
}

/**
 * The face numbers of a few frames, averaged (steadier than one frame): up to 6 tries for 3 good frames that agree
 * (the same face), else 2, else the one frame there is. null only when no frame had a single clear face.
 */
export async function steadyNumbers(f: FaceApi, v: HTMLVideoElement, frames = 3): Promise<number[] | null> {
  const got: number[][] = []
  for (let i = 0; i < frames * 2 && got.length < frames; i++) {
    const n = await within(faceNumbers(f, v), 8000, 'Reading the face took too long: hold still and try again')
    if (n) {
      // a frame unlike the others (someone moved in or out): start again from it
      if (got.length && got.some((g) => descriptorDistance(g, n) > 0.5)) got.length = 0
      got.push(n)
    }
    await sleep(50)
  }
  if (!got.length) return null
  return got[0].map((_, k) => got.reduce((acc, g) => acc + g[k], 0) / got.length)
}

export type Challenge = 'blink' | 'left' | 'right'
/** Blink, then turn one way (picked at random each time, so a recording made earlier is unlikely to fit). */
export const challenges = (): Challenge[] => ['blink', Math.random() < 0.5 ? 'left' : 'right']
export const CHALLENGE_TEXT: Record<Challenge, string> = { blink: 'Blink your eyes', left: 'Turn your head to your LEFT', right: 'Turn your head to your RIGHT' }
/** How far the head must turn for a turn challenge. */
const TURN = 0.16

/**
 * A blink. MediaPipe: the eyes' blink score goes over 0.5 and back under 0.3 (after being seen open). Otherwise
 * measured against the person's own open eyes (people's eyes and cameras differ): the eyes drop to well under their
 * open size and open again.
 */
export class BlinkWatch {
  private open = 0
  private closed = false
  /** MediaPipe: the lowest blink score seen = this person's open eyes (people's open eyes score 0.05 .. 0.4) */
  private base: number | null = null
  done = false
  add(l: Look) {
    if (!l.face || this.done) return
    if (l.blink !== null) {
      if (this.base === null || l.blink < this.base) this.base = l.blink
      if (!this.closed && l.blink > Math.max(0.45, this.base + 0.3)) this.closed = true
      else if (this.closed && l.blink < this.base + 0.15) this.done = true
      return
    }
    if (!this.open) { this.open = l.eyes; return }
    if (!this.closed && l.eyes > this.open * 0.9) this.open = this.open * 0.8 + l.eyes * 0.2 // follow the open size
    if (!this.closed && l.eyes < this.open * 0.78) this.closed = true
    else if (this.closed && l.eyes > this.open * 0.9) this.done = true
  }
  /** the person's open-eye size (0 = not seen yet) */
  get openSize() { return this.open }
  /** are the eyes open now (not mid-blink)? */
  eyesOpen(l: Look) { return l.blink !== null ? l.blink < (this.base ?? 0.35) + 0.15 : !this.open || l.eyes > this.open * 0.8 }
}

/** A JPEG of the video frame (the check-in picture). */
export function snapshot(v: HTMLVideoElement, max = 640): Promise<Blob | null> {
  const s = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s)
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8))
}

export type ScanStep = { text: string; done: number; total: number; look: Look | null }

/**
 * The whole scan, by itself once started: wait for a good face (green), the challenges one after another (a blink not
 * caught in 8 seconds becomes a turn the other way, so nobody is stuck), then the face numbers of a straight look,
 * taken automatically. onStep is called on every look (for the green / amber guide). Gives up after `ms`.
 */
export async function liveScan(v: HTMLVideoElement, onStep: (s: ScanStep) => void, ms = 35_000) {
  const f = await loadFaceId()
  const list = challenges()
  const total = list.length + 1
  const end = Date.now() + ms
  const timeUp = () => { if (Date.now() > end) throw new Error('Time is up: press the button and try again') }
  const blink = new BlinkWatch()
  for (let i = 0; i < list.length; i++) {
    let c = list[i]
    const started = Date.now()
    for (;;) {
      timeUp()
      const l = await look(f, v)
      if (c === 'blink') blink.add(l)
      const did = c === 'blink' ? blink.done : l.face && (c === 'left' ? l.yaw < -TURN : l.yaw > TURN)
      if (did) { onStep({ text: 'Good', done: i + 1, total, look: l }); break }
      // the blink was not caught (camera, glasses, light): a turn the other way instead
      if (c === 'blink' && Date.now() - started > 8000) { c = list[list.length - 1] === 'left' ? 'right' : 'left' }
      onStep({ text: l.face || !l.reason ? CHALLENGE_TEXT[c] : `${CHALLENGE_TEXT[c]} · ${l.reason}`, done: i, total, look: l })
      await sleep(30)
    }
    await sleep(250)
  }
  for (;;) {
    timeUp()
    const l = await look(f, v)
    const straight = l.ok && Math.abs(l.yaw) < 0.12 && blink.eyesOpen(l)
    onStep({ text: straight ? 'Hold still…' : l.ok ? 'Now look straight at the camera' : l.reason ?? 'Look straight at the camera', done: list.length, total, look: l })
    if (straight) {
      const photo = await snapshot(v)
      const numbers = await steadyNumbers(f, v)
      if (numbers) return { numbers, liveness: { blink: true as const, turn: true as const }, photo }
    }
    await sleep(40)
  }
}

/** Looks at the video again and again (one at a time, never piling up) until stopped: for the guide when idle. */
export function watchFace(v: () => HTMLVideoElement | null, onLook: (l: Look) => void, every = 250): () => void {
  let on = true
  void (async () => {
    const f = await loadFaceId().catch(() => null)
    while (on && f) {
      const el = v()
      if (el?.videoWidth && document.visibilityState === 'visible') {
        try { const l = await look(f, el); if (on) onLook(l) } catch { /* a frame that failed: the next one */ }
      }
      await sleep(every)
    }
  })()
  return () => { on = false }
}
