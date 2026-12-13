// Token04 ZEGOCLOUD: sinh rồi giải mã ngược bằng cùng thuật toán, đúng appId, userId, thời hạn. Không cần DB.
import assert from "node:assert/strict";
import { it } from "node:test";
import { generateToken04 } from "../src/lib/zego-token.js";
import { decodeToken04 } from "./zego-decode.js";

const APP_ID = 123456789;
const SECRET = "0123456789abcdef0123456789abcdef"; // 32 ký tự, giả

it("sinh token 04 giải mã lại được: đúng appId, userId, hạn dùng, payload", () => {
  const before = Math.floor(Date.now() / 1000);
  const token = generateToken04(APP_ID, "user-abc", SECRET, 3600);
  const after = Math.floor(Date.now() / 1000);
  assert.ok(token.startsWith("04"));

  const info = decodeToken04(token, SECRET);
  assert.equal(info.app_id, APP_ID);
  assert.equal(info.user_id, "user-abc");
  assert.ok(info.ctime >= before && info.ctime <= after);
  assert.equal(info.expire - info.ctime, 3600);
  assert.equal(info.headerExpire, info.expire, "phần đầu token ghi cùng hạn với phần mã hóa");
  assert.equal(info.payload, "");
  assert.ok(Number.isInteger(info.nonce) && info.nonce >= -(2 ** 31) && info.nonce < 2 ** 31, "nonce là int32");
});

it("mỗi lần sinh ra một token khác (nonce ngẫu nhiên)", () => {
  assert.notEqual(generateToken04(APP_ID, "u", SECRET, 60), generateToken04(APP_ID, "u", SECRET, 60));
});

it("sai ServerSecret thì không giải mã được (GCM kiểm tra auth tag)", () => {
  const token = generateToken04(APP_ID, "u", SECRET, 60);
  assert.throws(() => decodeToken04(token, "ffffffffffffffffffffffffffffffff"));
});

it("tham số sai thì ném lỗi", () => {
  assert.throws(() => generateToken04(0, "u", SECRET, 60), /appID/);
  assert.throws(() => generateToken04(APP_ID, "", SECRET, 60), /userId/);
  assert.throws(() => generateToken04(APP_ID, "x".repeat(65), SECRET, 60), /userId/);
  assert.throws(() => generateToken04(APP_ID, "u", "short", 60), /32 byte/);
  assert.throws(() => generateToken04(APP_ID, "u", SECRET, 0), /effectiveTime/);
});
