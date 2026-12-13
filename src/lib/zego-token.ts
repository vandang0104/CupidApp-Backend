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
import { createCipheriv, randomBytes, randomInt } from "node:crypto";

const VERSION_FLAG = "04";
const AES_GCM_MODE = 1;

type Token04Info = {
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
