// "Ai đã thích bạn" (GET /likes/received) và push NEW_LIKE khi thích mà chưa thành match.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  cleanup,
  disconnect,
  expectError,
  prisma,
  registerUser,
  sleep,
  startServer,
  waitFor,
  type TestServer,
  type TestUser,
} from "./helpers.js";

let server: TestServer;
// Gom mọi push sắp gửi (onPush chạy cả khi không có khóa Firebase). Import động: phải sau helpers (đặt env test).
const sent: { userIds: string[]; message: any }[] = [];
let stopPush: () => void = () => {};
before(async () => {
  server = await startServer();
  const { onPush } = await import("../src/lib/push.js");
  stopPush = onPush((userIds, message) => sent.push({ userIds, message }));
});
after(async () => {
  stopPush();
  await cleanup();
  await server.close();
  await disconnect();
});

const pushesTo = (userId: string, type: string) =>
  sent.filter((s) => s.userIds.includes(userId) && s.message.data?.type === type).map((s) => s.message);

const like = async (from: TestUser, to: TestUser, action: "LIKE" | "PASS" = "LIKE") => {
  const res = await from.client.post("/swipes", { targetId: to.id, action });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
};
const received = async (u: TestUser, query = "") => {
  const res = await u.client.get(`/likes/received${query}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { items: { likedAt: string; user: any }[]; hasMore: boolean; total: number };
};

describe("Ai đã thích bạn", () => {
  it("A thích B: B thấy A (total 1), A không thấy B; B thích lại → match, A biến khỏi danh sách", async () => {
    const a = await registerUser(server.url, { name: "Người Thích", gender: "MALE" });
    const b = await registerUser(server.url, { name: "Người Được Thích", gender: "FEMALE" });
    assert.deepEqual(await received(b), { items: [], hasMore: false, total: 0 });

    assert.deepEqual(await like(a, b), { matched: false, match: null });
    const listB = await received(b);
    assert.equal(listB.total, 1);
    assert.equal(listB.hasMore, false);
    assert.equal(listB.items.length, 1);
    assert.equal(listB.items[0].user.id, a.id);
    assert.equal(listB.items[0].user.displayName, "Người Thích");
    assert.equal(typeof listB.items[0].user.age, "number", "thẻ đủ như loadCards");
    assert.ok(Array.isArray(listB.items[0].user.photos));
    assert.ok(Array.isArray(listB.items[0].user.interests));
    assert.ok(!Number.isNaN(Date.parse(listB.items[0].likedAt)));
    assert.equal((await received(a)).total, 0, "người thích không thấy người được thích");

    // Push NEW_LIKE cho người được thích, dạng notification như push match
    const push = await waitFor(() => pushesTo(b.id, "NEW_LIKE")[0], 3000, "push NEW_LIKE");
    assert.deepEqual(push.notification, {
      title: "Có người vừa thích bạn 💘",
      body: "Người Thích đã thích bạn. Thích lại để match nhé!",
    });
    assert.deepEqual(push.data, { type: "NEW_LIKE", userId: a.id });
    assert.equal(push.android.notification.channelId, "cupid_default");

    // Chấp nhận = thích lại: thành match, không push NEW_LIKE cho A (A nhận NEW_MATCH)
    const back = await like(b, a);
    assert.equal(back.matched, true);
    assert.deepEqual(await received(b), { items: [], hasMore: false, total: 0 });
    await waitFor(() => pushesTo(a.id, "NEW_MATCH")[0], 3000, "push NEW_MATCH");
    await sleep(200);
    assert.equal(pushesTo(a.id, "NEW_LIKE").length, 0, "đã thành match thì không push NEW_LIKE");
    assert.equal(pushesTo(b.id, "NEW_LIKE").length, 1);
  });

  it("bỏ qua (PASS) → biến khỏi danh sách; đã bỏ qua người ta rồi thì họ thích mình cũng không push, không hiện", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    await like(a, b);
    assert.equal((await received(b)).total, 1);
    await like(b, a, "PASS");
    assert.deepEqual(await received(b), { items: [], hasMore: false, total: 0 });

    const c = await registerUser(server.url);
    const d = await registerUser(server.url);
    await like(c, d, "PASS");
    assert.deepEqual(await like(d, c), { matched: false, match: null });
    await sleep(200);
    assert.equal(pushesTo(c.id, "NEW_LIKE").length, 0, "C đã bỏ qua D: không báo C");
    assert.equal((await received(c)).total, 0);
  });

  it("chặn (2 chiều) và tài khoản bị khóa → không hiện, total không đếm", async () => {
    const me = await registerUser(server.url);
    const blockedByMe = await registerUser(server.url);
    const blocksMe = await registerUser(server.url);
    const locked = await registerUser(server.url);
    const ok = await registerUser(server.url);
    for (const u of [blockedByMe, blocksMe, locked, ok]) await like(u, me);
    assert.equal((await received(me)).total, 4);

    assert.equal((await me.client.post("/blocks", { userId: blockedByMe.id })).status, 204);
    assert.equal((await blocksMe.client.post("/blocks", { userId: me.id })).status, 204);
    await prisma.user.update({ where: { id: locked.id }, data: { lockedAt: new Date() } });

    const list = await received(me);
    assert.equal(list.total, 1);
    assert.deepEqual(
      list.items.map((i) => i.user.id),
      [ok.id],
    );
  });

  it("mới nhất trước, phân trang limit / offset, hasMore, total", async () => {
    const me = await registerUser(server.url);
    const likers: TestUser[] = [];
    for (let i = 0; i < 3; i++) {
      const u = await registerUser(server.url);
      await like(u, me);
      likers.push(u);
      await sleep(20);
    }
    const page1 = await received(me, "?limit=2");
    assert.equal(page1.total, 3);
    assert.equal(page1.hasMore, true);
    assert.deepEqual(
      page1.items.map((i) => i.user.id),
      [likers[2].id, likers[1].id],
    );
    assert.ok(page1.items[0].likedAt >= page1.items[1].likedAt);
    const page2 = await received(me, "?limit=2&offset=2");
    assert.equal(page2.total, 3);
    assert.equal(page2.hasMore, false);
    assert.deepEqual(
      page2.items.map((i) => i.user.id),
      [likers[0].id],
    );
  });

  it("lỗi: chưa đăng nhập 401, chưa xong hồ sơ 409, limit sai 400", async () => {
    const anon = await fetch(`${server.url}/api/v1/likes/received`);
    assert.equal(anon.status, 401);
    const fresh = await registerUser(server.url, { onboard: false });
    expectError(await fresh.client.get("/likes/received"), 409, "PROFILE_INCOMPLETE");
    const me = await registerUser(server.url);
    expectError(await me.client.get("/likes/received?limit=0"), 400, "VALIDATION_ERROR");
    expectError(await me.client.get("/likes/received?limit=51"), 400, "VALIDATION_ERROR");
    expectError(await me.client.get("/likes/received?offset=-1"), 400, "VALIDATION_ERROR");
  });
});
