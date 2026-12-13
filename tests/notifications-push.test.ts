// Thiết bị (FCM token), danh sách thông báo, và push FCM thật ở chế độ dryRun (có khóa Firebase).
// Cần FIREBASE_SERVICE_ACCOUNT trong .env; không có thì phần push được bỏ qua (skip) và ghi rõ.
// helpers.ts luôn đặt PUSH_DRY_RUN=true: không bao giờ gửi push thật tới điện thoại trong test.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanup, disconnect, expectError, makeMatch, prisma, registerUser, startServer, type TestServer } from "./helpers.js";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

describe("Thiết bị", () => {
  it("lưu token, token chuyển chủ khi tài khoản khác đăng nhập cùng máy, xóa token", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const token = `e2e-device-${a.id}`;
    expectError(await a.client.post("/me/devices", { token: "ngắn" }), 400, "VALIDATION_ERROR");
    assert.equal((await a.client.post("/me/devices", { token })).status, 204);
    assert.equal((await a.client.post("/me/devices", { token })).status, 204, "gửi lại cùng token không lỗi");
    assert.equal((await prisma.deviceToken.findUnique({ where: { token } }))!.userId, a.id);

    assert.equal((await b.client.post("/me/devices", { token })).status, 204);
    assert.equal((await prisma.deviceToken.findUnique({ where: { token } }))!.userId, b.id, "chuyển chủ");

    assert.equal((await a.client.delete(`/me/devices/${encodeURIComponent(token)}`)).status, 204, "A xóa token không phải của mình: 204 nhưng không xóa");
    assert.ok(await prisma.deviceToken.findUnique({ where: { token } }));
    assert.equal((await b.client.delete(`/me/devices/${encodeURIComponent(token)}`)).status, 204);
    assert.equal(await prisma.deviceToken.findUnique({ where: { token } }), null);
  });
});

describe("Thông báo trong app", () => {
  it("match tạo NEW_MATCH cho cả hai, kèm actor; đánh dấu đã đọc theo id và tất cả", async () => {
    const a = await registerUser(server.url, { name: "Người A" });
    const b = await registerUser(server.url, { name: "Người B" });
    const c = await registerUser(server.url);
    const matchId = await makeMatch(a, b);
    await makeMatch(a, c);

    const listA = await a.client.get("/notifications");
    assert.equal(listA.status, 200);
    assert.equal(listA.body.items.length, 2);
    assert.equal(listA.body.unreadCount, 2);
    const fromB = listA.body.items.find((n: any) => n.actor?.id === b.id);
    assert.equal(fromB.type, "NEW_MATCH");
    assert.equal(fromB.data.matchId, matchId);
    assert.equal(fromB.actor.displayName, "Người B");
    assert.equal(fromB.readAt, null);

    const one = await a.client.post("/notifications/read", { ids: [fromB.id] });
    assert.equal(one.body.unreadCount, 1);
    const all = await a.client.post("/notifications/read", {});
    assert.equal(all.body.unreadCount, 0);
    const after = await a.client.get("/notifications?limit=1");
    assert.equal(after.body.items.length, 1);
    assert.equal(after.body.hasMore, true);
    assert.ok(after.body.items[0].readAt);

    // B không đọc được / không đánh dấu được thông báo của A
    const listB = await b.client.get("/notifications");
    assert.equal(listB.body.items.length, 1);
    await b.client.post("/notifications/read", { ids: [fromB.id] });
    assert.equal((await a.client.get("/notifications")).body.unreadCount, 0);

    expectError(await a.client.post("/notifications/read", { ids: [] }), 400, "VALIDATION_ERROR");
    expectError(await a.client.get("/notifications?limit=0"), 400, "VALIDATION_ERROR");
  });
});

describe("Nội dung push (buildPushMessage)", () => {
  it("push thường có notification (Android tự hiện), kênh mặc định, không có ttl", async () => {
    const { buildPushMessage } = await import("../src/lib/push.js");
    const m = buildPushMessage({ title: "Match mới", body: "Bạn và Lan đã match", data: { type: "NEW_MATCH", matchId: "m1" } });
    assert.deepEqual(m.notification, { title: "Match mới", body: "Bạn và Lan đã match" });
    assert.deepEqual(m.data, { type: "NEW_MATCH", matchId: "m1" });
    assert.equal(m.android?.priority, "high");
    assert.equal(m.android?.notification?.channelId, "cupid_default");
    assert.equal(m.android?.ttl, undefined);
    assert.equal(buildPushMessage({ title: "t", body: "b", data: { type: "X" }, channelId: "cupid_call" }).android?.notification?.channelId, "cupid_call");
  });

  it("push data-only (cuộc gọi): không có notification, title/body chép vào data, giữ priority high và ttl", async () => {
    const { buildPushMessage } = await import("../src/lib/push.js");
    const m = buildPushMessage({
      title: "Lan",
      body: "Đang gọi video cho bạn",
      data: { type: "INCOMING_CALL", callId: "c1" },
      ttlMs: 30_000,
      dataOnly: true,
    });
    assert.equal(m.notification, undefined, "Android không tự hiện, luôn gọi onMessageReceived của app");
    assert.equal(m.android?.notification, undefined);
    assert.deepEqual(m.data, { type: "INCOMING_CALL", callId: "c1", title: "Lan", body: "Đang gọi video cho bạn" });
    assert.equal(m.android?.priority, "high");
    assert.equal(m.android?.ttl, 30_000);
  });
});

describe("Push FCM (dryRun)", { skip: !process.env.FIREBASE_SERVICE_ACCOUNT && "không có FIREBASE_SERVICE_ACCOUNT trong .env" }, () => {
  it("token FCM hỏng bị FCM báo lỗi và bị xóa khỏi device_tokens; request chính vẫn 201", async () => {
    const { sendPush } = await import("../src/lib/push.js");
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await a.client.post("/conversations", { userId: b.id });
    const badToken = `e2e-bad-token-${b.id}`;
    assert.equal((await b.client.post("/me/devices", { token: badToken })).status, 204);

    // Gọi thẳng để biết kết quả (trong request thật thì chạy nền, không chờ)
    const result = await sendPush([b.id], { title: "test", body: "test", data: { type: "TEST" } });
    assert.equal(result.sent, 0);
    assert.equal(result.removedTokens, 1, "token rác bị xóa");
    assert.equal(await prisma.deviceToken.findUnique({ where: { token: badToken } }), null);

    // Đường thật: B offline, có token rác khác → gửi tin vẫn 201, token lại bị dọn
    assert.equal((await b.client.post("/me/devices", { token: badToken + "-2" })).status, 204);
    const sent = await a.client.post(`/conversations/${conv.body.id}/messages`, { content: "push dry run" });
    assert.equal(sent.status, 201);
    for (let i = 0; i < 40 && (await prisma.deviceToken.findUnique({ where: { token: badToken + "-2" } })); i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.equal(await prisma.deviceToken.findUnique({ where: { token: badToken + "-2" } }), null, "token rác bị dọn sau push nền");
  });
});
