// Bộ khung cho test end-to-end: bật server thật trên cổng ngẫu nhiên, gọi HTTP thật, dọn dữ liệu sau khi chạy.
//
// Chạy trên DATABASE TEST RIÊNG, không bao giờ là DB dev hay VPS: phải đặt TEST_DATABASE_URL, thiếu thì dừng ngay.
// Mỗi lần chạy tạo tài khoản với email `e2e-<mã chạy>-<n>@test.cupid.dev` và xóa hết ở cuối.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const testDb = process.env.TEST_DATABASE_URL;
if (!testDb || !/test/i.test(testDb)) {
  console.error("Thiếu TEST_DATABASE_URL (tên database phải chứa chữ test). Xem docs/giao-trinh/10-test.md.");
  process.exit(1);
}
// Đặt TRƯỚC khi import app: src/config/env.ts đọc process.env lúc import (dotenv không ghi đè biến đã có).
process.env.DATABASE_URL = testDb;
process.env.NODE_ENV = "test";
process.env.OTP_DEBUG = "true"; // lấy mã OTP từ response thay vì email
process.env.SMTP_HOST = ""; // không bao giờ gửi email thật khi test
process.env.PUSH_DRY_RUN = "true"; // không bao giờ gửi push thật tới điện thoại khi test
process.env.JWT_SECRET ??= "e2e-test-secret-e2e-test-secret-e2e-test-secret";
process.env.RATE_LIMIT_ENABLED ??= "false"; // file rate-limit.test.ts tự bật lại

const { createApp } = await import("../src/app.js");
const { initSocket } = await import("../src/realtime/socket.js");
const { prisma } = await import("../src/lib/prisma.js");
export { prisma };

export const RUN_ID = randomBytes(3).toString("hex");
export const TEST_EMAIL_DOMAIN = "@test.cupid.dev";
let emailCounter = 0;
export const nextEmail = () => `e2e-${RUN_ID}-${++emailCounter}${TEST_EMAIL_DOMAIN}`;
export const PASSWORD = "Cupid123";

export type TestServer = { url: string; httpServer: Server; close: () => Promise<void> };

/** Bật API + Socket.IO trên cổng ngẫu nhiên. */
export async function startServer(): Promise<TestServer> {
  const httpServer = createServer(createApp());
  const io = initSocket(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = httpServer.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    httpServer,
    close: async () => {
      io.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

/** Xóa mọi tài khoản test của lần chạy này (cascade xóa hết dữ liệu liên quan) và OTP của chúng. */
export async function cleanup() {
  const pattern = { startsWith: `e2e-${RUN_ID}-`, endsWith: TEST_EMAIL_DOMAIN };
  await prisma.user.deleteMany({ where: { email: pattern } });
  await prisma.emailOtp.deleteMany({ where: { email: pattern } });
}

export async function disconnect() {
  await prisma.$disconnect();
}

// ── HTTP client ──

export type ApiResponse<T = any> = { status: number; body: T; headers: Headers };

export class Client {
  constructor(
    public readonly baseUrl: string,
    public token: string | null = null,
  ) {}

  async request<T = any>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = { ...extraHeaders };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(this.baseUrl + "/api/v1" + path, { method, headers, body: payload });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }
  get<T = any>(path: string) {
    return this.request<T>("GET", path);
  }
  post<T = any>(path: string, body?: unknown) {
    return this.request<T>("POST", path, body);
  }
  put<T = any>(path: string, body?: unknown) {
    return this.request<T>("PUT", path, body);
  }
  patch<T = any>(path: string, body?: unknown) {
    return this.request<T>("PATCH", path, body);
  }
  delete<T = any>(path: string, body?: unknown) {
    return this.request<T>("DELETE", path, body);
  }
}

/** Khẳng định response là lỗi đúng mã, đúng định dạng { error: { code, message } }. */
export function expectError(res: ApiResponse, status: number, code: string) {
  assert.equal(res.status, status, `mong ${status} ${code}, nhận ${res.status} ${JSON.stringify(res.body)}`);
  assert.equal(res.body?.error?.code, code, `mong code ${code}, nhận ${JSON.stringify(res.body)}`);
  assert.equal(typeof res.body.error.message, "string");
}

// ── Tạo người dùng qua đúng luồng đăng ký 3 bước ──

export type TestUser = {
  id: string;
  email: string;
  displayName: string;
  accessToken: string;
  refreshToken: string;
  client: Client;
};

type Gender = "MALE" | "FEMALE" | "OTHER";
export type UserOptions = {
  name?: string;
  gender?: Gender;
  birthDate?: string;
  heightCm?: number | null;
  cityId?: number | null;
  location?: { latitude: number; longitude: number } | null;
  interestIds?: number[];
  /** false: dừng sau bước đăng ký, chưa onboarding (không có ngày sinh / giới tính). */
  onboard?: boolean;
};

export async function registerUser(url: string, opts: UserOptions = {}): Promise<TestUser> {
  const anon = new Client(url);
  const email = nextEmail();
  const displayName = opts.name ?? `E2E ${emailCounter}`;

  const otp = await anon.post("/auth/register/otp", { email });
  assert.equal(otp.status, 200, JSON.stringify(otp.body));
  const verify = await anon.post("/auth/register/verify", { email, code: otp.body.devCode });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  const reg = await anon.post("/auth/register", {
    registrationToken: verify.body.token,
    fullName: displayName,
    password: PASSWORD,
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));

  const client = new Client(url, reg.body.accessToken);
  const user: TestUser = {
    id: reg.body.user.id,
    email,
    displayName,
    accessToken: reg.body.accessToken,
    refreshToken: reg.body.refreshToken,
    client,
  };

  if (opts.onboard !== false) {
    const patch = await client.patch("/me", {
      birthDate: opts.birthDate ?? "2002-05-10",
      gender: opts.gender ?? "FEMALE",
      ...(opts.heightCm !== undefined && { heightCm: opts.heightCm }),
      ...(opts.cityId !== undefined && { cityId: opts.cityId }),
    });
    assert.equal(patch.status, 200, JSON.stringify(patch.body));
    if (opts.location) {
      const loc = await client.put("/me/location", opts.location);
      assert.equal(loc.status, 204);
    }
    if (opts.interestIds) {
      const ints = await client.put("/me/interests", { interestIds: opts.interestIds });
      assert.equal(ints.status, 200, JSON.stringify(ints.body));
    }
  }
  return user;
}

/** Cho 2 người match nhau bằng đúng luồng vuốt. */
export async function makeMatch(a: TestUser, b: TestUser) {
  const first = await a.client.post("/swipes", { targetId: b.id, action: "LIKE" });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await b.client.post("/swipes", { targetId: a.id, action: "LIKE" });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.matched, true);
  return second.body.match.id as string;
}

/** Vài sở thích có sẵn trong danh mục (nạp bằng migration). */
export async function someInterestIds(client: Client, n: number, offset = 0) {
  const res = await client.get("/interests?limit=100");
  assert.equal(res.status, 200);
  return (res.body as { id: number }[]).slice(offset, offset + n).map((i) => i.id);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chờ tới khi điều kiện đúng (tối đa timeout ms), dùng cho sự kiện socket. */
export async function waitFor<T>(
  fn: () => T | undefined | null | false,
  timeout = 3000,
  label = "điều kiện",
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Hết ${timeout}ms chờ ${label}`);
    await sleep(25);
  }
}
