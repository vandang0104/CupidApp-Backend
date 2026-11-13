// Vuốt, match, hủy match, chặn, xem hồ sơ người khác.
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

describe("Vuốt và match", () => {
  it("A thích B: chưa match; B thích A: match, đúng 1 dòng, 2 thông báo NEW_MATCH", async () => {
    const a = await registerUser(server.url, { gender: "FEMALE" });
    const b = await registerUser(server.url, { gender: "MALE" });

    const first = await a.client.post("/swipes", { targetId: b.id, action: "LIKE" });
    assert.equal(first.status, 201);
    assert.deepEqual(first.body, { matched: false, match: null });

    const second = await b.client.post("/swipes", { targetId: a.id, action: "LIKE" });
    assert.equal(second.status, 201);
    assert.equal(second.body.matched, true);
    assert.equal(second.body.match.user.id, a.id);
    assert.equal(second.body.match.user.displayName, a.displayName);

    const matches = await prisma.match.findMany({ where: { OR: [{ userAId: a.id }, { userBId: a.id }] } });
    assert.equal(matches.length, 1);
    assert.ok(matches[0].userAId < matches[0].userBId, "userAId < userBId");
    const notis = await prisma.notification.findMany({ where: { userId: { in: [a.id, b.id] }, type: "NEW_MATCH" } });
    assert.equal(notis.length, 2);

    // Cả hai thấy nhau ở danh sách match, kèm matchId trong hồ sơ người kia
    const listA = await a.client.get("/matches");
    assert.equal(listA.body.items.length, 1);
    assert.equal(listA.body.items[0].user.id, b.id);
    assert.equal(listA.body.items[0].conversationId, null);
    const profile = await a.client.get(`/users/${b.id}`);
    assert.equal(profile.body.matchId, second.body.match.id);
    assert.equal(profile.body.mySwipe, "LIKE");
    assert.ok(profile.body.username);
  });

  it("PASS không bao giờ match; vuốt trùng 409; tự vuốt 400; người lạ 404; chưa xong hồ sơ 409", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const raw = await registerUser(server.url, { onboard: false });

    assert.equal((await a.client.post("/swipes", { targetId: b.id, action: "PASS" })).body.matched, false);
    const back = await b.client.post("/swipes", { targetId: a.id, action: "LIKE" });
    assert.equal(back.body.matched, false);

    expectError(await a.client.post("/swipes", { targetId: b.id, action: "LIKE" }), 409, "ALREADY_SWIPED");
    expectError(await a.client.post("/swipes", { targetId: a.id, action: "LIKE" }), 400, "CANNOT_SWIPE_SELF");
    expectError(await a.client.post("/swipes", { targetId: "00000000-0000-0000-0000-000000000000", action: "LIKE" }), 404, "USER_NOT_FOUND");
    expectError(await a.client.post("/swipes", { targetId: raw.id, action: "LIKE" }), 404, "USER_NOT_FOUND");
    expectError(await raw.client.post("/swipes", { targetId: a.id, action: "LIKE" }), 409, "PROFILE_INCOMPLETE");
    expectError(await a.client.post("/swipes", { targetId: b.id, action: "SUPER_LIKE" }), 400, "VALIDATION_ERROR");
  });

  it("hai người thích nhau CÙNG LÚC → đúng 1 match, đúng 1 người nhận matched: true", async () => {
    for (let round = 0; round < 3; round++) {
      const a = await registerUser(server.url);
      const b = await registerUser(server.url);
      const [ra, rb] = await Promise.all([
        a.client.post("/swipes", { targetId: b.id, action: "LIKE" }),
        b.client.post("/swipes", { targetId: a.id, action: "LIKE" }),
      ]);
      assert.equal(ra.status, 201);
      assert.equal(rb.status, 201);
      assert.equal([ra.body.matched, rb.body.matched].filter(Boolean).length, 1, "đúng 1 người thấy matched");
      const count = await prisma.match.count({ where: { OR: [{ userAId: a.id }, { userBId: a.id }] } });
      assert.equal(count, 1);
      assert.equal((await a.client.get("/matches")).body.items.length, 1);
    }
  });

  it("lịch sử vuốt: lọc theo action, phân trang", async () => {
    const a = await registerUser(server.url);
    const targets = await Promise.all([1, 2, 3].map(() => registerUser(server.url)));
    await a.client.post("/swipes", { targetId: targets[0].id, action: "LIKE" });
    await a.client.post("/swipes", { targetId: targets[1].id, action: "PASS" });
    await a.client.post("/swipes", { targetId: targets[2].id, action: "LIKE" });

    const all = await a.client.get("/swipes/history?limit=2");
    assert.equal(all.body.items.length, 2);
    assert.equal(all.body.hasMore, true);
    assert.equal(all.body.items[0].user.id, targets[2].id, "mới nhất trước");
    const likes = await a.client.get("/swipes/history?action=LIKE");
    assert.deepEqual(likes.body.items.map((i: any) => i.action), ["LIKE", "LIKE"]);
    const page2 = await a.client.get("/swipes/history?limit=2&offset=2");
    assert.equal(page2.body.items.length, 1);
    assert.equal(page2.body.hasMore, false);
  });
});

