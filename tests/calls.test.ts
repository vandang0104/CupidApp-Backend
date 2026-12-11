// Cuộc gọi: quyền gọi, bận, đủ các luồng nghe / từ chối / hủy / cúp / nhỡ / mất kết nối / chặn / khóa,
// mỗi luồng kiểm tra đúng người nhận sự kiện socket. Dùng Socket.IO thật như app Android.
//
// ZEGO_* ở đây là giá trị GIẢ (không bao giờ dùng khóa thật trong test). Rút ngắn thời gian đổ chuông và chờ kết nối lại.
// `import` tĩnh được chạy trước mọi câu lệnh khác, nên phải đặt biến rồi mới import helpers (động).
process.env.ZEGO_APP_ID = "123456789";
process.env.ZEGO_SERVER_SECRET = "0123456789abcdef0123456789abcdef";
process.env.ZEGO_APP_SIGN = "";
process.env.CALL_RING_TIMEOUT_MS = "1500";
process.env.CALL_RECONNECT_GRACE_MS = "700";

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { io as ioc, type Socket } from "socket.io-client";
import { decodeToken04 } from "../src/lib/zego-token.js";
const { cleanup, disconnect, expectError, makeMatch, prisma, registerUser, sleep, startServer, waitFor } = await import(
  "./helpers.js"
);
type TestServer = Awaited<ReturnType<typeof startServer>>;
type TestUser = Awaited<ReturnType<typeof registerUser>>;

const SECRET = process.env.ZEGO_SERVER_SECRET!;
const NIL = "00000000-0000-0000-0000-000000000000";
const CALL_EVENTS = ["call:incoming", "call:accepted", "call:rejected", "call:cancelled", "call:ended", "call:missed"];

let server: TestServer;
const sockets: Socket[] = [];
before(async () => {
  server = await startServer();
});
after(async () => {
  for (const s of sockets) s.disconnect();
  await sleep(300); // để server xử lý xong ngắt kết nối (ghi lastActiveAt) trước khi xóa tài khoản
  await cleanup();
  await server.close();
  await disconnect();
});

type Listener = { socket: Socket; events: { event: string; payload: any }[] };

/** Mở socket như app Android và gom mọi sự kiện call:* nhận được. */
async function listen(user: TestUser): Promise<Listener> {
  const socket: Socket = ioc(server.url, { auth: { token: user.accessToken }, transports: ["websocket"], reconnection: false });
  sockets.push(socket);
  const events: Listener["events"] = [];
  for (const ev of CALL_EVENTS) socket.on(ev, (payload) => events.push({ event: ev, payload }));
  await new Promise<void>((resolve, reject) => {
    socket.on("connect", () => resolve());
    socket.on("connect_error", reject);
  });
  return { socket, events };
}

const got = (l: Listener, event: string) => l.events.filter((e) => e.event === event);
const waitEvent = (l: Listener, event: string, timeout = 3000) =>
  waitFor(() => got(l, event)[0]?.payload, timeout, event);

async function makeFriends(a: TestUser, b: TestUser) {
  const req = await a.client.post("/friends/requests", { userId: b.id });
  assert.equal(req.status, 201, JSON.stringify(req.body));
  const acc = await b.client.post(`/friends/requests/${req.body.id}/accept`);
  assert.ok(acc.status === 200 || acc.status === 201, JSON.stringify(acc.body));
}

/** Hai người đã match, mỗi người có socket. */
async function matchedPair(names: [string, string] = ["Người Gọi", "Người Nghe"]) {
  const a = await registerUser(server.url, { name: names[0], gender: "MALE" });
  const b = await registerUser(server.url, { name: names[1], gender: "FEMALE" });
  await makeMatch(a, b);
  return { a, b, la: await listen(a), lb: await listen(b) };
}

