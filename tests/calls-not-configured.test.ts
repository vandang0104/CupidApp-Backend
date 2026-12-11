// Không cấu hình ZEGOCLOUD: POST /calls trả 503 CALL_NOT_CONFIGURED, các API khác vẫn chạy.
// `import` tĩnh được chạy trước mọi câu lệnh khác, nên phải đặt biến rồi mới import helpers (động).
process.env.ZEGO_APP_ID = "";
process.env.ZEGO_SERVER_SECRET = "";
process.env.ZEGO_APP_SIGN = "";

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
const { cleanup, disconnect, expectError, makeMatch, registerUser, startServer } = await import("./helpers.js");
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

it("thiếu ZEGO_APP_ID / ZEGO_SERVER_SECRET: gọi → 503, không ai bị giữ chỗ bận, chat vẫn chạy", async () => {
  const a = await registerUser(server.url);
  const b = await registerUser(server.url);
  await makeMatch(a, b);
  expectError(await a.client.post("/calls", { calleeId: b.id }), 503, "CALL_NOT_CONFIGURED");
  expectError(await a.client.post("/calls", { calleeId: b.id, type: "AUDIO" }), 503, "CALL_NOT_CONFIGURED");
  assert.deepEqual((await a.client.get("/calls/current")).body, { call: null });
  assert.deepEqual((await b.client.get("/calls/current")).body, { call: null });
  assert.equal((await a.client.post("/conversations", { userId: b.id })).status, 201);
});
