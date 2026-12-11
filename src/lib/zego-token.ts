// Token04 của ZEGOCLOUD: "vé vào phòng" để app Android đăng nhập phòng gọi video.
//
// Nguồn: mã chính thức của ZEGOCLOUD, repo GitHub zegoim/zego_server_assistant, nhánh release/github,
// file token/nodejs/token04/server/zegoServerAssistant.ts, bản "NodeJS支持AES/GCM" (commit d2e186e, 05/11/2024).
// Chuyển sang TypeScript, chỉ dùng node:crypto (không thêm thư viện npm), bỏ console.log văn bản gốc.
//
// Thuật toán (phiên bản 04, chế độ AES-GCM):
//   1. Thông tin token = JSON { app_id, user_id, nonce (int32 ngẫu nhiên), ctime, expire, payload }.
//   2. Mã hóa JSON bằng AES-256-GCM, khóa = ServerSecret (chuỗi 32 ký tự), nonce GCM 12 byte ngẫu nhiên.
//      Bản mã = phần mã hóa + auth tag 16 byte.
//   3. Ghép nhị phân (big-endian): expire (int64) | độ dài nonce (uint16) | nonce | độ dài bản mã (uint16) | bản mã | mode (uint8 = 1 là GCM).
//   4. Token = "04" + base64(chuỗi nhị phân trên).
// Máy chủ ZEGO giữ cùng ServerSecret nên giải mã lại được và kiểm tra app_id, user_id, hạn dùng.
// payload rỗng = token cơ bản (vào phòng nào cũng được). Token gắn với phòng cần nhờ ZEGO bật riêng, nên không dùng.
import { createCipheriv, createDecipheriv, randomBytes, randomInt } from "node:crypto";

const VERSION_FLAG = "04";
const AES_GCM_MODE = 1;
const GCM_TAG_LENGTH = 16;

export type Token04Info = {
  app_id: number;
  user_id: string;
  nonce: number;
  ctime: number;
  expire: number;
  payload: string;
};

/** Sinh Token04 cho `userId` vào ZEGO, sống `effectiveTimeInSeconds` giây. Ném Error nếu tham số sai. */
export function generateToken04(
  appId: number,
  userId: string,
  secret: string,
  effectiveTimeInSeconds: number,
  payload = "",
): string {
  if (!Number.isInteger(appId) || appId <= 0) throw new Error("appID invalid");
  if (!userId || userId.length > 64) throw new Error("userId invalid");
  if (Buffer.byteLength(secret) !== 32) throw new Error("secret must be a 32 byte string");
  if (!(effectiveTimeInSeconds > 0)) throw new Error("effectiveTimeInSeconds invalid");

  const ctime = Math.floor(Date.now() / 1000);
  const info: Token04Info = {
    app_id: appId,
    user_id: userId,
    nonce: randomInt(-(2 ** 31), 2 ** 31), // int32 như bản gốc (cận trên không tính)
    ctime,
    expire: ctime + effectiveTimeInSeconds,
    payload,
  };

  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(secret), nonce);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(info), "utf8"), cipher.final(), cipher.getAuthTag()]);

  const expire = Buffer.alloc(8);
  expire.writeBigInt64BE(BigInt(info.expire));
  const nonceLen = Buffer.alloc(2);
  nonceLen.writeUInt16BE(nonce.length);
  const encLen = Buffer.alloc(2);
  encLen.writeUInt16BE(encrypted.length);
  const mode = Buffer.from([AES_GCM_MODE]);

  return VERSION_FLAG + Buffer.concat([expire, nonceLen, nonce, encLen, encrypted, mode]).toString("base64");
}

/**
 * Giải mã ngược Token04 (bản GCM) bằng cùng ServerSecret. Chỉ dùng để test và tự kiểm tra; máy chủ ZEGO tự giải mã phía họ.
 * Ném Error nếu token sai định dạng hoặc sai khóa (GCM kiểm tra auth tag).
 */
export function decodeToken04(token: string, secret: string): Token04Info & { headerExpire: number } {
  if (!token.startsWith(VERSION_FLAG)) throw new Error("Không phải Token04");
  const buf = Buffer.from(token.slice(VERSION_FLAG.length), "base64");
  let pos = 0;
  const headerExpire = Number(buf.readBigInt64BE(pos));
  pos += 8;
  const nonceLen = buf.readUInt16BE(pos);
  pos += 2;
  const nonce = buf.subarray(pos, pos + nonceLen);
  pos += nonceLen;
  const encLen = buf.readUInt16BE(pos);
  pos += 2;
  const encrypted = buf.subarray(pos, pos + encLen);
  pos += encLen;
  if (buf.readUInt8(pos) !== AES_GCM_MODE || pos + 1 !== buf.length) throw new Error("Token04 sai định dạng");

  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(secret), nonce);
  decipher.setAuthTag(encrypted.subarray(encrypted.length - GCM_TAG_LENGTH));
  const plain = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - GCM_TAG_LENGTH)), decipher.final()]);
  return { ...(JSON.parse(plain.toString("utf8")) as Token04Info), headerExpire };
}
