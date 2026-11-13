// Bài viết: đăng (chữ / ảnh), bảng tin theo phạm vi, bài của một người, xóa, bình luận, cảm xúc, thông báo, quyền.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanup, disconnect, expectError, makeMatch, registerUser, startServer, type TestServer, type TestUser } from "./helpers.js";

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
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function post(u: TestUser, content?: string, images = 0) {
  const fd = new FormData();
  if (content !== undefined) fd.append("content", content);
  for (let i = 0; i < images; i++) fd.append("images", new Blob([PNG], { type: "image/png" }), `p${i}.png`);
  return u.client.post("/posts", fd);
}

async function befriend(a: TestUser, b: TestUser) {
  const r = await a.client.post("/friends/requests", { userId: b.id });
  assert.equal(r.status, 201);
  assert.equal((await b.client.post(`/friends/requests/${r.body.id}/accept`)).status, 200);
}

describe("Đăng bài", () => {
  it("chỉ chữ → 201; rỗng → 400 EMPTY_POST; quá dài 400; sai loại file 400", async () => {
    const a = await registerUser(server.url, { name: "Tác Giả" });
    const res = await post(a, "  Bài đầu tiên 🎉  ");
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.content, "Bài đầu tiên 🎉");
    assert.equal(res.body.author.id, a.id);
    assert.deepEqual(res.body.images, []);
    assert.equal(res.body.reactionCount, 0);
    assert.equal(res.body.myReaction, null);
    assert.equal(res.body.commentCount, 0);

    expectError(await post(a), 400, "EMPTY_POST");
    expectError(await post(a, "   "), 400, "EMPTY_POST");
    expectError(await post(a, "x".repeat(2001)), 400, "VALIDATION_ERROR");
    const bad = new FormData();
    bad.append("images", new Blob(["x"], { type: "text/plain" }), "x.txt");
    expectError(await a.client.post("/posts", bad), 400, "INVALID_FILE_TYPE");
    expectError(await post(a, "5 ảnh", 5), 400, "TOO_MANY_FILES");

    const got = await a.client.get(`/posts/${res.body.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.id, res.body.id);
    expectError(await a.client.get(`/posts/${NIL}`), 404, "POST_NOT_FOUND");
  });

  it("có ảnh: tải thật lên Cloudinary nếu cấu hình, xóa bài thì xóa ảnh", { skip: !process.env.CLOUDINARY_URL && "không có CLOUDINARY_URL" }, async () => {
    const a = await registerUser(server.url);
    const res = await post(a, undefined, 2);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.content, null);
    assert.equal(res.body.images.length, 2);
    assert.deepEqual(res.body.images.map((i: any) => i.position), [0, 1]);
    assert.match(res.body.images[0].url, /^https:\/\/res\.cloudinary\.com\//);
    assert.equal((await a.client.delete(`/posts/${res.body.id}`)).status, 204);
  });
});

describe("Bảng tin và quyền xem", () => {
  it("feed = bài của tôi + bạn bè + match; không có bài người lạ / người chặn; con trỏ không trùng không sót", async () => {
    const me = await registerUser(server.url);
    const friend = await registerUser(server.url);
    const match = await registerUser(server.url);
    const stranger = await registerUser(server.url);
    const blocker = await registerUser(server.url);
    await befriend(me, friend);
    await makeMatch(me, match);
    await befriend(me, blocker);

    const ids: string[] = [];
    for (const [who, text] of [
      [me, "của tôi"],
      [friend, "của bạn"],
      [match, "của match"],
      [stranger, "của người lạ"],
      [blocker, "của người sẽ chặn"],
    ] as const) {
      const r = await post(who, text);
      assert.equal(r.status, 201);
      ids.push(r.body.id);
    }
    for (let i = 0; i < 4; i++) ids.push((await post(me, `thêm ${i}`)).body.id);
    assert.equal((await blocker.client.post("/blocks", { userId: me.id })).status, 204);

    const all: string[] = [];
    let before: string | undefined;
    for (;;) {
      const res = await me.client.get(`/feed?limit=3${before ? `&before=${before}` : ""}`);
      assert.equal(res.status, 200);
      all.push(...res.body.items.map((p: any) => p.id));
      if (!res.body.hasMore) break;
      before = res.body.nextCursor;
    }
    const expected = [ids[0], ids[1], ids[2], ...ids.slice(5)];
    assert.equal(all.length, expected.length, "đủ bài, không trùng");
    assert.equal(new Set(all).size, all.length);
    assert.deepEqual([...all].sort(), [...expected].sort());
    assert.equal(all[0], ids[ids.length - 1], "mới nhất trước");
    assert.ok(!all.includes(ids[3]) && !all.includes(ids[4]));
    expectError(await me.client.get(`/feed?before=${NIL}`), 400, "INVALID_CURSOR");

    // Bài của một người
    const mine = await friend.client.get(`/users/${me.id}/posts?limit=10`);
    assert.equal(mine.body.items.length, 5);
    expectError(await me.client.get(`/users/${blocker.id}/posts`), 404, "USER_NOT_FOUND");
    expectError(await me.client.get(`/posts/${ids[4]}`), 404, "POST_NOT_FOUND");
    expectError(await me.client.post(`/posts/${ids[4]}/comments`, { content: "?" }), 404, "POST_NOT_FOUND");
    expectError(await me.client.put(`/posts/${ids[4]}/reaction`, { type: "LIKE" }), 404, "POST_NOT_FOUND");
    // Người lạ vẫn xem được bài rời (không chặn), chỉ không có trong feed
    assert.equal((await stranger.client.get(`/posts/${ids[0]}`)).status, 200);
  });

  it("chỉ tác giả xóa được bài", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const p = await post(a, "của a");
    expectError(await b.client.delete(`/posts/${p.body.id}`), 403, "FORBIDDEN");
    expectError(await a.client.delete(`/posts/${NIL}`), 404, "POST_NOT_FOUND");
    assert.equal((await a.client.delete(`/posts/${p.body.id}`)).status, 204);
    expectError(await a.client.delete(`/posts/${p.body.id}`), 404, "POST_NOT_FOUND");
  });
});

describe("Bình luận và cảm xúc", () => {
  it("bình luận: thêm, liệt kê cũ trước, xóa bởi tác giả bình luận hoặc chủ bài; thông báo cho chủ bài, không tự báo", async () => {
    const owner = await registerUser(server.url, { name: "Chủ Bài" });
    const b = await registerUser(server.url, { name: "Bạn B" });
    const c = await registerUser(server.url);
    const p = await post(owner, "bài có bình luận");

    expectError(await b.client.post(`/posts/${p.body.id}/comments`, { content: "" }), 400, "VALIDATION_ERROR");
    const c1 = await b.client.post(`/posts/${p.body.id}/comments`, { content: "Đẹp quá" });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.author.displayName, "Bạn B");
    const c2 = await owner.client.post(`/posts/${p.body.id}/comments`, { content: "Cảm ơn" });
    const c3 = await c.client.post(`/posts/${p.body.id}/comments`, { content: "Hay" });

    const list = await owner.client.get(`/posts/${p.body.id}/comments?limit=2`);
    assert.deepEqual(list.body.items.map((x: any) => x.id), [c1.body.id, c2.body.id]);
    assert.equal(list.body.hasMore, true);
    assert.equal((await owner.client.get(`/posts/${p.body.id}`)).body.commentCount, 3);

    const noti = await owner.client.get("/notifications");
    const commentNotis = noti.body.items.filter((n: any) => n.type === "POST_COMMENT");
    assert.equal(commentNotis.length, 2, "2 bình luận của người khác, không tính của chính mình");
    assert.equal(commentNotis[0].data.postId, p.body.id);
    assert.ok(commentNotis.some((n: any) => n.data.commentId === c3.body.id));

    expectError(await c.client.delete(`/comments/${c1.body.id}`), 403, "FORBIDDEN");
    assert.equal((await b.client.delete(`/comments/${c1.body.id}`)).status, 204, "tác giả bình luận xóa");
    assert.equal((await owner.client.delete(`/comments/${c3.body.id}`)).status, 204, "chủ bài xóa bình luận người khác");
    expectError(await owner.client.delete(`/comments/${c3.body.id}`), 404, "COMMENT_NOT_FOUND");
    assert.equal((await owner.client.get(`/posts/${p.body.id}`)).body.commentCount, 1);
  });

  it("cảm xúc: mỗi người 1 cái, đổi loại, bỏ; đếm theo loại; thông báo chỉ lần đầu", async () => {
    const owner = await registerUser(server.url);
    const b = await registerUser(server.url);
    const c = await registerUser(server.url);
    const p = await post(owner, "bài có cảm xúc");
    const url = `/posts/${p.body.id}/reaction`;

    expectError(await b.client.put(url, { type: "DISLIKE" }), 400, "VALIDATION_ERROR");
    let r = await b.client.put(url, { type: "LOVE" });
    assert.equal(r.status, 200);
    assert.equal(r.body.myReaction, "LOVE");
    assert.equal(r.body.reactions.LOVE, 1);
    assert.equal(r.body.reactionCount, 1);

    r = await b.client.put(url, { type: "HAHA" });
    assert.equal(r.body.myReaction, "HAHA");
    assert.deepEqual([r.body.reactions.LOVE, r.body.reactions.HAHA, r.body.reactionCount], [0, 1, 1], "đổi, không cộng dồn");
    await c.client.put(url, { type: "HAHA" });
    await owner.client.put(url, { type: "LIKE" });

    const view = await c.client.get(`/posts/${p.body.id}`);
    assert.equal(view.body.reactionCount, 3);
    assert.equal(view.body.reactions.HAHA, 2);
    assert.equal(view.body.myReaction, "HAHA");
    const ownerView = await owner.client.get(`/posts/${p.body.id}`);
    assert.equal(ownerView.body.myReaction, "LIKE");

    const notis = (await owner.client.get("/notifications")).body.items.filter((n: any) => n.type === "POST_REACTION");
    assert.equal(notis.length, 2, "b (1 lần dù đổi) + c, không tính chính chủ");

    r = await b.client.delete(url);
    assert.equal(r.status, 200);
    assert.equal(r.body.myReaction, null);
    assert.equal(r.body.reactionCount, 2);
    assert.equal((await b.client.delete(url)).body.reactionCount, 2, "bỏ lần 2 không lỗi");
    assert.equal((await b.client.get("/feed")).status, 200);
  });
});
