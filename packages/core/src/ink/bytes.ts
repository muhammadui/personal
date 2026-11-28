/**
 * Byte helpers for the ink codec (docs/plans/notebooks-data-model.md section 5).
 * Varints are unsigned LEB128 (up to 2^53 - 1); signed values use zigzag.
 * The reader never throws: any read past the end or overlong varint marks it as failed.
 */

const MAX_VARINT_BYTES = 8 // 56 bits, enough for every value we store (< 2^53)

export class ByteWriter {
  private buf = new Uint8Array(64)
  private len = 0

  private ensure(n: number) {
    if (this.len + n <= this.buf.length) return
    let size = this.buf.length * 2
    while (size < this.len + n) size *= 2
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }

  u8(v: number) {
    this.ensure(1)
    this.buf[this.len++] = v & 0xff
  }

  u16(v: number) {
    this.u8(v & 0xff)
    this.u8((v >>> 8) & 0xff)
  }

  f32(v: number) {
    this.ensure(4)
    new DataView(this.buf.buffer, this.buf.byteOffset).setFloat32(this.len, v, true)
    this.len += 4
  }

  /** Unsigned LEB128. `v` must be a non-negative safe integer. */
  varint(v: number) {
    let n = v
    for (;;) {
      const low = n % 128
      n = Math.floor(n / 128)
      if (n === 0) {
        this.u8(low)
        return
      }
      this.u8(low | 0x80)
    }
  }

  zigzag(v: number) {
    this.varint(v >= 0 ? v * 2 : -v * 2 - 1)
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.len)
  }
}

export class ByteReader {
  pos = 0
  failed = false

  constructor(private readonly buf: Uint8Array) {}

  get done(): boolean {
    return this.pos >= this.buf.length
  }

  u8(): number {
    if (this.pos >= this.buf.length) {
      this.failed = true
      return 0
    }
    return this.buf[this.pos++] as number
  }

  u16(): number {
    const lo = this.u8()
    const hi = this.u8()
    return lo | (hi << 8)
  }

  f32(): number {
    if (this.pos + 4 > this.buf.length) {
      this.failed = true
      this.pos = this.buf.length
      return 0
    }
    const v = new DataView(this.buf.buffer, this.buf.byteOffset).getFloat32(this.pos, true)
    this.pos += 4
    return v
  }

  varint(): number {
    let result = 0
    let scale = 1
    for (let i = 0; i < MAX_VARINT_BYTES; i++) {
      const b = this.u8()
      if (this.failed) return 0
      result += (b & 0x7f) * scale
      if ((b & 0x80) === 0) return result
      scale *= 128
    }
    this.failed = true
    return 0
  }

  zigzag(): number {
    const v = this.varint()
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2
  }
}
