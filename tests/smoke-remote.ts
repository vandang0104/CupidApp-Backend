// Kiểm tra nhanh một server ĐANG CHẠY (VPS sau khi deploy, hoặc máy dev) qua HTTPS + Socket.IO thật.
//
//   BASE_URL=https://cupid-nhom5.eastasia.cloudapp.azure.com npx tsx tests/smoke-remote.ts
//
// Tạo 3 tài khoản tạm `smoke-<mã>-N@test.cupid.dev` (server phải bật OTP_DEBUG=true để lấy mã OTP từ response),
// chạy xuyên các luồng chính, in PASS / FAIL từng bước. Script này KHÔNG xóa được tài khoản (API không có
// xóa tài khoản): xóa bằng lệnh in ra ở cuối (chạy trong container api trên VPS).
//
// Thêm ADMIN_EMAIL + ADMIN_PASSWORD (biến môi trường, không in ra) để chạy các bước của web admin:
// phân quyền, khóa / mở khóa một tài khoản tạm (403 ACCOUNT_LOCKED ở REST, login, socket).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { io as ioc, type Socket } from "socket.io-client";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const RUN = randomBytes(3).toString("hex");
const DOMAIN = "@test.cupid.dev";
const PASSWORD = "Cupid123";

let passed = 0;
let failed = 0;
let skipped = 0;
/** Ném lỗi này trong một bước để ghi SKIP thay vì FAIL (vd server chưa cấu hình tính năng). */
class Skip extends Error {}
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    if (err instanceof Skip) {
      skipped++;
      console.log(`SKIP  ${name}: ${err.message}`);
      return;
    }
    failed++;
    console.log(`FAIL  ${name}\n      ${err instanceof Error ? err.message.split("\n")[0] : err}`);
  }
}

type Res = { status: number; body: any };
class Api {
  constructor(public token: string | null = null) {}
  async call(method: string, path: string, body?: unknown): Promise<Res> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE_URL}/api/v1${path}`, { method, headers, body: payload });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
}
const ok = (r: Res, status: number) => assert.equal(r.status, status, `HTTP ${r.status}: ${JSON.stringify(r.body)}`);

type User = { id: string; email: string; api: Api; token: string };
let n = 0;
async function register(name: string, gender: "MALE" | "FEMALE", spot: { latitude: number; longitude: number }): Promise<User> {
  const anon = new Api();
  const email = `smoke-${RUN}-${++n}${DOMAIN}`;
  const otp = await anon.call("POST", "/auth/register/otp", { email });
  ok(otp, 200);
  assert.ok(otp.body.devCode, "server không trả devCode: OTP_DEBUG đang tắt, không tạo được tài khoản tạm");
  const v = await anon.call("POST", "/auth/register/verify", { email, code: otp.body.devCode });
  ok(v, 200);
  const r = await anon.call("POST", "/auth/register", { registrationToken: v.body.token, fullName: name, password: PASSWORD });
  ok(r, 201);
  const api = new Api(r.body.accessToken);
  ok(await api.call("PATCH", "/me", { birthDate: "2002-05-10", gender }), 200);
  ok(await api.call("PUT", "/me/location", spot), 204);
  return { id: r.body.user.id, email, api, token: r.body.accessToken };
}

function socket(token: string) {
  const s: Socket = ioc(BASE_URL, { auth: { token }, transports: ["websocket"], reconnection: false });
  const events: { event: string; payload: any }[] = [];
  for (const ev of ["message:new", "message:read", "typing", "presence", "call:incoming", "call:accepted", "call:ended"]) s.on(ev, (p) => events.push({ event: ev, payload: p }));
  const connected = new Promise<void>((res, rej) => {
    s.on("connect", () => res());
    s.on("connect_error", (e) => rej(e));
  });
  return { s, events, connected };
}
const wait = async <T>(fn: () => T | undefined | false | null, label: string, ms = 5000): Promise<T> => {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error(`hết ${ms}ms chờ ${label}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

