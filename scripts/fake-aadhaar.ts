// Made-up Aadhaar cards for tests (no real Aadhaar data): a secure QR built the way UIDAI does, drawn on a card-sized
// picture. Used by scripts/aadhaar-card-test.ts and the browser journey (scripts/e2e.ts).
import { randomBytes } from 'crypto'
import { gzipSync } from 'zlib'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import QRCode from 'qrcode'

/** A made-up secure QR: V2, reference id (last 4 digits + time), name, dob, gender, address..., photo, signature. */
export function secureQr(name: string, dob: string, last4: string): string {
  const f = ['V2', '3', `${last4}20260101120000000`, name, dob, 'F', 'C/O Test Parent', 'Ludhiana', '', '12', 'Test Nagar', '141001', 'Ludhiana', 'Punjab', 'Main Road', 'Ludhiana', 'Ludhiana', '1234']
  const head = Buffer.concat(f.map((s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.from([0xff])])))
  const all = Buffer.concat([head, randomBytes(600) /* the photo */, randomBytes(256) /* the signature */])
  return BigInt('0x' + gzipSync(all).toString('hex')).toString(10)
}

/** The QR drawn on a white card-sized picture (as a phone photo of a card would show it), as PNG and JPEG bytes. */
export async function card(text: string): Promise<{ png: Buffer; jpg: Buffer }> {
  const qr = PNG.sync.read(await QRCode.toBuffer(text, { errorCorrectionLevel: 'M', scale: 4, margin: 2 }) /* all digits: numeric mode on its own */)
  const W = 1600, H = 1000, img = new PNG({ width: W, height: H })
  img.data.fill(255)
  const ox = 900, oy = (H - qr.height) >> 1
  for (let y = 0; y < qr.height; y++) for (let x = 0; x < qr.width; x++) {
    const s = (y * qr.width + x) * 4, d = ((oy + y) * W + ox + x) * 4
    img.data[d] = qr.data[s]; img.data[d + 1] = qr.data[s + 1]; img.data[d + 2] = qr.data[s + 2]
  }
  return { png: PNG.sync.write(img), jpg: Buffer.from(jpeg.encode({ data: img.data, width: W, height: H }, 85).data) }
}
