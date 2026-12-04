import "dotenv/config.js";
import * as uWS from "uWebSockets.js";
import pino from "pino";
import { readJson, sendJson } from "./json.js";
import Plc from "./Plc_V2.js";

const DBNR = Number(process.env.DB_NR);

const logger = pino();

const log = (req) => {
  logger.info({
    "user-agent": req.getHeader("user-agent"),
    method: req.getMethod(),
    url: req.getUrl(),
  });
};

const cancel = async (res, req, plc) => {
  try {
    log(req);
    res.onAborted(() => {
      res.aborted = true;
    });
    const status = req.getParameter(0);
    const buffer = Buffer.allocUnsafe(1);
    buffer.writeUInt8(parseInt(status), 0);
    const start = Number(process.env.OFFSET_BITS) * 8 + 6; // PLC R.BIT[6]
    const done = await plc.write(0x84, DBNR, start, 1, 0x01, buffer);
    sendJson(res, { message: done ? status : "error" });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const close = async (res, req, plc) => {
  try {
    log(req);
    res.onAborted(() => {
      res.aborted = true;
    });
    const status = req.getParameter(0);
    const buffer = Buffer.allocUnsafe(1);
    buffer.writeUInt8(parseInt(status), 0);
    const start = Number(process.env.OFFSET_BITS) * 8 + 8; // PLC R.BIT[8]
    const done = await plc.write(0x84, DBNR, start, 1, 0x01, buffer);
    sendJson(res, { message: done ? status : "error" });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const confirm = async (res, req, plc) => {
  try {
    log(req);
    res.onAborted(() => {
      res.aborted = true;
    });
    const status = req.getParameter(0);
    const buffer = Buffer.allocUnsafe(1);
    buffer.writeUInt8(parseInt(status), 0);
    const start = Number(process.env.OFFSET_BITS) * 8 + 7; // PLC R.BIT[7]
    const done = await plc.write(0x84, DBNR, start, 1, 0x01, buffer);
    sendJson(res, { message: done ? status : "error" });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const key = async (res, req, plc) => {
  try {
    log(req);
    res.onAborted(() => {
      res.aborted = true;
    });
    const key = req.getParameter(0);
    console.log("/api/key", typeof key, key);
    const buffer = Buffer.allocUnsafe(1);
    buffer.writeUInt8(parseInt(key, 16), 0);
    // // const buffer = Buffer.from(key)
    console.log("/api/key", typeof key, key, buffer);
    const done = await plc.write(
      0x84,
      DBNR,
      Number(process.env.OFFSET_KEY),
      1,
      0x02,
      buffer,
    );
    sendJson(res, { message: done ? key : "error" });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const motion = async (res, req, plc) => {
  try {
    log(req);
    res.onAborted(() => {
      res.aborted = true;
    });
    const status = req.getParameter(0);
    const buffer = Buffer.allocUnsafe(1);
    buffer.writeUInt8(parseInt(status), 0);
    const start = Number(process.env.OFFSET_BITS) * 8 + 9; // PLC R.BIT[9]
    const done = await plc.write(0x84, DBNR, start, 1, 0x01, buffer);
    sendJson(res, { message: done ? status : "error" });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const pin = async (res, req, plc) => {
  try {
    log(req);
    readJson(res, async (json) => {
      const { pin } = json;
      // const regexp = /^[a-fA-F0-9]{3}$/
      // console.log(json, regexp.test(json.pin))
      const buffer = Buffer.alloc(2);
      buffer.writeInt16BE(parseInt(pin, 16), 0); // string to hex
      const done = await plc.write(
        0x84,
        DBNR,
        Number(process.env.OFFSET_PIN),
        2,
        0x02,
        buffer,
      );
      sendJson(res, { pin, written: done });
    });
  } catch (e) {
    logger.error(new Error(e));
    sendJson(res, { message: "error" });
  }
};

const tag = (res, req, plc) => {
  log(req);
  readJson(
    res,
    async (body) => {
      const { uid, data } = body ?? {};
      if (
        typeof uid !== "string" ||
        !/^(?:[a-fA-F0-9]{2}){1,8}$/.test(uid) ||
        /^0+$/.test(uid)
      ) {
        return sendJson(res, { written: false, message: "Invalid tag UID" });
      }

      const uidOnly = data == null || data === "";
      if (!uidOnly && (typeof data !== "string" || !/^F[0-9]{6}E$/.test(data))) {
        return sendJson(res, { written: false, message: "Invalid tag data" });
      }

      const uidOffset = Number(process.env.OFFSET_UID?.trim() || NaN);
      const dataOffset = Number(process.env.OFFSET_DATA?.trim() || NaN);
      if (
        !Number.isInteger(uidOffset) ||
        uidOffset < 0 ||
        (!uidOnly && (!Number.isInteger(dataOffset) || dataOffset < 0))
      ) {
        logger.error("Invalid PLC tag offsets");
        return sendJson(res, {
          written: false,
          message: "Invalid PLC tag configuration",
        });
      }

      const uidBuffer = Buffer.from(uid.padEnd(16, "0"), "hex");
      const dataBuffer = uidOnly ? undefined : Buffer.alloc(4);
      if (dataBuffer) {
        dataBuffer.writeInt16BE(Number(data.slice(1, 3)), 0);
        dataBuffer.writeInt16BE(Number(data.slice(3, 7)), 2);
      }

      try {
        const result = await plc.writeTag(uidOffset, uidBuffer, dataOffset, dataBuffer);
        if (result === "busy") {
          return sendJson(res, { written: false, message: "Previous tag still pending" });
        }
        if (!result) {
          return sendJson(res, { written: false, message: "PLC tag write failed" });
        }
        sendJson(res, { uid, data, written: true });
      } catch (error) {
        logger.error(error);
        sendJson(res, { written: false, message: "PLC tag write failed" });
      }
    },
    () => {
      res.aborted = true;
    },
  );
};

const app = async () => {
  try {
    const plc = new Plc();
    plc.run();
    const app = uWS
      .App()
      .listen(Number(process.env.PORT), (token) => logger.info(token));
    app
      .get(process.env.PATHNAME + "/cancel/:status", async (res, req) =>
        cancel(res, req, plc),
      )
      .get(process.env.PATHNAME + "/close/:status", async (res, req) =>
        close(res, req, plc),
      )
      .get(process.env.PATHNAME + "/confirm/:status", async (res, req) =>
        confirm(res, req, plc),
      )
      .get(process.env.PATHNAME + "/key/:status", async (res, req) =>
        key(res, req, plc),
      )
      .get(process.env.PATHNAME + "/motion/:status", async (res, req) =>
        motion(res, req, plc),
      )
      .post(process.env.PATHNAME + "/pin", async (res, req) =>
        pin(res, req, plc),
      )
      .post(process.env.PATHNAME + "/tag", async (res, req) =>
        tag(res, req, plc),
      )
      .ws(process.env.PATHNAME, {
        open: (ws) => ws.subscribe(process.env.PATHNAME),
      })
      .any("/*", (res, req) => {
        log(req);
        res.end("aps-kiosk-api - resource not found");
      });
    // const plc = new Plc()
    // plc.run()
    plc.on("pub", ({ channel, data }) => app.publish(channel, data));
  } catch (e) {
    logger.error(new Error(e));
    process.exit(1);
  }
};

app();
