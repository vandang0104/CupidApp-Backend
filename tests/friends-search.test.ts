// Tìm kiếm người dùng và kết bạn: lời mời, chấp nhận, từ chối / hủy, danh sách bạn, xóa bạn, luật chat với bạn bè.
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

const NIL = "00000000-0000-0000-0000-000000000000";

describe("Tìm kiếm", () => {
  it("theo UUID chính xác, theo username, theo tên không dấu / không phân biệt hoa thường; ẩn mình và người chặn", async () => {
    const tag = Date.now().toString(36);
    const me = await registerUser(server.url, { name: "Người Tìm" });
    const linh = await registerUser(server.url, { name: `Thảo Linh ${tag}` });
    const blocked = await registerUser(server.url, { name: `Thảo Blocked ${tag}` });
    const uname = `thao_linh_${tag}`;
    assert.equal((await linh.client.patch("/me", { username: uname })).status, 200);
    assert.equal((await blocked.client.post("/blocks", { userId: me.id })).status, 204);

    const byId = await me.client.get(`/users/search?q=${linh.id}`);
    assert.equal(byId.status, 200);
    assert.equal(byId.body.items.length, 1);
    assert.equal(byId.body.items[0].id, linh.id);
    assert.equal(byId.body.items[0].username, uname);
    assert.equal(byId.body.items[0].friendStatus, "NONE");
    assert.equal(byId.body.items[0].friendshipId, null);

    assert.equal((await me.client.get(`/users/search?q=${NIL}`)).body.items.length, 0);
    assert.equal((await me.client.get(`/users/search?q=${me.id}`)).body.items.length, 0, "không tìm được chính mình");
    assert.equal((await me.client.get(`/users/search?q=${blocked.id}`)).body.items.length, 0, "người chặn tôi ẩn");

    const byName = await me.client.get(`/users/search?q=${encodeURIComponent("THAO LINH " + tag)}`);
    assert.deepEqual(byName.body.items.map((i: any) => i.id), [linh.id], "khớp 'Thảo Linh' không dấu, ẩn người chặn");
    const byUser = await me.client.get(`/users/search?q=${encodeURIComponent("THAO_LINH_" + tag)}`);
    assert.equal(byUser.body.items[0].id, linh.id);
    const byAccent = await me.client.get(`/users/search?q=${encodeURIComponent("thảo linh " + tag)}`);
    assert.equal(byAccent.body.items[0].id, linh.id);

    expectError(await me.client.get("/users/search?q="), 400, "VALIDATION_ERROR");
    expectError(await me.client.get("/users/search"), 400, "VALIDATION_ERROR");

    await registerUser(server.url);
    await registerUser(server.url); // 2 người có username tự sinh cupid_xxxxxxxx
    const page = await me.client.get("/users/search?q=cupid_&limit=1");
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.hasMore, true);
  });

  it("gõ @tên_tài_khoản: bỏ mọi @ ở đầu, username khớp đúng đứng đầu; chỉ có @ thì 400", async () => {
    const tag = Date.now().toString(36);
    const me = await registerUser(server.url);
    const target = await registerUser(server.url, { name: `Đích ${tag}` });
    const similar = await registerUser(server.url, { name: `Gần giống ${tag}` });
    const uname = `abc_${tag}`;
    assert.equal((await target.client.patch("/me", { username: uname })).status, 200);
    assert.equal((await similar.client.patch("/me", { username: `${uname}_2` })).status, 200);

    for (const q of [`@${uname}`, `@@${uname.toUpperCase()}`, `  @${uname}  `]) {
      const res = await me.client.get(`/users/search?q=${encodeURIComponent(q)}`);
      assert.equal(res.status, 200, `${q}: ${JSON.stringify(res.body)}`);
      assert.deepEqual(
        res.body.items.map((i: any) => i.username),
        [uname, `${uname}_2`],
        `${q}: username khớp đúng đứng đầu`,
      );
    }
    // Không có @ vẫn như cũ
    assert.equal((await me.client.get(`/users/search?q=${uname}`)).body.items[0].id, target.id);

    for (const q of ["@", "@@", " @ ", "@   "]) {
      const res = await me.client.get(`/users/search?q=${encodeURIComponent(q)}`);
      expectError(res, 400, "VALIDATION_ERROR");
      assert.match(JSON.stringify(res.body), /Nhập từ khóa/, `${JSON.stringify(q)} → "Nhập từ khóa"`);
    }
  });
});