describe("Hủy match và chặn", () => {
  it("unmatch: biến khỏi danh sách của cả hai, hủy lần 2 → 404, người ngoài không hủy được", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);
    const matchId = await makeMatch(a, b);

    expectError(await c.client.delete(`/matches/${matchId}`), 404, "MATCH_NOT_FOUND");
    assert.equal((await a.client.delete(`/matches/${matchId}`)).status, 204);
    expectError(await a.client.delete(`/matches/${matchId}`), 404, "MATCH_NOT_FOUND");
    assert.equal((await b.client.get("/matches")).body.items.length, 0);
    assert.equal((await a.client.get(`/users/${b.id}`)).body.matchId, null);
    // Không vuốt lại nhau được (swipe vẫn còn)
    expectError(await a.client.post("/swipes", { targetId: b.id, action: "LIKE" }), 409, "ALREADY_SWIPED");
  });

  it("chặn: tự hủy match, hồ sơ 404 cả hai chiều, không hiện ở Khám phá; bỏ chặn không tự match lại", async () => {
    const spot = { latitude: 30 + Math.random(), longitude: 40 + Math.random() };
    const a = await registerUser(server.url, { gender: "FEMALE", location: spot });
    const b = await registerUser(server.url, { gender: "MALE", location: spot });
    const c = await registerUser(server.url, { gender: "MALE", location: spot });
    await makeMatch(a, b);

    expectError(await a.client.post("/blocks", { userId: a.id }), 400, "CANNOT_BLOCK_SELF");
    expectError(await a.client.post("/blocks", { userId: "00000000-0000-0000-0000-000000000000" }), 404, "USER_NOT_FOUND");
    assert.equal((await a.client.post("/blocks", { userId: b.id })).status, 204);
    assert.equal((await a.client.post("/blocks", { userId: b.id })).status, 204, "chặn lại vẫn 204");
    assert.equal((await a.client.post("/blocks", { userId: c.id })).status, 204);

    assert.equal((await a.client.get("/matches")).body.items.length, 0);
    assert.equal((await b.client.get("/matches")).body.items.length, 0);
    expectError(await a.client.get(`/users/${b.id}`), 404, "USER_NOT_FOUND");
    expectError(await b.client.get(`/users/${a.id}`), 404, "USER_NOT_FOUND");
    expectError(await c.client.post("/swipes", { targetId: a.id, action: "LIKE" }), 404, "USER_NOT_FOUND");
    const discoverC = await c.client.get("/discover?limit=30");
    assert.ok(!discoverC.body.items.some((i: any) => i.id === a.id), "người bị chặn không thấy người chặn");

    const blocks = await a.client.get("/blocks");
    assert.deepEqual(blocks.body.items.map((i: any) => i.user.id).sort(), [b.id, c.id].sort());
    assert.ok(!(await a.client.get("/swipes/history")).body.items.some((i: any) => i.user.id === b.id), "lịch sử ẩn người đã chặn");

    assert.equal((await a.client.delete(`/blocks/${b.id}`)).status, 204);
    expectError(await a.client.delete(`/blocks/${b.id}`), 404, "BLOCK_NOT_FOUND");
    assert.equal((await a.client.get(`/users/${b.id}`)).status, 200);
    assert.equal((await a.client.get("/matches")).body.items.length, 0, "bỏ chặn không tự match lại");
  });
});
