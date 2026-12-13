// Giải mã ngược Token04 (bản AES-GCM) bằng cùng ServerSecret, để test kiểm tra token backend sinh ra.
// Máy chủ ZEGO tự giải mã phía họ nên server không cần hàm này. Cấu trúc token: xem src/lib/zego-token.ts.
import { createDecipheriv } from "node:crypto";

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

/** Ném Error nếu token sai định dạng hoặc sai khóa (GCM kiểm tra auth tag). */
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