async function startCall(a: TestUser, b: TestUser, type?: "VIDEO" | "AUDIO") {
  const res = await a.client.post("/calls", { calleeId: b.id, ...(type && { type }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body as { call: any; zego: any };
}

describe("Quyền gọi", () => {
  it("người lạ 403; tự gọi 400; người không tồn tại 404; body sai 400", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    expectError(await a.client.post("/calls", { calleeId: b.id }), 403, "CHAT_NOT_ALLOWED");
    expectError(await a.client.post("/calls", { calleeId: a.id }), 400, "CANNOT_CALL_SELF");
    expectError(await a.client.post("/calls", { calleeId: NIL }), 404, "USER_NOT_FOUND");
    expectError(await a.client.post("/calls", { calleeId: "abc" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post("/calls", { calleeId: b.id, type: "SCREEN" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(`/calls/${NIL}/accept`), 404, "CALL_NOT_FOUND");
    expectError(await a.client.post("/calls/abc/accept"), 400, "VALIDATION_ERROR");
    assert.deepEqual((await a.client.get("/calls/current")).body, { call: null });
    const anon = await fetch(`${server.url}/api/v1/calls/current`);
    assert.equal(anon.status, 401);
  });

  it("bạn bè (không match) gọi được, kiểu AUDIO", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeFriends(a, b);
    const { call } = await startCall(a, b, "AUDIO");
    assert.equal(call.type, "AUDIO");
    assert.equal((await a.client.post(`/calls/${call.id}/cancel`)).status, 200);
  });

  it("có chặn (bất kỳ chiều) → 403", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    assert.equal((await b.client.post("/blocks", { userId: a.id })).status, 204);
    expectError(await a.client.post("/calls", { calleeId: b.id }), 403, "CHAT_NOT_ALLOWED");
    expectError(await b.client.post("/calls", { calleeId: a.id }), 403, "CHAT_NOT_ALLOWED");
  });

  it("người kia bị khóa tài khoản → 403 CHAT_NOT_ALLOWED", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    await prisma.user.update({ where: { id: b.id }, data: { lockedAt: new Date() } });
    expectError(await a.client.post("/calls", { calleeId: b.id }), 403, "CHAT_NOT_ALLOWED");
  });
});

describe("Luồng cuộc gọi", () => {
  it("gọi → nghe → cúp: đúng người nhận từng sự kiện, token ZEGO đúng người, bận thì 409", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call, zego } = await startCall(a, b);
    assert.equal(call.status, "RINGING");
    assert.equal(call.type, "VIDEO", "mặc định VIDEO");
    assert.equal(call.callerId, a.id);
    assert.equal(call.calleeId, b.id);
    assert.equal(call.peer.id, b.id, "peer của người gọi là người nhận");
    assert.equal(call.acceptedAt, null);
    assert.equal(zego.appId, 123456789);
    assert.equal(zego.roomId, `call_${call.id}`);
    assert.equal(zego.userId, a.id);
    assert.equal(zego.userName, "Người Gọi");
    assert.equal(zego.expiresIn, 3600);
    assert.equal(zego.appSign, undefined, "không bật dự phòng thì không có appSign");
    const tokenA = decodeToken04(zego.token, SECRET);
    assert.equal(tokenA.user_id, a.id);
    assert.equal(tokenA.app_id, 123456789);

    const incoming = await waitEvent(lb, "call:incoming");
    assert.equal(incoming.call.id, call.id);
    assert.equal(incoming.call.peer.id, a.id, "peer của người nhận là người gọi");
    assert.equal(got(la, "call:incoming").length, 0, "người gọi không nhận call:incoming");

    // Đang có cuộc gọi: cả hai đều bận, kể cả với người thứ ba
    const c = await registerUser(server.url);
    await makeMatch(c, a);
    await makeMatch(c, b);
    expectError(await c.client.post("/calls", { calleeId: a.id }), 409, "USER_BUSY");
    expectError(await a.client.post("/calls", { calleeId: c.id }), 409, "USER_BUSY");
    expectError(await b.client.post("/calls", { calleeId: c.id }), 409, "USER_BUSY");

    // Người ngoài không thấy cuộc gọi; người gọi không tự nghe; chưa nghe thì chưa cúp được
    expectError(await c.client.post(`/calls/${call.id}/accept`), 404, "CALL_NOT_FOUND");
    expectError(await a.client.post(`/calls/${call.id}/accept`), 403, "FORBIDDEN");
    expectError(await a.client.post(`/calls/${call.id}/end`), 409, "CALL_STATE_INVALID");

    // Người nhận mở lại app: thấy cuộc gọi đang đổ chuông, chưa có zego
    const ringing = await b.client.get("/calls/current");
    assert.equal(ringing.body.call.status, "RINGING");
    assert.equal(ringing.body.zego, undefined);

    const accepted = await b.client.post(`/calls/${call.id}/accept`);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.call.status, "ACCEPTED");
    assert.ok(accepted.body.call.acceptedAt);
    assert.equal(accepted.body.zego.userId, b.id);
    assert.equal(accepted.body.zego.userName, "Người Nghe");
    assert.equal(accepted.body.zego.roomId, zego.roomId, "cùng phòng");
    assert.equal(decodeToken04(accepted.body.zego.token, SECRET).user_id, b.id);

    const acceptedEvt = await waitEvent(la, "call:accepted");
    assert.equal(acceptedEvt.call.status, "ACCEPTED");
    assert.equal(acceptedEvt.call.peer.id, b.id);
    assert.equal(got(lb, "call:accepted").length, 0);

    expectError(await b.client.post(`/calls/${call.id}/accept`), 409, "CALL_STATE_INVALID");
    expectError(await a.client.post(`/calls/${call.id}/cancel`), 409, "CALL_STATE_INVALID");

    // Mở lại app khi đang nói chuyện: có zego để vào lại phòng
    for (const u of [a, b]) {
      const cur = await u.client.get("/calls/current");
      assert.equal(cur.body.call.id, call.id);
      assert.equal(cur.body.zego.userId, u.id);
    }

    // Đã quá thời gian đổ chuông nhưng đã nghe rồi: không thành nhỡ
    await sleep(1700);
    assert.equal(got(la, "call:missed").length + got(lb, "call:missed").length, 0);

    const ended = await b.client.post(`/calls/${call.id}/end`);
    assert.equal(ended.status, 200);
    assert.equal(ended.body.call.status, "ENDED");
    assert.equal(ended.body.call.endedReason, "HANGUP");
    assert.ok(ended.body.call.endedAt);
    const endedEvt = await waitEvent(la, "call:ended");
    assert.equal(endedEvt.call.endedReason, "HANGUP");
    await sleep(100);
    assert.equal(got(lb, "call:ended").length, 0, "người bấm cúp không nhận lại call:ended");

    expectError(await a.client.post(`/calls/${call.id}/end`), 409, "CALL_STATE_INVALID");
    assert.deepEqual((await a.client.get("/calls/current")).body, { call: null });
    assert.deepEqual((await b.client.get("/calls/current")).body, { call: null });

    // Hết bận: gọi lại được
    const again = await startCall(b, a);
    assert.equal((await b.client.post(`/calls/${again.call.id}/cancel`)).status, 200);
  });

  it("từ chối: người gọi nhận call:rejected; người gọi không tự từ chối được; nghe sau đó 409", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");
    expectError(await a.client.post(`/calls/${call.id}/reject`), 403, "FORBIDDEN");

    const rejected = await b.client.post(`/calls/${call.id}/reject`);
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.call.status, "REJECTED");
    assert.equal(rejected.body.call.endedReason, null);
    assert.equal(rejected.body.zego, undefined);
    const evt = await waitEvent(la, "call:rejected");
    assert.equal(evt.call.status, "REJECTED");
    assert.equal(got(lb, "call:rejected").length, 0);

    const late = await b.client.post(`/calls/${call.id}/accept`);
    expectError(late, 409, "CALL_STATE_INVALID");
    assert.equal(late.body.error.details.status, "REJECTED");
    assert.deepEqual((await a.client.get("/calls/current")).body, { call: null });
  });

  it("hủy: người nhận nhận call:cancelled; người nhận không hủy được; nghe sau khi hủy 409", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");
    expectError(await b.client.post(`/calls/${call.id}/cancel`), 403, "FORBIDDEN");

    const cancelled = await a.client.post(`/calls/${call.id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.call.status, "CANCELLED");
    const evt = await waitEvent(lb, "call:cancelled");
    assert.equal(evt.call.id, call.id);
    assert.equal(got(la, "call:cancelled").length, 0);

    const late = await b.client.post(`/calls/${call.id}/accept`);
    expectError(late, 409, "CALL_STATE_INVALID");
    assert.equal(late.body.error.details.status, "CANCELLED");
    expectError(await b.client.post(`/calls/${call.id}/reject`), 409, "CALL_STATE_INVALID");
  });

  it("đổ chuông quá thời gian: cả hai nhận call:missed, hết bận", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    const [ma, mb] = await Promise.all([waitEvent(la, "call:missed", 4000), waitEvent(lb, "call:missed", 4000)]);
    assert.equal(ma.call.status, "MISSED");
    assert.equal(ma.call.peer.id, b.id);
    assert.equal(mb.call.peer.id, a.id);
    assert.ok(ma.call.endedAt);
    expectError(await b.client.post(`/calls/${call.id}/accept`), 409, "CALL_STATE_INVALID");
    assert.deepEqual((await b.client.get("/calls/current")).body, { call: null });
  });

  it("người nhận đang offline (không socket) vẫn được gọi, mở app thấy cuộc gọi qua /calls/current", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    assert.equal((await b.client.post("/me/devices", { token: `e2e-call-${b.id}` })).status, 204);
    const { call } = await startCall(a, b);
    const cur = await b.client.get("/calls/current");
    assert.equal(cur.body.call.id, call.id);
    assert.equal(cur.body.call.status, "RINGING");
    assert.equal((await b.client.post(`/calls/${call.id}/accept`)).status, 200);
    assert.equal((await a.client.post(`/calls/${call.id}/end`)).status, 200);
  });
});

describe("Push cuộc gọi (data-only)", () => {
  // Gom mọi push sắp gửi (onPush chạy cả khi không có khóa Firebase). Nội dung là message FCM thật sẽ gửi đi.
  const sent: { userIds: string[]; message: any }[] = [];
  let stop: () => void = () => {};
  before(async () => {
    const { onPush } = await import("../src/lib/push.js");
    stop = onPush((userIds, message) => sent.push({ userIds, message }));
  });
  after(() => stop());

  const pushesTo = (userId: string, type: string) =>
    sent.filter((s) => s.userIds.includes(userId) && s.message.data?.type === type).map((s) => s.message);
  const waitPush = (userId: string, type: string, timeout = 3000) =>
    waitFor(() => pushesTo(userId, type)[0], timeout, `push ${type}`);

  /** Không có notification (Android không tự hiện, luôn gọi onMessageReceived), giữ priority high, data toàn chuỗi. */
  function assertDataOnly(m: any) {
    assert.equal(m.notification, undefined, "data-only: không có notification");
    assert.equal(m.android.notification, undefined, "data-only: không có android.notification");
    assert.equal(m.android.priority, "high");
    for (const [k, v] of Object.entries(m.data)) assert.equal(typeof v, "string", `data.${k} phải là chuỗi`);
  }

  it("người nhận offline: INCOMING_CALL rồi MISSED_CALL đều data-only, đủ trường; push match vẫn có notification", async () => {
    const a = await registerUser(server.url, { name: "Người Gọi", gender: "MALE" });
    const b = await registerUser(server.url, { name: "Người Nghe", gender: "FEMALE" });
    await makeMatch(a, b);

    // Push cũ (NEW_MATCH) giữ nguyên dạng notification
    const match = await waitPush(b.id, "NEW_MATCH");
    assert.ok(match.notification.title, "push match có notification.title");
    assert.equal(match.android.notification.channelId, "cupid_default");
    assert.equal(match.data.title, undefined, "push thường không chép title vào data");

    const { call } = await startCall(a, b);
    const incoming = await waitPush(b.id, "INCOMING_CALL");
    assertDataOnly(incoming);
    assert.deepEqual(incoming.data, {
      type: "INCOMING_CALL",
      callId: call.id,
      callerId: a.id,
      callerName: "Người Gọi",
      callType: "VIDEO",
      title: "Người Gọi",
      body: "Đang gọi video cho bạn",
      expiresAt: new Date(new Date(call.createdAt).getTime() + 1500).toISOString(),
    });
    assert.equal(incoming.android.ttl, 1500, "hết đổ chuông thì FCM bỏ push");
    assert.equal(pushesTo(a.id, "INCOMING_CALL").length, 0, "người gọi không nhận push INCOMING_CALL");

    const missed = await waitPush(b.id, "MISSED_CALL", 4000);
    assertDataOnly(missed);
    assert.deepEqual(missed.data, {
      type: "MISSED_CALL",
      callId: call.id,
      callerId: a.id,
      callerName: "Người Gọi",
      title: "Cuộc gọi nhỡ",
      body: "Cuộc gọi nhỡ từ Người Gọi",
    });
  });

  it("người nhận đang online: không push INCOMING_CALL; người gọi hủy thì vẫn push CALL_CANCELLED data-only", async () => {
    const { a, b, lb } = await matchedPair(["Người Gọi", "Người Nghe"]);
    const { call } = await startCall(a, b, "AUDIO");
    await waitEvent(lb, "call:incoming");
    assert.equal(pushesTo(b.id, "INCOMING_CALL").length, 0, "đang có socket thì chỉ có socket");

    assert.equal((await a.client.post(`/calls/${call.id}/cancel`)).status, 200);
    await waitEvent(lb, "call:cancelled");
    const cancelled = await waitPush(b.id, "CALL_CANCELLED");
    assertDataOnly(cancelled);
    assert.deepEqual(cancelled.data, {
      type: "CALL_CANCELLED",
      callId: call.id,
      callerId: a.id,
      callerName: "Người Gọi",
      title: "Cuộc gọi nhỡ",
      body: "Cuộc gọi nhỡ từ Người Gọi",
    });
    assert.equal(cancelled.android.ttl, 60_000);
    assert.equal(pushesTo(a.id, "CALL_CANCELLED").length, 0, "người gọi không nhận push CALL_CANCELLED");
  });
});

describe("Kết thúc từ bên ngoài", () => {
  it("mất kết nối quá thời gian chờ: người còn lại nhận call:ended DISCONNECTED", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");
    assert.equal((await b.client.post(`/calls/${call.id}/accept`)).status, 200);

    lb.socket.disconnect();
    const evt = await waitEvent(la, "call:ended", 3000);
    assert.equal(evt.call.endedReason, "DISCONNECTED");
    assert.equal(evt.call.status, "ENDED");
    assert.deepEqual((await b.client.get("/calls/current")).body, { call: null });
  });

  it("mất kết nối nhưng nối lại kịp: cuộc gọi vẫn tiếp tục", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");
    assert.equal((await b.client.post(`/calls/${call.id}/accept`)).status, 200);

    lb.socket.disconnect();
    await sleep(200);
    await listen(b);
    await sleep(900); // quá thời gian chờ 700ms tính từ lúc mất kết nối
    assert.equal(got(la, "call:ended").length, 0);
    assert.equal((await a.client.get("/calls/current")).body.call.status, "ACCEPTED");
    assert.equal((await a.client.post(`/calls/${call.id}/end`)).status, 200);
  });

  it("đang gọi thì một bên chặn: cả hai nhận call:ended BLOCKED", async () => {
    const { a, b, la, lb } = await matchedPair();
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");
    assert.equal((await b.client.post(`/calls/${call.id}/accept`)).status, 200);

    assert.equal((await b.client.post("/blocks", { userId: a.id })).status, 204);
    const [ea, eb] = await Promise.all([waitEvent(la, "call:ended"), waitEvent(lb, "call:ended")]);
    assert.equal(ea.call.endedReason, "BLOCKED");
    assert.equal(eb.call.endedReason, "BLOCKED");
    expectError(await a.client.post(`/calls/${call.id}/end`), 409, "CALL_STATE_INVALID");
  });

  it("đang đổ chuông thì admin khóa người nhận: người gọi nhận call:ended LOCKED", async () => {
    const { a, b, la, lb } = await matchedPair();
    const admin = await registerUser(server.url);
    await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    const { call } = await startCall(a, b);
    await waitEvent(lb, "call:incoming");

    const lock = await admin.client.post(`/admin/users/${b.id}/lock`, { reason: "test cuộc gọi" });
    assert.equal(lock.status, 200, JSON.stringify(lock.body));
    const evt = await waitEvent(la, "call:ended");
    assert.equal(evt.call.id, call.id);
    assert.equal(evt.call.endedReason, "LOCKED");
    assert.deepEqual((await a.client.get("/calls/current")).body, { call: null });
    // Hợp đồng ACCOUNT_LOCKED giữ nguyên
    expectError(await b.client.get("/calls/current"), 403, "ACCOUNT_LOCKED");
  });
});
