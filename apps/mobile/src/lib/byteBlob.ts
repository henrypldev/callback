type Bytes = ArrayBuffer | ArrayBufferView<ArrayBuffer>

const isBytes = (part: BlobPart): part is Bytes =>
  ArrayBuffer.isView(part) || Object.prototype.toString.call(part) === '[object ArrayBuffer]'

const isBlob = (part: BlobPart) => typeof part !== 'string' && !isBytes(part)

function asBytes(part: BlobPart): Uint8Array {
  if (typeof part === 'string') {
    return new TextEncoder().encode(part)
  }
  if (ArrayBuffer.isView(part)) {
    return new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
  }
  if (isBytes(part)) {
    return new Uint8Array(part)
  }
  throw new TypeError('A Blob of bytes cannot also hold a Blob')
}

function joined(parts: ReadonlyArray<BlobPart>) {
  const chunks = parts.map(asBytes)
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

const NativeBlob = globalThis.Blob

class BlobAcceptingBytes extends NativeBlob {
  readonly #bytes: Uint8Array<ArrayBuffer> | null

  constructor(parts: Array<BlobPart> = [], options?: BlobPropertyBag) {
    const bytes = parts.some(isBlob) ? null : joined(parts)
    super(bytes ? [] : parts, options)
    this.#bytes = bytes
  }

  override get size() {
    return this.#bytes?.byteLength ?? super.size
  }

  override arrayBuffer() {
    return this.#bytes ? Promise.resolve(this.#bytes.slice().buffer) : super.arrayBuffer()
  }

  override text() {
    return this.#bytes ? Promise.resolve(new TextDecoder().decode(this.#bytes)) : super.text()
  }
}

/** Runs `work` while Blob accepts byte parts, which postal-mime needs and React Native's Blob refuses. */
export async function withBytesInBlobs<T>(work: () => Promise<T>): Promise<T> {
  globalThis.Blob = BlobAcceptingBytes
  try {
    return await work()
  } finally {
    globalThis.Blob = NativeBlob
  }
}