describe("Kết bạn", () => {
  it("gửi lời mời → INCOMING/OUTGOING đúng phía → chấp nhận → FRIENDS, chat được dù không match; thông báo đủ", async () => {
    const a = await registerUser(server.url, { name: "A Friend" });
    const b = await registerUser(server.url, { name: "B Friend" });
    const c = await registerUser(server.url);

    expectError(await a.client.post("/friends/requests", { userId: a.id }), 400, "CANNOT_FRIEND_SELF");
    expectError(await a.client.post("/friends/requests", { userId: NIL }), 404, "USER_NOT_FOUND");
    expectError(await a.client.post("/conversations", { userId: b.id }), 403, "CHAT_NOT_ALLOWED");

    const req = await a.client.post("/friends/requests", { userId: b.id });
    assert.equal(req.status, 201, JSON.stringify(req.body));
    assert.equal(req.body.status, "PENDING");
    assert.equal(req.body.requesterId, a.id);
    assert.equal(req.body.user.id, b.id);
    expectError(await a.client.post("/friends/requests", { userId: b.id }), 409, "REQUEST_ALREADY_SENT");

    assert.equal((await a.client.get(`/users/${b.id}`)).body.friendStatus, "OUTGOING");
    const bView = await b.client.get(`/users/${a.id}`);
    assert.equal(bView.body.friendStatus, "INCOMING");
    assert.equal(bView.body.friendshipId, req.body.id);
    assert.equal((await b.client.get(`/users/search?q=${a.id}`)).body.items[0].friendStatus, "INCOMING");

    const incoming = await b.client.get("/friends/requests?direction=incoming");
    assert.deepEqual(incoming.body.items.map((i: any) => i.id), [req.body.id]);
    assert.equal(incoming.body.items[0].user.id, a.id);
    assert.equal((await b.client.get("/friends/requests?direction=outgoing")).body.items.length, 0);
    assert.equal((await a.client.get("/friends/requests?direction=outgoing")).body.items.length, 1);
    assert.equal((await a.client.get("/friends/requests")).body.items.length, 0, "mặc định incoming");

    const notiB = await b.client.get("/notifications");
    assert.equal(notiB.body.items[0].type, "FRIEND_REQUEST");
    assert.equal(notiB.body.items[0].actor.id, a.id);
    assert.equal(notiB.body.items[0].data.friendshipId, req.body.id);

    // Người ngoài / người gửi không chấp nhận được
    expectError(await c.client.post(`/friends/requests/${req.body.id}/accept`), 404, "REQUEST_NOT_FOUND");
    expectError(await a.client.post(`/friends/requests/${req.body.id}/accept`), 404, "REQUEST_NOT_FOUND");

    const accept = await b.client.post(`/friends/requests/${req.body.id}/accept`);
    assert.equal(accept.status, 200, JSON.stringify(accept.body));
    assert.equal(accept.body.status, "ACCEPTED");
    assert.ok(accept.body.acceptedAt);
    expectError(await b.client.post(`/friends/requests/${req.body.id}/accept`), 404, "REQUEST_NOT_FOUND");
    expectError(await a.client.post("/friends/requests", { userId: b.id }), 409, "ALREADY_FRIENDS");

    const notiA = await a.client.get("/notifications");
    assert.equal(notiA.body.items[0].type, "FRIEND_ACCEPTED");
    assert.equal(notiA.body.items[0].actor.id, b.id);

    const friendsA = await a.client.get("/friends");
    assert.equal(friendsA.body.items.length, 1);
    assert.equal(friendsA.body.items[0].user.id, b.id);
    assert.equal(friendsA.body.items[0].friendshipId, req.body.id);
    assert.equal((await b.client.get(`/users/${a.id}`)).body.friendStatus, "FRIENDS");

    // Bạn bè → chat được dù không match
    const conv = await a.client.post("/conversations", { userId: b.id });
    assert.equal(conv.status, 201);
    assert.equal((await b.client.post(`/conversations/${conv.body.id}/messages`, { content: "bạn ơi" })).status, 201);

    // Xóa bạn → hết chat
    expectError(await a.client.delete(`/friends/${c.id}`), 404, "FRIEND_NOT_FOUND");
    assert.equal((await a.client.delete(`/friends/${b.id}`)).status, 204);
    assert.equal((await b.client.get("/friends")).body.items.length, 0);
    expectError(await b.client.post(`/conversations/${conv.body.id}/messages`, { content: "?" }), 403, "CHAT_NOT_ALLOWED");
    assert.equal((await a.client.get(`/users/${b.id}`)).body.friendStatus, "NONE");
  });

  it("hai người mời nhau: người thứ hai tự thành bạn (200 ACCEPTED); cùng lúc vẫn đúng 1 dòng", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    assert.equal((await a.client.post("/friends/requests", { userId: b.id })).status, 201);
    const second = await b.client.post("/friends/requests", { userId: a.id });
    assert.equal(second.status, 200);
    assert.equal(second.body.status, "ACCEPTED");
    assert.equal((await a.client.get("/friends")).body.items.length, 1);

    for (let i = 0; i < 3; i++) {
      const x = await registerUser(server.url);
      const y = await registerUser(server.url);
      const [rx, ry] = await Promise.all([
        x.client.post("/friends/requests", { userId: y.id }),
        y.client.post("/friends/requests", { userId: x.id }),
      ]);
      assert.ok([rx.status, ry.status].every((s) => s === 200 || s === 201), `${rx.status} ${ry.status}`);
      const [userAId, userBId] = [x.id, y.id].sort();
      const rows = await prisma.friendship.findMany({ where: { userAId, userBId } });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].status, "ACCEPTED", "một bên gửi, bên kia gửi sau tự chấp nhận");
    }
  });

  it("từ chối (người nhận) và hủy (người gửi) lời mời; chặn thì xóa luôn lời mời / bạn bè", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);

    const r1 = await a.client.post("/friends/requests", { userId: b.id });
    expectError(await c.client.delete(`/friends/requests/${r1.body.id}`), 404, "REQUEST_NOT_FOUND");
    assert.equal((await b.client.delete(`/friends/requests/${r1.body.id}`)).status, 204, "B từ chối");
    assert.equal((await a.client.get(`/users/${b.id}`)).body.friendStatus, "NONE");

    const r2 = await a.client.post("/friends/requests", { userId: b.id });
    assert.equal((await a.client.delete(`/friends/requests/${r2.body.id}`)).status, 204, "A hủy");
    expectError(await a.client.delete(`/friends/requests/${r2.body.id}`), 404, "REQUEST_NOT_FOUND");

    const r3 = await a.client.post("/friends/requests", { userId: b.id });
    assert.equal(r3.status, 201);
    assert.equal((await b.client.post("/blocks", { userId: a.id })).status, 204);
    assert.equal(await prisma.friendship.findUnique({ where: { id: r3.body.id } }), null, "chặn xóa lời mời");
    expectError(await a.client.post("/friends/requests", { userId: b.id }), 404, "USER_NOT_FOUND");

    // Match + bạn bè, rồi xóa bạn: vẫn chat được nhờ match
    await makeMatch(a, c);
    const r4 = await a.client.post("/friends/requests", { userId: c.id });
    await c.client.post(`/friends/requests/${r4.body.id}/accept`);
    assert.equal((await a.client.delete(`/friends/${c.id}`)).status, 204);
    assert.equal((await a.client.post("/conversations", { userId: c.id })).status, 201, "còn match nên vẫn chat được");
  });
});