async function main() {
  console.log(`Smoke test ${BASE_URL} (mã ${RUN})`);
  const health = await fetch(`${BASE_URL}/health`).then((r) => r.json());
  assert.equal(health.status, "ok", JSON.stringify(health));
  console.log(`PASS  /health ${JSON.stringify(health)}`);
  passed++;

  const spot = { latitude: 10.87 + Math.random() * 0.01, longitude: 106.8031 + Math.random() * 0.01 };
  const a = await register("Smoke A", "FEMALE", spot);
  const b = await register("Smoke B", "MALE", spot);
  const c = await register("Smoke C", "MALE", spot);
  console.log(`PASS  đăng ký 3 tài khoản tạm (${a.email}, ...)`);
  passed++;

  await step("Swagger có đủ đường dẫn mới", async () => {
    const doc = await fetch(`${BASE_URL}/docs/openapi.json`).then((r) => r.json());
    for (const p of ["/calls", "/calls/{id}/accept", "/calls/current", "/conversations", "/conversations/{conversationId}/messages", "/chat/images", "/me/devices", "/notifications",
      "/users/search", "/friends/requests", "/friends", "/posts", "/feed", "/posts/{postId}/reaction", "/comments/{commentId}"]) {
      assert.ok(doc.paths[p], `thiếu ${p}`);
    }
  });

  let matchId = "";
  await step("Khám phá thấy nhau, vuốt → match, thông báo NEW_MATCH", async () => {
    const d = await a.api.call("GET", "/discover?limit=30");
    ok(d, 200);
    assert.ok(d.body.items.some((i: any) => i.id === b.id), "A không thấy B ở Khám phá");
    ok(await a.api.call("POST", "/swipes", { targetId: b.id, action: "LIKE" }), 201);
    const m = await b.api.call("POST", "/swipes", { targetId: a.id, action: "LIKE" });
    ok(m, 201);
    assert.equal(m.body.matched, true);
    matchId = m.body.match.id;
    const noti = await a.api.call("GET", "/notifications");
    assert.equal(noti.body.items[0]?.type, "NEW_MATCH");
  });

  let convId = "";
  await step("Hội thoại: người lạ 403, match 201, danh sách", async () => {
    const forbidden = await a.api.call("POST", "/conversations", { userId: c.id });
    ok(forbidden, 403);
    assert.equal(forbidden.body.error.code, "CHAT_NOT_ALLOWED");
    const conv = await a.api.call("POST", "/conversations", { userId: b.id });
    ok(conv, 201);
    convId = conv.body.id;
    const list = await a.api.call("GET", "/conversations");
    assert.equal(list.body.items[0].id, convId);
  });

  const sa = socket(a.token);
  const sb = socket(b.token);
  await step("Socket.IO qua wss: kết nối bằng token; token sai bị từ chối", async () => {
    await Promise.all([sa.connected, sb.connected]);
    const bad = socket("abc.def.ghi");
    await assert.rejects(bad.connected, (e: any) => e.message === "INVALID_TOKEN");
    bad.s.close();
  });

  await step("Gửi tin → B nhận message:new; typing; seen → message:read", async () => {
    const sent = await a.api.call("POST", `/conversations/${convId}/messages`, { content: `smoke ${RUN} 👋` });
    ok(sent, 201);
    const got = await wait(() => sb.events.find((e) => e.event === "message:new"), "B nhận message:new");
    assert.equal(got.payload.id, sent.body.id);
    sb.s.emit("typing:start", { conversationId: convId });
    await wait(() => sa.events.find((e) => e.event === "typing"), "A nhận typing");
    const read = await b.api.call("POST", `/conversations/${convId}/read`);
    assert.equal(read.body.markedCount, 1);
    await wait(() => sa.events.find((e) => e.event === "message:read"), "A nhận message:read");
    const page = await a.api.call("GET", `/conversations/${convId}/messages?limit=30`);
    assert.ok(page.body.items[0].readAt, "tin của A phải có readAt");
  });

  await step("Cuộc gọi A → B: gọi → B nhận call:incoming → nghe → A nhận call:accepted → cúp → B nhận call:ended; gọi khi đang bận 409", async () => {
    const created = await a.api.call("POST", "/calls", { calleeId: b.id, type: "VIDEO" });
    if (created.status === 503 && created.body?.error?.code === "CALL_NOT_CONFIGURED") {
      throw new Skip("server chưa cấu hình ZEGO_APP_ID / ZEGO_SERVER_SECRET (503 CALL_NOT_CONFIGURED)");
    }
    ok(created, 201);
    const callId = created.body.call.id;
    assert.equal(created.body.zego.roomId, `call_${callId}`);
    assert.equal(created.body.zego.userId, a.id);
    assert.ok(created.body.zego.token.startsWith("04"), "token không phải Token04");
    const incoming = await wait(() => sb.events.find((e) => e.event === "call:incoming"), "B nhận call:incoming");
    assert.equal(incoming.payload.call.id, callId);
    const busy = await b.api.call("POST", "/calls", { calleeId: a.id });
    ok(busy, 409);
    assert.equal(busy.body.error.code, "USER_BUSY");
    const accepted = await b.api.call("POST", `/calls/${callId}/accept`);
    ok(accepted, 200);
    assert.equal(accepted.body.zego.userId, b.id);
    await wait(() => sa.events.find((e) => e.event === "call:accepted"), "A nhận call:accepted");
    const ended = await a.api.call("POST", `/calls/${callId}/end`);
    ok(ended, 200);
    assert.equal(ended.body.call.endedReason, "HANGUP");
    await wait(() => sb.events.find((e) => e.event === "call:ended"), "B nhận call:ended");
    assert.deepEqual((await b.api.call("GET", "/calls/current")).body, { call: null });
  });

  await step("Presence: B ngắt kết nối → A nhận offline, lastActiveAt", async () => {
    sb.s.close();
    const off = await wait(() => sa.events.find((e) => e.event === "presence" && e.payload.userId === b.id && !e.payload.online), "presence offline");
    assert.ok(off.payload.lastActiveAt);
  });

  await step("Thiết bị: lưu token (push nền với token rác không làm hỏng request), xóa token", async () => {
    ok(await b.api.call("POST", "/me/devices", { token: `smoke-fake-token-${RUN}` }), 204);
    ok(await a.api.call("POST", `/conversations/${convId}/messages`, { content: "B offline, push được gọi" }), 201);
    ok(await b.api.call("DELETE", `/me/devices/smoke-fake-token-${RUN}`), 204);
  });

  await step("Kết bạn A–C: mời → chấp nhận → chat được dù không match; tìm kiếm", async () => {
    const req = await a.api.call("POST", "/friends/requests", { userId: c.id });
    ok(req, 201);
    const search = await c.api.call("GET", `/users/search?q=${encodeURIComponent("smoke a")}`);
    ok(search, 200);
    const found = search.body.items.find((i: any) => i.id === a.id);
    assert.ok(found, "C không tìm thấy 'Smoke A'");
    assert.equal(found.friendStatus, "INCOMING");
    ok(await c.api.call("POST", `/friends/requests/${req.body.id}/accept`), 200);
    ok(await c.api.call("POST", "/conversations", { userId: a.id }), 201);
    assert.equal((await c.api.call("GET", "/friends")).body.items[0].user.id, a.id);
  });

  let postId = "";
  await step("Bài viết: đăng, feed của bạn bè thấy, bình luận, cảm xúc, thông báo", async () => {
    const fd = new FormData();
    fd.append("content", `Bài smoke ${RUN}`);
    const p = await a.api.call("POST", "/posts", fd);
    ok(p, 201);
    postId = p.body.id;
    const feedC = await c.api.call("GET", "/feed");
    assert.ok(feedC.body.items.some((x: any) => x.id === postId), "C (bạn) không thấy bài của A");
    const feedB = await b.api.call("GET", "/feed");
    assert.ok(feedB.body.items.some((x: any) => x.id === postId), "B (match) không thấy bài của A");
    ok(await c.api.call("POST", `/posts/${postId}/comments`, { content: "Hay" }), 201);
    const r = await b.api.call("PUT", `/posts/${postId}/reaction`, { type: "LOVE" });
    ok(r, 200);
    assert.equal(r.body.reactions.LOVE, 1);
    const notis = (await a.api.call("GET", "/notifications")).body.items.map((x: any) => x.type);
    assert.ok(notis.includes("POST_COMMENT") && notis.includes("POST_REACTION") && notis.includes("FRIEND_ACCEPTED"), notis.join(","));
    const forbidden = await c.api.call("DELETE", `/posts/${postId}`);
    ok(forbidden, 403);
    ok(await a.api.call("DELETE", `/posts/${postId}`), 204);
  });

  await step("Hủy match giữa chừng → gửi tin 403; chặn → hồ sơ 404", async () => {
    ok(await a.api.call("DELETE", `/matches/${matchId}`), 204);
    const r = await a.api.call("POST", `/conversations/${convId}/messages`, { content: "còn không" });
    ok(r, 403);
    ok(await b.api.call("POST", "/blocks", { userId: a.id }), 204);
    ok(await a.api.call("GET", `/users/${b.id}`), 404);
  });

  await step("Lỗi chuẩn: 401 không token, 400 validation, 404 endpoint lạ", async () => {
    const anon = new Api();
    const r401 = await anon.call("GET", "/me");
    ok(r401, 401);
    assert.equal(r401.body.error.code, "UNAUTHORIZED");
    const r400 = await a.api.call("POST", "/swipes", { targetId: "x" });
    ok(r400, 400);
    assert.equal(r400.body.error.code, "VALIDATION_ERROR");
    ok(await a.api.call("GET", "/khong-co"), 404);
  });

  await step("Web admin: /admin và /admin/users trả HTML, file JS / CSS 200", async () => {
    for (const path of ["/admin", "/admin/users"]) {
      const res = await fetch(`${BASE_URL}${path}`);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
    const html = await (await fetch(`${BASE_URL}/admin/`)).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/admin\/assets\/[^"]+)"/g)].map((m) => m[1]!);
    assert.ok(assets.length >= 2, "thiếu file JS / CSS");
    for (const a of assets) assert.equal((await fetch(`${BASE_URL}${a}`)).status, 200, a);
  });

  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    const adminApi = new Api();
    await step("Admin: đăng nhập, /admin/me 200, người thường 403 FORBIDDEN, stats", async () => {
      const login = await adminApi.call("POST", "/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      ok(login, 200);
      adminApi.token = login.body.accessToken;
      ok(await adminApi.call("GET", "/admin/me"), 200);
      const forbidden = await a.api.call("GET", "/admin/me");
      ok(forbidden, 403);
      assert.equal(forbidden.body.error.code, "FORBIDDEN");
      const stats = await adminApi.call("GET", "/admin/stats?days=30");
      ok(stats, 200);
      assert.equal(stats.body.signups.length, 30);
      const found = await adminApi.call("GET", `/admin/users?q=${encodeURIComponent(c.email)}`);
      assert.equal(found.body.items[0]?.id, c.id);
    });

    await step("Admin khóa tài khoản tạm → 403 ACCOUNT_LOCKED (REST, login, socket) → mở khóa → đăng nhập lại", async () => {
      ok(await adminApi.call("POST", `/admin/users/${c.id}/lock`, { reason: "smoke test" }), 200);
      const me = await c.api.call("GET", "/me");
      ok(me, 403);
      assert.equal(me.body.error.code, "ACCOUNT_LOCKED");
      assert.equal(me.body.error.details.reason, "smoke test");
      const login = await new Api().call("POST", "/auth/login", { email: c.email, password: PASSWORD });
      ok(login, 403);
      assert.equal(login.body.error.code, "ACCOUNT_LOCKED");
      const sc = socket(c.token);
      await assert.rejects(sc.connected, (e: any) => e.message === "ACCOUNT_LOCKED");
      sc.s.close();
      ok(await adminApi.call("POST", `/admin/users/${c.id}/unlock`), 200);
      ok(await new Api().call("POST", "/auth/login", { email: c.email, password: PASSWORD }), 200);
    });
  } else {
    console.log("BỎ QUA  các bước admin (chưa đặt ADMIN_EMAIL / ADMIN_PASSWORD)");
  }

  sa.s.close();
  console.log(`\nKết quả: ${passed} PASS, ${failed} FAIL${skipped ? `, ${skipped} SKIP` : ""}`);
  console.log(`\nTài khoản tạm cần xóa: email bắt đầu "smoke-${RUN}-" kết thúc "${DOMAIN}". Trên VPS:`);
  console.log(
    `  docker compose exec -T -w /app api node --input-type=module -e "const {prisma}=await import('/app/dist/lib/prisma.js');` +
      `const w={email:{startsWith:'smoke-${RUN}-',endsWith:'${DOMAIN}'}};console.log('truoc',await prisma.user.count());` +
      `console.log('xoa',(await prisma.user.deleteMany({where:w})).count,(await prisma.emailOtp.deleteMany({where:w})).count);` +
      `console.log('sau',await prisma.user.count());await prisma.\\$disconnect()"`,
  );
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error("Dừng:", err);
  process.exitCode = 1;
});
