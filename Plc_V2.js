import { EventEmitter } from 'events'
import pino from 'pino'
import snap7 from 'node-snap7'
import util from 'util'

const logger = pino()

const IP = process.env.IP
const RACK = Number(process.env.RACK)
const SLOT = Number(process.env.SLOT)
const DBNR = Number(process.env.DB_NR)
const INIT = Number(process.env.DB_START)
const AMOUNT = Number(process.env.DB_AMOUNT)
const OFFSET_BITS = Number(process.env.OFFSET_BITS)
const POLL = Number(process.env.POLL) || 200
const RECONNECT_DELAY = 1000
const MAX_PENDING_WRITES = 8
const STATE_SIZE = 20

class PLC extends EventEmitter {
  constructor () {
    super()
    this.client = new snap7.S7Client()
    this.online = false
    this.pendingWrites = []
    this.busy = false
    this.pollDue = false
    this.polling = false
    this.retryAt = 0
  }

  data (buffer) {
    // console.log(buffer)
    return {
      comm: this.online,
      lang: buffer.readInt16BE(0),
      page: buffer.readInt16BE(2),
      card: buffer.readInt16BE(4),
      uid: buffer.slice(6, 14).toString('hex').toUpperCase(),
      closeMesg: buffer.readInt16BE(6 + 8),
      errorMesg: buffer.readInt16BE(8 + 8),
      successMesg: buffer.readInt16BE(10 + 8)
    }
  }

  publish (buffer) {
    this.emit('pub', {
      channel: process.env.PATHNAME,
      data: JSON.stringify(this.data(buffer))
    })
  }

  goOffline (error) {
    this.online = false
    this.retryAt = performance.now() + RECONNECT_DELAY
    for (const { resolve } of this.pendingWrites.splice(0)) resolve(false)
    logger.error(typeof error === 'number' ? this.client.ErrorText(error) : error)
    this.publish(Buffer.alloc(STATE_SIZE))
    this.client.Disconnect()
  }

  async poll () {
    if (!this.online) {
      if (performance.now() < this.retryAt) return
      await connectTo(this.client)
    }

    await writeArea(this.client, 0x84, DBNR, OFFSET_BITS * 8, 1, 0x01, Buffer.from([1]))
    const buffer = await readArea(this.client, 0x84, DBNR, INIT, AMOUNT, 0x02)
    this.online = true
    this.publish(buffer)
  }

  run () {
    setInterval(() => {
      if (this.polling) return
      this.pollDue = true
      void this.drain()
    }, POLL)
  }

  async drain () {
    if (this.busy) return
    this.busy = true
    try {
      while (this.pollDue || this.pendingWrites.length > 0) {
        if (this.pollDue) {
          this.pollDue = false
          this.polling = true
          try {
            await this.poll()
          } catch (error) {
            this.goOffline(error)
          } finally {
            this.polling = false
          }
          continue
        }

        const { operation, resolve } = this.pendingWrites.shift()
        try {
          resolve(await operation())
        } catch (error) {
          resolve(false)
          this.goOffline(error)
        }
      }
    } finally {
      this.busy = false
    }
  }

  async write (...args) {
    return this.enqueueWrite(() => writeArea(this.client, ...args))
  }

  async writeTag (uidOffset, uid, dataOffset, data) {
    return this.enqueueWrite(async () => {
      const currentUid = await readArea(this.client, 0x84, DBNR, uidOffset, uid.length, 0x02)
      if (currentUid.length !== uid.length) throw new Error('Incomplete PLC tag UID')
      if (currentUid.some(byte => byte !== 0)) return 'busy'

      // The PLC scans a nonzero UID as the signal that the tag is ready.
      if (data) await writeArea(this.client, 0x84, DBNR, dataOffset, data.length, 0x02, data)
      return writeArea(this.client, 0x84, DBNR, uidOffset, uid.length, 0x02, uid)
    })
  }

  async enqueueWrite (operation) {
    if (!this.online || this.pendingWrites.length >= MAX_PENDING_WRITES) return false
    return new Promise(resolve => {
      this.pendingWrites.push({ operation, resolve })
      void this.drain()
    })
  }
}

const connectTo = util.promisify((client, callback) => client.ConnectTo(IP, RACK, SLOT, callback))

const readArea = util.promisify(
  (client, area, dbNumber, start, amount, wordLen, callback) => {
    client.ReadArea(area, dbNumber, start, amount, wordLen, function (
      err,
      data
    ) {
      if (err) return callback(err)
      callback(err, data)
    })
  }
)

const writeArea = util.promisify(
  (client, area, dbNumber, start, amount, wordLen, buffer, callback) => {
    client.WriteArea(area, dbNumber, start, amount, wordLen, buffer, function (
      err
    ) {
      if (err) return callback(err)
      callback(err, true)
    })
  }
)

export default PLC
