// Auth: đăng ký 3 bước, đăng nhập, refresh xoay vòng, đăng xuất, đổi / quên mật khẩu, các lỗi 400 / 401 / 409.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  Client,
  PASSWORD,
  cleanup,
  disconnect,
  expectError,
  nextEmail,
  prisma,
  registerUser,
  startServer,
  type TestServer,
} from "./helpers.js";

let server: TestServer;
let anon: Client;

before(async () => {
  server = await startServer();
  anon = new Client(server.url);
});
after(async () => {
  await cleanup();
  await server.close();
  await disconnect();
});

describe("Đăng ký 3 bước", () => {
  it("email → OTP → tài khoản, trả token và onboardingCompleted = false", async () => {
    const email = nextEmail();
    const otp = await anon.post("/auth/register/otp", { email });
    assert.equal(otp.status, 200);
    assert.equal(otp.body.expiresIn, 300);
    assert.match(otp.body.devCode, /^\d{6}$/);

    const wrong = await anon.post("/auth/register/verify", { email, code: "000000" });
    if (wrong.status !== 400) throw new Error(JSON.stringify(wrong.body));
    expectError(wrong, 400, "OTP_INVALID");
    assert.equal(wrong.body.error.details.attemptsLeft, 4);

    const verify = await anon.post("/auth/register/verify", { email, code: otp.body.devCode });
    assert.equal(verify.status, 200);
    assert.ok(verify.body.token);

    const weak = await anon.post("/auth/register", { registrationToken: verify.body.token, fullName: "A", password: "abc" });
    expectError(weak, 400, "VALIDATION_ERROR");
    assert.ok(weak.body.error.details.some((d: any) => d.field === "password"));

    const reg = await anon.post("/auth/register", { registrationToken: verify.body.token, fullName: "Test User", password: PASSWORD });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.email, email);
    assert.match(reg.body.user.username, /^cupid_\d{8}$/);
    assert.equal(reg.body.onboardingCompleted, false);
    assert.ok(reg.body.accessToken && reg.body.refreshToken);

    // Token tạm chỉ dùng được 1 lần
    const again = await anon.post("/auth/register", { registrationToken: verify.body.token, fullName: "X", password: PASSWORD });
    expectError(again, 400, "INVALID_TOKEN");
  });

  it("gửi OTP lại quá sớm → 429 OTP_TOO_SOON; email đã có → 409 EMAIL_TAKEN", async () => {
    const email = nextEmail();
    assert.equal((await anon.post("/auth/register/otp", { email })).status, 200);
    const soon = await anon.post("/auth/register/otp", { email });
    expectError(soon, 429, "OTP_TOO_SOON");
    assert.ok(soon.body.error.details.retryAfter > 0);

    const u = await registerUser(server.url);
    expectError(await anon.post("/auth/register/otp", { email: u.email }), 409, "EMAIL_TAKEN");
  });

  it("email sai định dạng → 400 VALIDATION_ERROR với details.field", async () => {
    const res = await anon.post("/auth/register/otp", { email: "khong-phai-email" });
    expectError(res, 400, "VALIDATION_ERROR");
    assert.equal(res.body.error.details[0].field, "email");
  });

  it("body không phải JSON → 400 INVALID_JSON", async () => {
    const res = await fetch(server.url + "/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{oops",
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "INVALID_JSON");
  });
});

describe("Đăng nhập và phiên", () => {
  it("đăng nhập đúng / sai; email không phân biệt hoa thường", async () => {
    const u = await registerUser(server.url);
    const ok = await anon.post("/auth/login", { email: u.email.toUpperCase(), password: PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.id, u.id);
    assert.equal(ok.body.onboardingCompleted, true);

    expectError(await anon.post("/auth/login", { email: u.email, password: "Sai12345" }), 401, "INVALID_CREDENTIALS");
    expectError(await anon.post("/auth/login", { email: "khong.co@test.cupid.dev", password: PASSWORD }), 401, "INVALID_CREDENTIALS");
  });

  it("refresh xoay vòng: token cũ bị thu hồi, token mới dùng được", async () => {
    const u = await registerUser(server.url);
    const r1 = await anon.post("/auth/refresh", { refreshToken: u.refreshToken });
    assert.equal(r1.status, 200);
    assert.ok(r1.body.accessToken && r1.body.refreshToken !== u.refreshToken);

    expectError(await anon.post("/auth/refresh", { refreshToken: u.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
    const me = await new Client(server.url, r1.body.accessToken).get("/me");
    assert.equal(me.status, 200);

    assert.equal((await anon.post("/auth/logout", { refreshToken: r1.body.refreshToken })).status, 204);
    expectError(await anon.post("/auth/refresh", { refreshToken: r1.body.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
  });

  it("401: thiếu token, token rác, token của tài khoản đã xóa", async () => {
    expectError(await anon.get("/me"), 401, "UNAUTHORIZED");
    expectError(await new Client(server.url, "abc.def.ghi").get("/me"), 401, "INVALID_TOKEN");

    const u = await registerUser(server.url);
    await prisma.user.delete({ where: { id: u.id } });
    expectError(await u.client.get("/me"), 401, "INVALID_TOKEN");
    expectError(await anon.post("/auth/refresh", { refreshToken: u.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
  });
});

describe("Mật khẩu", () => {
  it("đổi mật khẩu: sai mật khẩu cũ 400, trùng 400, thành công thì máy khác bị đăng xuất", async () => {
    const u = await registerUser(server.url);
    const other = await anon.post("/auth/login", { email: u.email, password: PASSWORD });
    assert.equal(other.status, 200);

    expectError(await u.client.post("/auth/password/change", { currentPassword: "Sai12345", newPassword: "Moi12345" }), 400, "WRONG_PASSWORD");
    expectError(await u.client.post("/auth/password/change", { currentPassword: PASSWORD, newPassword: PASSWORD }), 400, "SAME_PASSWORD");

    const changed = await u.client.post("/auth/password/change", { currentPassword: PASSWORD, newPassword: "Moi12345" });
    assert.equal(changed.status, 200);
    assert.ok(changed.body.accessToken && changed.body.refreshToken);
    // Máy kia: refresh token cũ hết hiệu lực
    expectError(await anon.post("/auth/refresh", { refreshToken: other.body.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
    assert.equal((await anon.post("/auth/login", { email: u.email, password: "Moi12345" })).status, 200);
  });

  it("quên mật khẩu: OTP → đặt lại → đăng nhập bằng mật khẩu mới; email lạ 404", async () => {
    const u = await registerUser(server.url);
    expectError(await anon.post("/auth/password/otp", { email: "la@test.cupid.dev" }), 404, "EMAIL_NOT_FOUND");

    const otp = await anon.post("/auth/password/otp", { email: u.email });
    assert.equal(otp.status, 200);
    const verify = await anon.post("/auth/password/verify", { email: u.email, code: otp.body.devCode });
    assert.equal(verify.status, 200);
    // Token của bước đăng ký không dùng được cho đặt lại mật khẩu và ngược lại
    expectError(await anon.post("/auth/register", { registrationToken: verify.body.token, fullName: "X", password: PASSWORD }), 401, "INVALID_TOKEN");

    assert.equal((await anon.post("/auth/password/reset", { resetToken: verify.body.token, newPassword: "Reset123" })).status, 204);
    expectError(await anon.post("/auth/refresh", { refreshToken: u.refreshToken }), 401, "INVALID_REFRESH_TOKEN");
    assert.equal((await anon.post("/auth/login", { email: u.email, password: "Reset123" })).status, 200);
  });
});
