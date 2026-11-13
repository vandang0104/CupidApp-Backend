// Rate limit: đăng nhập sai liên tục bị chặn sau 10 lần / IP, trả đúng định dạng lỗi chung.
// helpers.ts mặc định tắt rate limit cho các file khác; file này bật lại TRƯỚC khi import (import động).
process.env.RATE_LIMIT_ENABLED = "true";

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
const { Client, PASSWORD, cleanup, disconnect, expectError, registerUser, startServer } = await import("./helpers.js");
type TestServer = Awaited<ReturnType<typeof startServer>>;

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

it("đăng nhập sai 10 lần vẫn 401, lần 11 → 429 TOO_MANY_REQUESTS kèm retryAfter và header Retry-After", async () => {
  const u = await registerUser(server.url);
  const anon = new Client(server.url);
  for (let i = 0; i < 10; i++) {
    expectError(await anon.post("/auth/login", { email: u.email, password: "Sai12345" }), 401, "INVALID_CREDENTIALS");
  }
  // Lần 11: kể cả mật khẩu đúng cũng bị chặn (chặn theo IP, không phân biệt đúng sai)
  const blocked = await anon.post("/auth/login", { email: u.email, password: PASSWORD });
  expectError(blocked, 429, "TOO_MANY_REQUESTS");
  assert.ok(blocked.body.error.details.retryAfter > 0 && blocked.body.error.details.retryAfter <= 15 * 60);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.ok(blocked.headers.get("ratelimit"), "có header RateLimit chuẩn draft-7");
});

it("gửi OTP quá 5 lần / IP → 429 TOO_MANY_REQUESTS (trước cả giới hạn theo email)", async () => {
  // registerUser ở test trên đã dùng 1 lượt của IP này, nên còn 4 lượt 200 rồi tới 429.
  const anon = new Client(server.url);
  let successes = 1;
  let last;
  for (let i = 0; i < 6; i++) {
    last = await anon.post("/auth/register/otp", { email: `rl-${i}-${Date.now()}@test.cupid.dev` });
    if (last.status === 429) break;
    assert.equal(last.status, 200, JSON.stringify(last.body));
    successes++;
  }
  expectError(last!, 429, "TOO_MANY_REQUESTS");
  assert.equal(successes, 5, "đúng 5 lần được gửi OTP trong 15 phút / IP");
  // Các endpoint khác không bị ảnh hưởng bởi bộ đếm của OTP
  assert.equal((await anon.get("/me")).status, 401);
});
