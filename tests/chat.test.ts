// Chat: hội thoại, tin nhắn, seen, phân trang con trỏ, quyền chat, và realtime qua Socket.IO thật.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { io as ioc, type Socket } from "socket.io-client";
import {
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
before(async () => {
  server = await startServer();
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

const NIL = "00000000-0000-0000-0000-000000000000";

/** Mở socket như app Android: auth.token = accessToken; gom mọi sự kiện nhận được vào `events`. */
function connectSocket(token: string | null) {
  const socket: Socket = ioc(server.url, { auth: token ? { token } : {}, transports: ["websocket"], reconnection: false });
  const events: { event: string; payload: any }[] = [];
  for (const ev of ["message:new", "message:read", "typing", "presence"]) {
    socket.on(ev, (payload) => events.push({ event: ev, payload }));
  }
  const connected = new Promise<void>((resolve, reject) => {
    socket.on("connect", () => resolve());
    socket.on("connect_error", (err) => reject(err));
  });
  return { socket, events, connected };
}

async function openConversation(a: TestUser, b: TestUser) {
  const res = await a.client.post("/conversations", { userId: b.id });
  assert.ok(res.status === 200 || res.status === 201, JSON.stringify(res.body));
  return res.body;
}

describe("Hội thoại", () => {
  it("người lạ → 403; match → tạo 201 rồi lấy lại 200; tự nhắn mình 400; không tồn tại 404", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    expectError(await a.client.post("/conversations", { userId: b.id }), 403, "CHAT_NOT_ALLOWED");
    expectError(await a.client.post("/conversations", { userId: a.id }), 400, "CANNOT_CHAT_SELF");
    expectError(await a.client.post("/conversations", { userId: NIL }), 404, "USER_NOT_FOUND");

    const matchId = await makeMatch(a, b);
    const created = await a.client.post("/conversations", { userId: b.id });
    assert.equal(created.status, 201);
    assert.equal(created.body.user.id, b.id);
    assert.equal(created.body.lastMessage, null);
    assert.equal(created.body.unreadCount, 0);
    assert.equal(created.body.canChat, true);
    assert.equal(created.body.isMatched, true);
    assert.equal(created.body.isOnline, false);

    const again = await b.client.post("/conversations", { userId: a.id });
    assert.equal(again.status, 200, "cùng cặp dù gọi từ phía kia");
    assert.equal(again.body.id, created.body.id);

    // /matches giờ điền conversationId
    const matches = await a.client.get("/matches");
    assert.equal(matches.body.items.find((m: any) => m.id === matchId).conversationId, created.body.id);
  });

  it("danh sách: sắp theo tin mới nhất, kèm tin cuối và số chưa đọc; người ngoài không đọc được", async () => {
    const me = await registerUser(server.url);
    const b = await registerUser(server.url, { name: "Bạn B" });
    const c = await registerUser(server.url, { name: "Bạn C" });
    const outsider = await registerUser(server.url);
    await makeMatch(me, b);
    await makeMatch(me, c);
    const convB = await openConversation(me, b);
    const convC = await openConversation(me, c);

    assert.equal((await b.client.post(`/conversations/${convB.id}/messages`, { content: "b1" })).status, 201);
    await sleep(5);
    assert.equal((await b.client.post(`/conversations/${convB.id}/messages`, { content: "b2" })).status, 201);
    await sleep(5);
    assert.equal((await c.client.post(`/conversations/${convC.id}/messages`, { type: "TEXT", content: "c1 🎉" })).status, 201);

    const list = await me.client.get("/conversations");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.items.map((i: any) => i.id), [convC.id, convB.id], "tin mới nhất lên đầu");
    const itemB = list.body.items[1];
    assert.equal(itemB.unreadCount, 2);
    assert.equal(itemB.lastMessage.content, "b2");
    assert.equal(list.body.items[0].lastMessage.content, "c1 🎉");
    assert.equal(list.body.items[0].user.displayName, "Bạn C");
    assert.equal(list.body.hasMore, false);

    const page = await me.client.get("/conversations?limit=1");
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.hasMore, true);

    expectError(await outsider.client.get(`/conversations/${convB.id}/messages`), 404, "CONVERSATION_NOT_FOUND");
    expectError(await outsider.client.post(`/conversations/${convB.id}/messages`, { content: "hack" }), 404, "CONVERSATION_NOT_FOUND");
    expectError(await outsider.client.post(`/conversations/${convB.id}/read`), 404, "CONVERSATION_NOT_FOUND");
    expectError(await me.client.get(`/conversations/${NIL}/messages`), 404, "CONVERSATION_NOT_FOUND");
  });
});

