import "dotenv/config.js";
import * as uWS from "uWebSockets.js";
import pino from "pino";
import { HttpError, markAborted, readJson, sendJson } from "./json.js";
import Plc from "./Plc_V2.js";

const DBNR = Number(process.env.DB_NR);

const logger = pino();

const badRequest = (message) => new HttpError("400 Bad Request", message);
const plcUnavailable = () => new HttpError("503 Service Unavailable", "PLC write unavailable");

const handle = (plc, route, action, hasBody = false) => async (res, req) => {
  logger.info({ method: req.getMethod(), route });
  if (!hasBody) res.onAborted(() => markAborted(res));

  try {
    const input = hasBody ? await readJson(res, req) : req.getParameter(0);
    if (res.aborted) return;
    sendJson(res, await action(plc, input));
  } catch (error) {
    if (res.aborted) return;
    let failure = error;
    if (!(failure instanceof HttpError)) {
      logger.error(error);
      failure = new HttpError("500 Internal Server Error", "Internal server error");
    }
    const { status, message } = failure;
    sendJson(res, hasBody ? { written: false, message } : { message }, status);
  }
};

const writeBit = (bit) => async (plc, status) => {
  if (status !== "0" && status !== "1") throw badRequest("Invalid bit status");
  const start = Number(process.env.OFFSET_BITS) * 8 + bit;
  const buffer = Buffer.from([Number(status)]);
  if (!await plc.write(0x84, DBNR, start, 1, 0x01, buffer)) throw plcUnavailable();
  return { message: status };
};

const key = async (plc, status) => {
  if (!/^[01][a-fA-F0-9]$/.test(status)) throw badRequest("Invalid key status");
  const buffer = Buffer.from(status, "hex");
  const start = Number(process.env.OFFSET_KEY);
  if (!await plc.write(0x84, DBNR, start, 1, 0x02, buffer)) throw plcUnavailable();
  return { message: status };
};

const pin = async (plc, body) => {
  const { pin } = body ?? {};
  if (typeof pin !== "string" || !/^[a-fA-F0-9]{3}$/.test(pin)) {
    throw badRequest("PIN must have three hexadecimal digits");
  }

  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(Number.parseInt(pin, 16));
  const start = Number(process.env.OFFSET_PIN);
  if (!await plc.write(0x84, DBNR, start, 2, 0x02, buffer)) throw plcUnavailable();
  return { pin, written: true };
};

const tag = async (plc, body) => {
  const { uid, data } = body ?? {};
  if (
    typeof uid !== "string" ||
    !/^(?:[a-fA-F0-9]{2}){1,8}$/.test(uid) ||
    /^0+$/.test(uid)
  ) {
    throw badRequest("Invalid tag UID");
  }

  const uidOnly = data == null || data === "";
  if (!uidOnly && (typeof data !== "string" || !/^F[0-9]{6}E$/.test(data))) {
    throw badRequest("Invalid tag data");
  }

  const uidOffset = Number(process.env.OFFSET_UID?.trim() || NaN);
  const dataOffset = Number(process.env.OFFSET_DATA?.trim() || NaN);
  if (
    !Number.isInteger(uidOffset) ||
    uidOffset < 0 ||
    (!uidOnly && (!Number.isInteger(dataOffset) || dataOffset < 0))
  ) {
    logger.error("Invalid PLC tag offsets");
    throw new HttpError("500 Internal Server Error", "Invalid PLC tag configuration");
  }

  const uidBuffer = Buffer.from(uid.padEnd(16, "0"), "hex");
  const dataBuffer = uidOnly ? undefined : Buffer.alloc(4);
  if (dataBuffer) {
    dataBuffer.writeInt16BE(Number(data.slice(1, 3)), 0);
    dataBuffer.writeInt16BE(Number(data.slice(3, 7)), 2);
  }

  const result = await plc.writeTag(uidOffset, uidBuffer, dataOffset, dataBuffer);
  if (result === "busy") {
    throw new HttpError("409 Conflict", "Previous tag still pending");
  }
  if (!result) throw plcUnavailable();
  return { uid, data, written: true };
};

const app = async () => {
  try {
    const plc = new Plc();
    const app = uWS
      .App()
      .listen(Number(process.env.PORT), (token) => logger.info(token));
    const prefix = process.env.PATHNAME;
    let lastMessage;
    let lastSentAt = 0;
    app
      .get(prefix + "/cancel/:status", handle(plc, "cancel", writeBit(6)))
      .get(prefix + "/close/:status", handle(plc, "close", writeBit(8)))
      .get(prefix + "/confirm/:status", handle(plc, "confirm", writeBit(7)))
      .get(prefix + "/key/:status", handle(plc, "key", key))
      .get(prefix + "/motion/:status", handle(plc, "motion", writeBit(9)))
      .post(prefix + "/pin", handle(plc, "pin", pin, true))
      .post(prefix + "/tag", handle(plc, "tag", tag, true))
      .ws(prefix, {
        open: (ws) => {
          ws.subscribe(prefix);
          if (lastMessage !== undefined && performance.now() - lastSentAt < 3000) {
            ws.send(lastMessage);
          }
        },
      })
      .any("/*", (res) => {
        sendJson(res, { message: "Resource not found" }, "404 Not Found");
      });
    plc.on("pub", ({ channel, data }) => {
      const now = performance.now();
      if (data === lastMessage && now - lastSentAt < 1000) return;
      lastMessage = data;
      lastSentAt = now;
      app.publish(channel, data);
    });
    plc.run();
  } catch (e) {
    logger.error(new Error(e));
    process.exit(1);
  }
};

app();
