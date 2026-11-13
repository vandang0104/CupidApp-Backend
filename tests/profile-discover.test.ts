// Hồ sơ, sở thích, vị trí, bộ lọc, danh mục, Khám phá.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanup, disconnect, expectError, registerUser, someInterestIds, startServer, type TestServer } from "./helpers.js";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

describe("Hồ sơ của tôi", () => {
  it("PATCH /me từng bước onboarding, tự tạo bộ lọc mặc định", async () => {
    const u = await registerUser(server.url, { onboard: false });
    let me = await u.client.get("/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.onboardingCompleted, false);
    assert.equal(me.body.age, null);
    expectError(await u.client.get("/me/preferences"), 409, "PROFILE_INCOMPLETE");
    expectError(await u.client.get("/discover"), 409, "PROFILE_INCOMPLETE");

    expectError(await u.client.patch("/me", { birthDate: "2015-01-01" }), 400, "VALIDATION_ERROR"); // dưới 18
    expectError(await u.client.patch("/me", { heightCm: 120 }), 400, "VALIDATION_ERROR");
    expectError(await u.client.patch("/me", { cityId: 999999 }), 400, "CITY_NOT_FOUND");

    me = await u.client.patch("/me", { birthDate: "2000-03-15", gender: "MALE", heightCm: 175, bio: " xin chào " });
    assert.equal(me.status, 200);
    assert.equal(me.body.onboardingCompleted, true);
    assert.equal(me.body.heightCm, 175);
    assert.equal(me.body.bio, "xin chào");
    assert.ok(me.body.age >= 26);

    const pref = await u.client.get("/me/preferences");
    assert.equal(pref.status, 200);
    assert.deepEqual(pref.body.interestedIn, ["FEMALE"]);
    assert.equal(pref.body.maxDistanceKm, 15);
    assert.equal(pref.body.minAge, me.body.age - 5);
    assert.equal(pref.body.maxAge, Math.min(60, me.body.age + 5));

    // Thành phố từ danh mục
    const cities = await u.client.get("/cities?q=Hồ Chí");
    assert.equal(cities.status, 200);
    assert.equal(cities.body[0].name, "TP. Hồ Chí Minh");
    me = await u.client.patch("/me", { cityId: cities.body[0].id, heightCm: null });
    assert.equal(me.body.city.name, "TP. Hồ Chí Minh");
    assert.equal(me.body.heightCm, null);
  });

  it("username: đổi được, trùng thì 409, sai định dạng 400", async () => {
    const a = await registerUser(server.url);
    const b = await registerUser(server.url);
    const name = `e2e_user_${Date.now() % 1_000_000}`;
    assert.equal((await a.client.patch("/me", { username: name.toUpperCase() })).body.username, name);
    expectError(await b.client.patch("/me", { username: name }), 409, "USERNAME_TAKEN");
    expectError(await b.client.patch("/me", { username: "có dấu" }), 400, "VALIDATION_ERROR");
  });

  it("sở thích: tối đa 5, id lạ 400, trùng 400; danh mục có 75 mục", async () => {
    const u = await registerUser(server.url);
    const all = await u.client.get("/interests?limit=100");
    assert.equal(all.body.length, 75);
    const ids = all.body.slice(0, 6).map((i: any) => i.id);
    expectError(await u.client.put("/me/interests", { interestIds: ids }), 400, "VALIDATION_ERROR");
    expectError(await u.client.put("/me/interests", { interestIds: [ids[0], ids[0]] }), 400, "VALIDATION_ERROR");
    expectError(await u.client.put("/me/interests", { interestIds: [999999] }), 400, "INTEREST_NOT_FOUND");
    const ok = await u.client.put("/me/interests", { interestIds: ids.slice(0, 3) });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.interests.map((i: any) => i.id).sort(), ids.slice(0, 3).sort());

    const search = await u.client.get("/interests?q=%23" + encodeURIComponent(all.body[0].name.slice(0, 4)));
    assert.ok(search.body.length >= 1);
  });

  it("vị trí: lưu và trả lại ở /me; sai toạ độ 400", async () => {
    const u = await registerUser(server.url);
    expectError(await u.client.put("/me/location", { latitude: 100, longitude: 0 }), 400, "VALIDATION_ERROR");
    assert.equal((await u.client.put("/me/location", { latitude: 10.87, longitude: 106.8031 })).status, 204);
    const me = await u.client.get("/me");
    assert.deepEqual(me.body.location, { latitude: 10.87, longitude: 106.8031 });
  });

  it("bộ lọc: PUT đủ trường, kiểm tra min ≤ max, chiều cao 140–200", async () => {
    const u = await registerUser(server.url);
    const ids = await someInterestIds(u.client, 2);
    const base = { minAge: 20, maxAge: 30, minHeightCm: null, maxHeightCm: null, maxDistanceKm: 20, interestedIn: ["MALE", "OTHER"], interestIds: ids };
    const ok = await u.client.put("/me/preferences", base);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.interests.map((i: any) => i.id).sort(), ids.sort());
    expectError(await u.client.put("/me/preferences", { ...base, minAge: 35 }), 400, "VALIDATION_ERROR");
    expectError(await u.client.put("/me/preferences", { ...base, minHeightCm: 180, maxHeightCm: 150 }), 400, "VALIDATION_ERROR");
    expectError(await u.client.put("/me/preferences", { ...base, maxHeightCm: 210 }), 400, "VALIDATION_ERROR");
    expectError(await u.client.put("/me/preferences", { ...base, interestedIn: [] }), 400, "VALIDATION_ERROR");
  });

  it("ảnh: thiếu file 400; file sai loại 400", async () => {
    const u = await registerUser(server.url);
    expectError(await u.client.post("/me/photos", new FormData()), 400, "FILE_REQUIRED");
    const fd = new FormData();
    fd.append("photo", new Blob(["hello"], { type: "text/plain" }), "a.txt");
    expectError(await u.client.post("/me/photos", fd), 400, "INVALID_FILE_TYPE");
    expectError(await u.client.delete("/me/photos/00000000-0000-0000-0000-000000000000"), 404, "PHOTO_NOT_FOUND");
  });
});