describe("Tin nhắn", () => {
  it("validate: TEXT thiếu content, IMAGE thiếu mediaUrl, quá dài, type lạ → 400", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await openConversation(a, b);
    const url = `/conversations/${conv.id}/messages`;
    expectError(await a.client.post(url, {}), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { content: "   " }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { type: "IMAGE" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { type: "IMAGE", mediaUrl: "khong-phai-url" }), 400, "VALIDATION_ERROR");
    // Chỉ nhận ảnh Cloudinary (từ POST /chat/images), không nhận link tùy ý
    expectError(await a.client.post(url, { type: "IMAGE", mediaUrl: "https://evil.example/track.gif" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { type: "IMAGE", mediaUrl: "http://res.cloudinary.com/demo/image/upload/sample.jpg" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { type: "IMAGE", mediaUrl: "https://res.cloudinary.com.evil.example/x.jpg" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { type: "STICKER", content: "x" }), 400, "VALIDATION_ERROR");
    expectError(await a.client.post(url, { content: "x".repeat(2001) }), 400, "VALIDATION_ERROR");

    const img = await a.client.post(url, { type: "IMAGE", mediaUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg" });
    assert.equal(img.status, 201);
    assert.equal(img.body.type, "IMAGE");
    assert.equal(img.body.content, null);
    assert.equal(img.body.readAt, null);
  });

  it("phân trang con trỏ: 25 tin, trang 10 → không trùng, không sót; before lạ → 400", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await openConversation(a, b);
    const sent: string[] = [];
    for (let i = 0; i < 25; i++) {
      const who = i % 2 ? a : b;
      const res = await who.client.post(`/conversations/${conv.id}/messages`, { content: `tin ${i}` });
      assert.equal(res.status, 201);
      sent.push(res.body.id);
    }
    const collected: string[] = [];
    let before: string | undefined;
    let pages = 0;
    for (;;) {
      const res = await a.client.get(`/conversations/${conv.id}/messages?limit=10${before ? `&before=${before}` : ""}`);
      assert.equal(res.status, 200);
      collected.push(...res.body.items.map((m: any) => m.id));
      pages++;
      if (!res.body.hasMore) {
        assert.equal(res.body.nextCursor, null);
        break;
      }
      before = res.body.nextCursor;
    }
    assert.equal(pages, 3);
    assert.deepEqual(collected, [...sent].reverse(), "mới nhất trước, đủ 25, không trùng");
    expectError(await a.client.get(`/conversations/${conv.id}/messages?before=${NIL}`), 400, "INVALID_CURSOR");
    expectError(await a.client.get(`/conversations/${conv.id}/messages?limit=0`), 400, "VALIDATION_ERROR");
  });

  it("seen: readAt đổi cho tin của người kia, không đổi tin của mình; unreadCount về 0", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await openConversation(a, b);
    await a.client.post(`/conversations/${conv.id}/messages`, { content: "a1" });
    await a.client.post(`/conversations/${conv.id}/messages`, { content: "a2" });
    await b.client.post(`/conversations/${conv.id}/messages`, { content: "b1" });

    const read = await b.client.post(`/conversations/${conv.id}/read`);
    assert.equal(read.status, 200);
    assert.equal(read.body.markedCount, 2);
    assert.ok(read.body.readAt);
    const again = await b.client.post(`/conversations/${conv.id}/read`);
    assert.equal(again.body.markedCount, 0);
    assert.equal(again.body.readAt, null);

    const msgs = (await a.client.get(`/conversations/${conv.id}/messages`)).body.items;
    for (const m of msgs) {
      if (m.senderId === a.id) assert.ok(m.readAt, "tin của A phải có readAt");
      else assert.equal(m.readAt, null, "tin của B (chưa được A xem) vẫn null");
    }
    const listB = await b.client.get("/conversations");
    assert.equal(listB.body.items[0].unreadCount, 0);
    const listA = await a.client.get("/conversations");
    assert.equal(listA.body.items[0].unreadCount, 1);
  });

  it("chặn giữa chừng → 403; bỏ chặn không tự match lại nên vẫn 403; hội thoại ẩn khỏi danh sách", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await openConversation(a, b);
    assert.equal((await a.client.post(`/conversations/${conv.id}/messages`, { content: "xin chào" })).status, 201);

    assert.equal((await b.client.post("/blocks", { userId: a.id })).status, 204);
    expectError(await a.client.post(`/conversations/${conv.id}/messages`, { content: "còn đó không" }), 403, "CHAT_NOT_ALLOWED");
    expectError(await b.client.post(`/conversations/${conv.id}/messages`, { content: "..." }), 403, "CHAT_NOT_ALLOWED");
    assert.equal((await a.client.get("/conversations")).body.items.length, 0, "A không thấy hội thoại với người đã chặn mình");
    assert.equal((await b.client.get("/conversations")).body.items.length, 0);

    assert.equal((await b.client.delete(`/blocks/${a.id}`)).status, 204);
    expectError(await a.client.post(`/conversations/${conv.id}/messages`, { content: "?" }), 403, "CHAT_NOT_ALLOWED");
    const list = await a.client.get("/conversations");
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].canChat, false);
    assert.equal(list.body.items[0].isMatched, false);
    // Lịch sử vẫn đọc được
    assert.equal((await a.client.get(`/conversations/${conv.id}/messages`)).body.items.length, 1);
  });

  it("hủy match giữa chừng → 403, trừ khi hai người là bạn bè", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const matchId = await makeMatch(a, b);
    const conv = await openConversation(a, b);
    assert.equal((await a.client.delete(`/matches/${matchId}`)).status, 204);
    expectError(await a.client.post(`/conversations/${conv.id}/messages`, { content: "hi" }), 403, "CHAT_NOT_ALLOWED");
    expectError(await a.client.post("/conversations", { userId: b.id }), 403, "CHAT_NOT_ALLOWED");

    // Là bạn bè thì lại chat được (luật: match HOẶC bạn bè). Luồng kết bạn qua API test ở friends-search.test.ts.
    const [userAId, userBId] = [a.id, b.id].sort();
    await prisma.friendship.create({ data: { userAId, userBId, requesterId: a.id, status: "ACCEPTED", acceptedAt: new Date() } });
    assert.equal((await a.client.post(`/conversations/${conv.id}/messages`, { content: "bạn bè rồi" })).status, 201);
    const item = (await a.client.get("/conversations")).body.items[0];
    assert.equal(item.canChat, true);
    assert.equal(item.isMatched, false, "chat được vì là bạn bè, không phải vì match");
  });

  it("isMatched: bạn bè mới gửi Thích (chưa match) là false; thích nhau lại thì true; người lạ thứ ba không ảnh hưởng", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);
    const [userAId, userBId] = [a.id, b.id].sort();
    await prisma.friendship.create({ data: { userAId, userBId, requesterId: a.id, status: "ACCEPTED", acceptedAt: new Date() } });
    await openConversation(a, b);
    await makeMatch(a, c);
    await openConversation(a, c);

    // A gửi "Ghép đôi" cho bạn B, B chưa thích lại: vẫn chat được (bạn bè) nhưng chưa match.
    assert.equal((await a.client.post("/swipes", { targetId: b.id, action: "LIKE" })).body.matched, false);
    const before = (await a.client.get("/conversations")).body.items;
    const withB = before.find((i: any) => i.user.id === b.id);
    assert.equal(withB.canChat, true);
    assert.equal(withB.isMatched, false);
    assert.equal(before.find((i: any) => i.user.id === c.id).isMatched, true);

    assert.equal((await b.client.post("/swipes", { targetId: a.id, action: "LIKE" })).body.matched, true);
    const afterMatch = (await b.client.get("/conversations")).body.items.find((i: any) => i.user.id === a.id);
    assert.equal(afterMatch.isMatched, true, "vừa là bạn vừa match");
  });
});

