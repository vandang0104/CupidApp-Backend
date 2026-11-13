// Không cấu hình FIREBASE_SERVICE_ACCOUNT: push chỉ ghi log, mọi request vẫn thành công.
// `import` tĩnh được chạy trước mọi câu lệnh khác, nên phải đặt biến rồi mới import helpers (động).
process.env.FIREBASE_SERVICE_ACCOUNT = "";

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
const { cleanup, disconnect, makeMatch, registerUser, startServer } = await import("./helpers.js");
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

it("thiếu khóa Firebase: match và gửi tin vẫn 201, token thiết bị không bị đụng", async () => {
  const { pushEnabled, sendPush } = await import("../src/lib/push.js");
  assert.equal(pushEnabled, false);
  const a = await registerUser(server.url);
  const b = await registerUser(server.url);
  assert.equal((await b.client.post("/me/devices", { token: `e2e-no-push-${b.id}` })).status, 204);

  await makeMatch(a, b);
  const conv = await a.client.post("/conversations", { userId: b.id });
  assert.equal(conv.status, 201);
  assert.equal((await a.client.post(`/conversations/${conv.body.id}/messages`, { content: "không có push" })).status, 201);

  const result = await sendPush([b.id], { title: "x", body: "y", data: { type: "TEST" } });
  assert.deepEqual(result, { sent: 0, failed: 0, removedTokens: 0 });
});
