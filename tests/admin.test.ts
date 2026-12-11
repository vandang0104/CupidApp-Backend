// Web admin: phân quyền, khóa / mở khóa tài khoản (403 ACCOUNT_LOCKED ở mọi cửa), thống kê, người dùng, bài viết, match.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { io as ioc, type Socket } from "socket.io-client";
import {
  Client,
  PASSWORD,
  cleanup,
  disconnect,
  expectError,
  makeMatch,
  prisma,
  registerUser,
  sleep,
  startServer,
  waitFor,
  type TestServer,
  type TestUser,
} from "./helpers.js";

let server: TestServer;
let admin: TestUser;
let anon: Client;

before(async () => {
  server = await startServer();
  anon = new Client(server.url);
  admin = await registerUser(server.url, { name: "Quản Trị Test" });
  await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

const NIL = "00000000-0000-0000-0000-000000000000";

function connectSocket(token: string) {
  const socket: Socket = ioc(server.url, { auth: { token }, transports: ["websocket"], reconnection: false });
  let disconnectReason: string | null = null;
  socket.on("disconnect", (reason) => (disconnectReason = reason));
  const connected = new Promise<void>((resolve, reject) => {
    socket.on("connect", () => resolve());
    socket.on("connect_error", (err) => reject(err));
  });
  return { socket, connected, disconnectReason: () => disconnectReason };
}

async function lock(userId: string, reason?: string) {
  const res = await admin.client.post(`/admin/users/${userId}/lock`, reason ? { reason } : {});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

describe("Phân quyền", () => {
  it("không token 401; người thường 403 FORBIDDEN; admin 200; gỡ quyền trong DB có hiệu lực ngay", async () => {
    expectError(await anon.get("/admin/me"), 401, "UNAUTHORIZED");
    const user = await registerUser(server.url);
    for (const path of ["/admin/me", "/admin/stats", "/admin/users", "/admin/posts", "/admin/matches"]) {
      expectError(await user.client.get(path), 403, "FORBIDDEN");
    }
    expectError(await user.client.post(`/admin/users/${admin.id}/lock`, {}), 403, "FORBIDDEN");

    const me = await admin.client.get("/admin/me");
    assert.equal(me.status, 200);
    assert.deepEqual(me.body, { id: admin.id, email: admin.email, username: me.body.username, displayName: "Quản Trị Test", role: "ADMIN" });

    // Đăng nhập admin dùng chung /auth/login
    const login = await anon.post("/auth/login", { email: admin.email, password: PASSWORD });
    assert.equal(login.status, 200);
    assert.equal((await new Client(server.url, login.body.accessToken).get("/admin/me")).status, 200);

    // role đọc từ DB mỗi request: hạ quyền thì token cũ (vẫn còn hạn) bị 403 ngay
    const temp = await registerUser(server.url);
    await prisma.user.update({ where: { id: temp.id }, data: { role: "ADMIN" } });
    assert.equal((await temp.client.get("/admin/me")).status, 200);
    await prisma.user.update({ where: { id: temp.id }, data: { role: "USER" } });
    expectError(await temp.client.get("/admin/me"), 403, "FORBIDDEN");
  });
});

describe("Khóa tài khoản", () => {
  it("token cũ, đăng nhập, refresh, socket mới đều 403 ACCOUNT_LOCKED; socket đang mở bị ngắt; mở khóa thì đăng nhập lại được", async () => {
    const victim = await registerUser(server.url, { name: "Bị Khóa" });
    const s = connectSocket(victim.accessToken);
    await s.connected;

    const detail = await lock(victim.id, "Spam tin nhắn");
    assert.ok(detail.lockedAt);
    assert.equal(detail.lockedReason, "Spam tin nhắn");

    // Socket đang mở bị server ngắt
    await waitFor(() => s.disconnectReason(), 3000, "socket bị ngắt");
    assert.equal(s.disconnectReason(), "io server disconnect");

    // Token cũ còn hạn
    const me = await victim.client.get("/me");
    expectError(me, 403, "ACCOUNT_LOCKED");
    assert.equal(me.body.error.message, "Tài khoản đã bị khóa");
    assert.deepEqual(me.body.error.details, { reason: "Spam tin nhắn" });

    // Đăng nhập: đúng mật khẩu → 403; sai mật khẩu → vẫn 401 như cũ (không lộ tài khoản bị khóa)
    const login = await anon.post("/auth/login", { email: victim.email, password: PASSWORD });
    expectError(login, 403, "ACCOUNT_LOCKED");
    assert.equal(login.body.error.details.reason, "Spam tin nhắn");
    expectError(await anon.post("/auth/login", { email: victim.email, password: "Sai12345" }), 401, "INVALID_CREDENTIALS");

    // Refresh: refresh token đã bị thu hồi khi khóa, nhưng vẫn phải nhận đúng ACCOUNT_LOCKED
    expectError(await anon.post("/auth/refresh", { refreshToken: victim.refreshToken }), 403, "ACCOUNT_LOCKED");

    // Socket mới bị từ chối
    const s2 = connectSocket(victim.accessToken);
    await assert.rejects(s2.connected, (err: any) => {
      assert.equal(err.message, "ACCOUNT_LOCKED");
      assert.equal(err.data.code, "ACCOUNT_LOCKED");
      assert.deepEqual(err.data.details, { reason: "Spam tin nhắn" });
      return true;
    });
    s2.socket.close();
    s.socket.close();

    // Khóa không có lý do: details vắng mặt
    const other = await registerUser(server.url);
    await lock(other.id);
    const noReason = await other.client.get("/me");
    expectError(noReason, 403, "ACCOUNT_LOCKED");
    assert.equal(noReason.body.error.details, undefined);

    // Mở khóa
    const unlocked = await admin.client.post(`/admin/users/${victim.id}/unlock`);
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.body.lockedAt, null);
    assert.equal(unlocked.body.lockedReason, null);
    expectError(await anon.post("/auth/refresh", { refreshToken: victim.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
    const relogin = await anon.post("/auth/login", { email: victim.email, password: PASSWORD });
    assert.equal(relogin.status, 200);
    assert.equal((await new Client(server.url, relogin.body.accessToken).get("/me")).status, 200);
  });

  it("người bị khóa biến khỏi Khám phá, tìm kiếm, bảng tin, hồ sơ 404; gửi tin / vuốt / kết bạn tới họ bị chặn", async () => {
    const spot = { latitude: 21 + Math.random(), longitude: 105 + Math.random() };
    const tag = Date.now().toString(36);
    const viewer = await registerUser(server.url, { gender: "FEMALE", location: spot });
    const target = await registerUser(server.url, { gender: "MALE", location: spot, name: `Khoa Lock ${tag}` });
    const stranger = await registerUser(server.url, { gender: "MALE", location: spot });

    // Trước khi khóa: thấy nhau, match, chat, có bài trên bảng tin
    assert.ok((await viewer.client.get("/discover?limit=30")).body.items.some((i: any) => i.id === target.id));
    await makeMatch(viewer, target);
    const conv = await viewer.client.post("/conversations", { userId: target.id });
    assert.equal(conv.status, 201);
    const fd = new FormData();
    fd.append("content", `Bài của người sắp bị khóa ${tag}`);
    const post = await target.client.post("/posts", fd);
    assert.equal(post.status, 201);
    assert.ok((await viewer.client.get("/feed")).body.items.some((p: any) => p.id === post.body.id));
    assert.equal((await viewer.client.get(`/users/search?q=${encodeURIComponent("khoa lock " + tag)}`)).body.items.length, 1);

    await lock(target.id, "Vi phạm");

    expectError(await viewer.client.get(`/users/${target.id}`), 404, "USER_NOT_FOUND");
    assert.equal((await viewer.client.get(`/users/search?q=${encodeURIComponent("khoa lock " + tag)}`)).body.items.length, 0);
    assert.equal((await viewer.client.get(`/users/search?q=${target.id}`)).body.items.length, 0);
    assert.ok(!(await viewer.client.get("/feed")).body.items.some((p: any) => p.id === post.body.id), "bài biến khỏi bảng tin");
    expectError(await viewer.client.get(`/posts/${post.body.id}`), 404, "POST_NOT_FOUND");
    expectError(await viewer.client.post(`/conversations/${conv.body.id}/messages`, { content: "còn đó không" }), 403, "CHAT_NOT_ALLOWED");
    expectError(await viewer.client.post("/friends/requests", { userId: target.id }), 404, "USER_NOT_FOUND");
    expectError(await stranger.client.post("/swipes", { targetId: target.id, action: "LIKE" }), 404, "USER_NOT_FOUND");
    const discover = await stranger.client.get("/discover?limit=30");
    assert.ok(!discover.body.items.some((i: any) => i.id === target.id), "không hiện ở Khám phá");
    assert.ok(!(await viewer.client.get("/matches")).body.items.some((m: any) => m.user.id === target.id), "biến khỏi danh sách match");
    assert.ok(!(await viewer.client.get("/conversations")).body.items.some((c: any) => c.user.id === target.id), "biến khỏi danh sách chat");

    // Mở khóa: hiện lại
    await admin.client.post(`/admin/users/${target.id}/unlock`);
    assert.equal((await viewer.client.get(`/users/${target.id}`)).status, 200);
    assert.equal((await viewer.client.post(`/conversations/${conv.body.id}/messages`, { content: "mừng bạn quay lại" })).status, 201);
  });

  it("không khóa được admin hay chính mình; người không tồn tại 404; lý do quá dài 400", async () => {
    expectError(await admin.client.post(`/admin/users/${admin.id}/lock`, {}), 400, "CANNOT_LOCK_ADMIN");
    const otherAdmin = await registerUser(server.url);
    await prisma.user.update({ where: { id: otherAdmin.id }, data: { role: "ADMIN" } });
    expectError(await admin.client.post(`/admin/users/${otherAdmin.id}/lock`, { reason: "x" }), 400, "CANNOT_LOCK_ADMIN");
    expectError(await admin.client.post(`/admin/users/${NIL}/lock`, {}), 404, "USER_NOT_FOUND");
    expectError(await admin.client.post(`/admin/users/${NIL}/unlock`), 404, "USER_NOT_FOUND");
    const u = await registerUser(server.url);
    expectError(await admin.client.post(`/admin/users/${u.id}/lock`, { reason: "x".repeat(501) }), 400, "VALIDATION_ERROR");
    assert.equal((await u.client.get("/me")).status, 200, "lỗi validate thì không khóa");
  });
});

describe("Người dùng, thống kê", () => {
  it("danh sách: tìm không dấu theo tên / email / username / UUID, lọc trạng thái, phân trang, chi tiết", async () => {
    const tag = Date.now().toString(36);
    const a = await registerUser(server.url, { name: `Thảo Quản ${tag}` });
    const b = await registerUser(server.url, { name: `Trâm Quản ${tag}` });
    await lock(b.id, "test");

    let res = await admin.client.get(`/admin/users?q=${encodeURIComponent("QUAN " + tag)}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 2);
    assert.deepEqual(res.body.items.map((i: any) => i.id).sort(), [a.id, b.id].sort());
    res = await admin.client.get(`/admin/users?q=${encodeURIComponent("thao quan " + tag)}`);
    assert.deepEqual(res.body.items.map((i: any) => i.id), [a.id]);
    res = await admin.client.get(`/admin/users?q=${encodeURIComponent(a.email.toUpperCase())}`);
    assert.deepEqual(res.body.items.map((i: any) => i.id), [a.id]);
    res = await admin.client.get(`/admin/users?q=${b.id}`);
    assert.deepEqual(res.body.items.map((i: any) => i.id), [b.id]);

    res = await admin.client.get(`/admin/users?q=${encodeURIComponent("quan " + tag)}&status=locked`);
    assert.deepEqual(res.body.items.map((i: any) => i.id), [b.id]);
    assert.equal(res.body.items[0].lockedReason, "test");
    res = await admin.client.get(`/admin/users?q=${encodeURIComponent("quan " + tag)}&status=active`);
    assert.deepEqual(res.body.items.map((i: any) => i.id), [a.id]);

    // Phân trang: mới đăng ký trước, không trùng
    const p1 = await admin.client.get(`/admin/users?q=${encodeURIComponent("quan " + tag)}&limit=1&offset=0`);
    const p2 = await admin.client.get(`/admin/users?q=${encodeURIComponent("quan " + tag)}&limit=1&offset=1`);
    const p3 = await admin.client.get(`/admin/users?q=${encodeURIComponent("quan " + tag)}&limit=1&offset=2`);
    assert.equal(p1.body.items[0].id, b.id, "đăng ký sau đứng trước");
    assert.equal(p1.body.hasMore, true);
    assert.equal(p2.body.items[0].id, a.id);
    assert.equal(p2.body.hasMore, false);
    assert.deepEqual([p3.body.items.length, p3.body.total], [0, 2]);
    expectError(await admin.client.get("/admin/users?status=xyz"), 400, "VALIDATION_ERROR");

    const detail = await admin.client.get(`/admin/users/${b.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.email, b.email);
    assert.equal(detail.body.role, "USER");
    assert.ok(detail.body.lockedAt);
    assert.deepEqual(detail.body.counts, { matches: 0, friends: 0, posts: 0, swipes: 0, messagesSent: 0 });
    expectError(await admin.client.get(`/admin/users/${NIL}`), 404, "USER_NOT_FOUND");
  });

  it("stats đếm đúng (so trước / sau) và đủ số ngày", async () => {
    const before = (await admin.client.get("/admin/stats?days=7")).body;
    assert.equal(before.signups.length, 7);
    const x = await registerUser(server.url);
    const y = await registerUser(server.url);
    const z = await registerUser(server.url);
    await makeMatch(x, y);
    const conv = await x.client.post("/conversations", { userId: y.id });
    await x.client.post(`/conversations/${conv.body.id}/messages`, { content: "1" });
    await y.client.post(`/conversations/${conv.body.id}/messages`, { content: "2" });
    const fd = new FormData();
    fd.append("content", "bài thống kê");
    await z.client.post("/posts", fd);
    await lock(z.id);

    const after = (await admin.client.get("/admin/stats?days=7")).body;
    assert.deepEqual(
      {
        users: after.totals.users - before.totals.users,
        activeMatches: after.totals.activeMatches - before.totals.activeMatches,
        messages: after.totals.messages - before.totals.messages,
        posts: after.totals.posts - before.totals.posts,
        lockedUsers: after.totals.lockedUsers - before.totals.lockedUsers,
      },
      { users: 3, activeMatches: 1, messages: 2, posts: 1, lockedUsers: 1 },
    );
    assert.equal(after.signups.at(-1).count - before.signups.at(-1).count, 3, "3 người đăng ký hôm nay");
    assert.match(after.signups[0].date, /^\d{4}-\d{2}-\d{2}$/);
    expectError(await admin.client.get("/admin/stats?days=1000"), 400, "VALIDATION_ERROR");
  });
});

describe("Bài viết, bình luận, match", () => {
  it("lọc bài theo tác giả, xem bình luận, xóa bình luận, xóa bài (bài và bình luận biến mất)", async () => {
    const author = await registerUser(server.url, { name: "Tác Giả Admin" });
    const reader = await registerUser(server.url);
    const make = async (text: string) => {
      const fd = new FormData();
      fd.append("content", text);
      return (await author.client.post("/posts", fd)).body;
    };
    const p1 = await make("bài 1");
    const p2 = await make("bài 2");
    const c1 = (await reader.client.post(`/posts/${p1.id}/comments`, { content: "bình luận 1" })).body;
    const c2 = (await author.client.post(`/posts/${p1.id}/comments`, { content: "bình luận 2" })).body;
    await reader.client.put(`/posts/${p1.id}/reaction`, { type: "LOVE" });

    const list = await admin.client.get(`/admin/posts?authorId=${author.id}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 2);
    assert.deepEqual(list.body.items.map((p: any) => p.id), [p2.id, p1.id], "mới nhất trước");
    const item = list.body.items[1];
    assert.equal(item.author.displayName, "Tác Giả Admin");
    assert.equal(item.commentCount, 2);
    assert.equal(item.reactionCount, 1);
    assert.equal((await admin.client.get("/admin/posts?limit=1")).body.items.length, 1);

    const comments = await admin.client.get(`/admin/posts/${p1.id}/comments`);
    assert.deepEqual(comments.body.items.map((c: any) => c.id), [c1.id, c2.id]);
    assert.equal(comments.body.total, 2);
    expectError(await admin.client.get(`/admin/posts/${NIL}/comments`), 404, "POST_NOT_FOUND");

    assert.equal((await admin.client.delete(`/admin/comments/${c1.id}`)).status, 204);
    expectError(await admin.client.delete(`/admin/comments/${c1.id}`), 404, "COMMENT_NOT_FOUND");
    assert.equal((await reader.client.get(`/posts/${p1.id}/comments`)).body.items.length, 1);

    assert.equal((await admin.client.delete(`/admin/posts/${p1.id}`)).status, 204);
    expectError(await admin.client.delete(`/admin/posts/${p1.id}`), 404, "POST_NOT_FOUND");
    expectError(await author.client.get(`/posts/${p1.id}`), 404, "POST_NOT_FOUND");
    assert.equal(await prisma.comment.count({ where: { postId: p1.id } }), 0, "bình luận bị xóa theo bài");
    assert.equal((await admin.client.get(`/admin/posts?authorId=${author.id}`)).body.total, 1);
  });

  it("hủy match: cả hai không còn thấy match, không chat được (trừ khi là bạn bè)", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);
    const d = await registerUser(server.url);
    const m1 = await makeMatch(a, b);
    const m2 = await makeMatch(c, d);
    const conv = await a.client.post("/conversations", { userId: b.id });

    const list = await admin.client.get("/admin/matches?limit=100");
    assert.equal(list.status, 200);
    const row = list.body.items.find((m: any) => m.id === m1);
    assert.ok(row);
    assert.deepEqual([row.userA.id, row.userB.id].sort(), [a.id, b.id].sort());

    assert.equal((await admin.client.delete(`/admin/matches/${m1}`)).status, 204);
    expectError(await admin.client.delete(`/admin/matches/${m1}`), 404, "MATCH_NOT_FOUND");
    const stored = await prisma.match.findUnique({ where: { id: m1 } });
    assert.ok(stored!.unmatchedAt);
    assert.equal(stored!.unmatchedById, null);
    assert.equal((await a.client.get("/matches")).body.items.length, 0);
    assert.equal((await b.client.get("/matches")).body.items.length, 0);
    expectError(await a.client.post(`/conversations/${conv.body.id}/messages`, { content: "?" }), 403, "CHAT_NOT_ALLOWED");
    assert.ok(!(await admin.client.get("/admin/matches?limit=100")).body.items.some((m: any) => m.id === m1));
    // Admin hủy KHÁC người dùng tự hủy: giữ lượt vuốt, hai người không gặp lại / không vuốt lại nhau
    expectError(await a.client.post("/swipes", { targetId: b.id, action: "LIKE" }), 409, "ALREADY_SWIPED");

    // Là bạn bè thì vẫn chat được sau khi admin hủy match
    const convCD = await c.client.post("/conversations", { userId: d.id });
    const req = await c.client.post("/friends/requests", { userId: d.id });
    await d.client.post(`/friends/requests/${req.body.id}/accept`);
    assert.equal((await admin.client.delete(`/admin/matches/${m2}`)).status, 204);
    await sleep(10);
    assert.equal((await c.client.post(`/conversations/${convCD.body.id}/messages`, { content: "vẫn là bạn" })).status, 201);
  });
});

describe("Web admin tĩnh tại /admin", { skip: !existsSync("admin/dist/index.html") && "chưa build admin/dist" }, () => {
  it("/admin và đường dẫn con trả index.html; file JS / CSS 200; CSP cho phép ảnh Cloudinary; file thiếu 404", async () => {
    for (const path of ["/admin", "/admin/", "/admin/users", "/admin/users/" + NIL, "/admin/posts?authorId=x"]) {
      const res = await fetch(server.url + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      assert.equal(res.headers.get("cache-control"), "no-cache");
      assert.match(await res.text(), /<div id="root"><\/div>/);
    }
    const html = await (await fetch(server.url + "/admin/")).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/admin\/assets\/[^"]+)"/g)].map((m) => m[1]!);
    assert.ok(assets.length >= 2, "có file JS và CSS");
    for (const a of assets) {
      const res = await fetch(server.url + a);
      assert.equal(res.status, 200, a);
      assert.match(res.headers.get("cache-control") ?? "", /immutable/);
    }
    const csp = (await fetch(server.url + "/admin/")).headers.get("content-security-policy") ?? "";
    assert.match(csp, /img-src[^;]*https:\/\/res\.cloudinary\.com/);
    assert.match(csp, /script-src 'self'/);
    const missing = await fetch(server.url + "/admin/assets/khong-co.js");
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, "NOT_FOUND");
    assert.equal((await fetch(server.url + "/admin/favicon.svg")).status, 200);
  });
});
