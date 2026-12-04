const MAX_JSON_BYTES = 1024

export class HttpError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}

export const markAborted = res => {
  res.aborted = true
}

export const readJson = (res, req) => new Promise((resolve, reject) => {
  let finished = false
  res.onAborted(() => {
    finished = true
    markAborted(res)
    reject(new Error('Request aborted'))
  })

  const length = req.getHeader('content-length')
  if (Number(length) > MAX_JSON_BYTES) {
    return reject(new HttpError('413 Payload Too Large', 'JSON body is too large'))
  }
  if ((!length || Number(length) === 0) && !req.getHeader('transfer-encoding')) {
    return reject(new HttpError('400 Bad Request', 'JSON body is required'))
  }

  const buffer = Buffer.allocUnsafe(MAX_JSON_BYTES)
  let bytes = 0
  res.onData((chunk, last) => {
    if (finished) return
    if (bytes + chunk.byteLength > MAX_JSON_BYTES) {
      finished = true
      return reject(new HttpError('413 Payload Too Large', 'JSON body is too large'))
    }

    // uWebSockets.js owns the ArrayBuffer and can reuse it after this callback.
    buffer.set(new Uint8Array(chunk), bytes)
    bytes += chunk.byteLength
    if (!last) return
    finished = true
    try {
      resolve(JSON.parse(buffer.toString('utf8', 0, bytes)))
    } catch {
      reject(new HttpError('400 Bad Request', 'Invalid JSON body'))
    }
  })
})

export const sendJson = (res, data, status = '200 OK') => {
  if (res.aborted) return
  res.cork(() => {
    res.writeStatus(status)
      .writeHeader('Content-Type', 'application/json')
      .writeHeader('Cache-Control', 'no-store')
      .end(JSON.stringify(data))
  })
}