describe("Khám phá", () => {
  // Toạ độ gần UIT; mỗi test dùng vị trí riêng rất xa người khác để không lẫn với dữ liệu của test khác.
  const base = { latitude: -45.5 + Math.random(), longitude: 170.1 + Math.random() };
  const near = (km: number) => ({ latitude: base.latitude + km / 111.32, longitude: base.longitude });

  it("lọc giới tính, tuổi, khoảng cách, chiều cao, sở thích; sắp theo điểm; không hiện người đã vuốt", async () => {
    const me = await registerUser(server.url, { gender: "FEMALE", birthDate: "2002-01-01", location: base });
    const ids = await someInterestIds(me.client, 4);
    await me.client.put("/me/interests", { interestIds: ids.slice(0, 2) });

    const m1 = await registerUser(server.url, { gender: "MALE", birthDate: "2001-06-01", location: near(2), heightCm: 170, interestIds: ids.slice(0, 2) });
    const m2 = await registerUser(server.url, { gender: "MALE", birthDate: "2003-06-01", location: near(10), heightCm: 185, interestIds: [ids[3]] });
    const far = await registerUser(server.url, { gender: "MALE", birthDate: "2001-06-01", location: near(40) });
    const old = await registerUser(server.url, { gender: "MALE", birthDate: "1980-06-01", location: near(1) });
    const female = await registerUser(server.url, { gender: "FEMALE", birthDate: "2002-06-01", location: near(1) });
    const noHeight = await registerUser(server.url, { gender: "MALE", birthDate: "2002-06-01", location: near(3) });
    const incomplete = await registerUser(server.url, { onboard: false });

    await me.client.put("/me/preferences", { minAge: 18, maxAge: 30, minHeightCm: null, maxHeightCm: null, maxDistanceKm: 15, interestedIn: ["MALE"], interestIds: [] });
    let res = await me.client.get("/discover?limit=10");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.preferences, { minAge: 18, maxAge: 30, maxDistanceKm: 15 });
    const got = res.body.items.map((i: any) => i.id);
    assert.ok(got.includes(m1.id) && got.includes(m2.id) && got.includes(noHeight.id));
    for (const hidden of [far, old, female, incomplete, me]) assert.ok(!got.includes(hidden.id), "không được hiện " + hidden.displayName);
    // m1 chung 2 sở thích, gần hơn → điểm cao hơn, đứng trước
    assert.equal(res.body.items[0].id, m1.id);
    assert.ok(res.body.items[0].compatibility > res.body.items.find((i: any) => i.id === m2.id).compatibility);
    assert.ok(Math.abs(res.body.items[0].distanceKm - 2) < 0.3);
    assert.equal(res.body.items[0].interests.filter((i: any) => i.isCommon).length, 2);

    // Lọc chiều cao: người chưa nhập chiều cao biến mất
    await me.client.put("/me/preferences", { minAge: 18, maxAge: 30, minHeightCm: 160, maxHeightCm: 200, maxDistanceKm: 15, interestedIn: ["MALE"], interestIds: [] });
    res = await me.client.get("/discover");
    const withHeight = res.body.items.map((i: any) => i.id);
    assert.ok(withHeight.includes(m1.id) && withHeight.includes(m2.id) && !withHeight.includes(noHeight.id));

    // Lọc sở thích: chỉ người có ít nhất 1 sở thích trong bộ lọc
    await me.client.put("/me/preferences", { minAge: 18, maxAge: 30, minHeightCm: null, maxHeightCm: null, maxDistanceKm: 15, interestedIn: ["MALE"], interestIds: [ids[3]] });
    res = await me.client.get("/discover");
    assert.deepEqual(res.body.items.map((i: any) => i.id), [m2.id]);

    // Đã vuốt thì không hiện lại
    await me.client.put("/me/preferences", { minAge: 18, maxAge: 30, minHeightCm: null, maxHeightCm: null, maxDistanceKm: 15, interestedIn: ["MALE"], interestIds: [] });
    assert.equal((await me.client.post("/swipes", { targetId: m1.id, action: "PASS" })).status, 201);
    res = await me.client.get("/discover");
    assert.ok(!res.body.items.map((i: any) => i.id).includes(m1.id));

    // Phân trang
    res = await me.client.get("/discover?limit=1&offset=0");
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.hasMore, true);
  });

  it("ứng viên không có vị trí: ẩn khi tôi có vị trí, hiện khi tôi cũng không có", async () => {
    const spot = { latitude: 60 + Math.random(), longitude: -150 + Math.random() };
    const me = await registerUser(server.url, { gender: "MALE", birthDate: "2000-01-01", location: spot });
    const ghost = await registerUser(server.url, { gender: "FEMALE", birthDate: "2000-06-01", location: null });
    const visible = await registerUser(server.url, { gender: "FEMALE", birthDate: "2000-06-01", location: { latitude: spot.latitude + 0.01, longitude: spot.longitude } });

    let ids = (await me.client.get("/discover?limit=30")).body.items.map((i: any) => i.id);
    assert.ok(ids.includes(visible.id));
    assert.ok(!ids.includes(ghost.id), "người không có vị trí phải ẩn khi tôi có vị trí");

    const blind = await registerUser(server.url, { gender: "MALE", birthDate: "2000-01-01", location: null });
    const res = await blind.client.get("/discover?limit=30");
    ids = res.body.items.map((i: any) => i.id);
    assert.ok(ids.includes(ghost.id), "cả hai không có vị trí thì vẫn hiện");
    assert.equal(res.body.items.find((i: any) => i.id === ghost.id).distanceKm, null);
  });
});