describe("Ảnh chat", () => {
  it("thiếu file 400, sai loại 400; có Cloudinary thì tải thật được", async () => {
    const a = await registerUser(server.url);
    expectError(await a.client.post("/chat/images", new FormData()), 400, "FILE_REQUIRED");
    const bad = new FormData();
    bad.append("image", new Blob(["x"], { type: "text/plain" }), "x.txt");
    expectError(await a.client.post("/chat/images", bad), 400, "INVALID_FILE_TYPE");

    // PNG 1x1 hợp lệ
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    const fd = new FormData();
    fd.append("image", new Blob([png], { type: "image/png" }), "dot.png");
    const res = await a.client.post("/chat/images", fd);
    if (process.env.CLOUDINARY_URL) {
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.match(res.body.url, /^https:\/\/res\.cloudinary\.com\//);
      assert.equal(res.body.width, 1);
      // Dọn ảnh test trên Cloudinary
      const { deleteImage } = await import("../src/lib/cloudinary.js");
      const publicId = res.body.url.match(/\/upload\/(?:v\d+\/)?(.+)\.\w+$/)![1];
      await deleteImage(publicId);
    } else {
      expectError(res, 503, "UPLOAD_NOT_CONFIGURED");
    }
  });
});

describe("Socket.IO realtime", () => {
  it("token sai / thiếu bị từ chối với connect_error", async () => {
    const bad = connectSocket("abc.def.ghi");
    await assert.rejects(bad.connected, (err: any) => {
      assert.equal(err.message, "INVALID_TOKEN");
      assert.equal(err.data.code, "INVALID_TOKEN");
      return true;
    });
    bad.socket.close();
    const none = connectSocket(null);
    await assert.rejects(none.connected, (err: any) => err.message === "UNAUTHORIZED");
    none.socket.close();
  });

  it("message:new tới đúng 2 người (kể cả máy thứ 2 của người gửi), người ngoài không nhận; typing; message:read; presence", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);
    await makeMatch(a, b);
    await makeMatch(a, c); // c là match của a nhưng không ở trong hội thoại a–b
    const conv = await openConversation(a, b);

    const sa = connectSocket(a.accessToken);
    const sa2 = connectSocket(a.accessToken); // máy thứ 2 của A
    const sc = connectSocket(c.accessToken);
    await Promise.all([sa.connected, sa2.connected, sc.connected]);
    await sleep(100);

    // B online sau: A (đang match) và C (không liên quan tới B) → chỉ A nhận presence
    const sb = connectSocket(b.accessToken);
    await sb.connected;
    const online = await waitFor(() => sa.events.find((e) => e.event === "presence" && e.payload.userId === b.id), 3000, "presence online của B");
    assert.equal(online.payload.online, true);
    assert.ok(!sc.events.some((e) => e.event === "presence" && e.payload.userId === b.id), "C không nhận presence của B");
    assert.equal((await a.client.get("/conversations")).body.items[0].isOnline, true);

    // Gửi tin qua REST → socket
    const sent = await a.client.post(`/conversations/${conv.id}/messages`, { content: "hello realtime" });
    assert.equal(sent.status, 201);
    const gotB = await waitFor(() => sb.events.find((e) => e.event === "message:new"), 3000, "B nhận message:new");
    assert.equal(gotB.payload.id, sent.body.id);
    assert.equal(gotB.payload.content, "hello realtime");
    await waitFor(() => sa2.events.find((e) => e.event === "message:new"), 3000, "máy 2 của A nhận message:new");
    await sleep(150);
    assert.ok(!sc.events.some((e) => e.event === "message:new"), "C không được nhận tin của hội thoại a–b");

    // Typing: B gõ → A nhận, C không
    sb.socket.emit("typing:start", { conversationId: conv.id });
    const typing = await waitFor(() => sa.events.find((e) => e.event === "typing"), 3000, "A nhận typing");
    assert.deepEqual(typing.payload, { conversationId: conv.id, userId: b.id, isTyping: true });
    sb.socket.emit("typing:stop", { conversationId: conv.id });
    await waitFor(() => sa.events.find((e) => e.event === "typing" && e.payload.isTyping === false), 3000, "typing stop");
    sc.socket.emit("typing:start", { conversationId: conv.id }); // C không phải thành viên → bị bỏ qua
    await sleep(150);
    assert.ok(!sb.events.some((e) => e.event === "typing"));

    // Seen: B đọc → A nhận message:read
    const read = await b.client.post(`/conversations/${conv.id}/read`);
    assert.equal(read.body.markedCount, 1);
    const seen = await waitFor(() => sa.events.find((e) => e.event === "message:read"), 3000, "A nhận message:read");
    assert.equal(seen.payload.conversationId, conv.id);
    assert.equal(seen.payload.readerId, b.id);
    assert.equal(seen.payload.count, 1);

    // B ngắt kết nối → A nhận presence offline, lastActiveAt được ghi
    sb.socket.close();
    const offline = await waitFor(
      () => sa.events.find((e) => e.event === "presence" && e.payload.userId === b.id && e.payload.online === false),
      3000,
      "presence offline của B",
    );
    assert.ok(offline.payload.lastActiveAt);
    const list = await a.client.get("/conversations");
    assert.equal(list.body.items[0].isOnline, false);
    assert.ok(list.body.items[0].lastActiveAt);

    // A còn 2 kết nối: đóng 1 chưa offline, đóng cả 2 mới offline
    const sbAgain = connectSocket(b.accessToken);
    await sbAgain.connected;
    await sleep(100);
    sa2.socket.close();
    await sleep(200);
    assert.ok(!sbAgain.events.some((e) => e.event === "presence" && e.payload.userId === a.id && !e.payload.online), "A vẫn online khi còn 1 máy");
    sa.socket.close();
    await waitFor(() => sbAgain.events.find((e) => e.event === "presence" && e.payload.userId === a.id && !e.payload.online), 3000, "A offline");
    sbAgain.socket.close();
    sc.socket.close();
  });

  it("người nhận offline thì tin vẫn lưu và không có lỗi (đường push)", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await makeMatch(a, b);
    const conv = await openConversation(a, b);
    assert.equal((await b.client.post("/me/devices", { token: "fake-fcm-token-" + b.id })).status, 204);
    const res = await a.client.post(`/conversations/${conv.id}/messages`, { content: "offline push" });
    assert.equal(res.status, 201);
    await sleep(300);
    assert.equal((await b.client.get(`/conversations/${conv.id}/messages`)).body.items[0].content, "offline push");
  });
});
