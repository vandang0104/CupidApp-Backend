// Tạo tài khoản quản trị cho web admin, hoặc nâng tài khoản có sẵn lên ADMIN (và mở khóa nếu đang khóa).
//
//   Máy dev:  npx tsx src/scripts/create-admin.ts admin@cupid.dev                  (sinh mật khẩu ngẫu nhiên, in ra 1 lần)
//             npx tsx src/scripts/create-admin.ts admin@cupid.dev --password-stdin < matkhau.txt
//   VPS:      docker compose exec -T api node dist/scripts/create-admin.js admin@cupid.dev --password-stdin < matkhau.txt
//
// Với --password-stdin, mật khẩu đọc từ dòng đầu của stdin và KHÔNG được in ra (dùng khi chạy trên VPS để mật khẩu
// không nằm trong log hay lịch sử lệnh). Mật khẩu phải đúng luật của hệ thống: ≥ 8 ký tự, có chữ hoa và chữ số.
import { randomInt } from "node:crypto";
import { ZodError } from "zod";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/security.js";
import { z } from "../lib/zod.js";
import { emailField, passwordField } from "../modules/auth/auth.schemas.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // bỏ ký tự dễ nhầm: 0 O 1 l I

/** Mật khẩu ngẫu nhiên 16 ký tự, chắc chắn có chữ hoa, chữ thường và chữ số. */
function generatePassword() {
  for (;;) {
    const pw = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw)) return pw;
  }
}

async function readStdinLine() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0]!.trim();
}

async function uniqueUsername() {
  if (!(await prisma.user.findUnique({ where: { username: "admin" }, select: { id: true } }))) return "admin";
  for (;;) {
    const username = `admin_${randomInt(1000, 10000)}`;
    if (!(await prisma.user.findUnique({ where: { username }, select: { id: true } }))) return username;
  }
}

async function main() {
  const [rawEmail, flag] = process.argv.slice(2);
  if (!rawEmail) throw new Error("Cách dùng: create-admin <email> [--password-stdin]");
  const email = emailField.parse(rawEmail);

  const fromStdin = flag === "--password-stdin";
  const password = fromStdin ? await readStdinLine() : generatePassword();
  passwordField.parse(password); // sai luật thì dừng với thông báo của Zod

  const passwordHash = await hashPassword(password);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { role: "ADMIN", passwordHash, lockedAt: null, lockedReason: null },
    });
    await prisma.refreshToken.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
    console.log(`Đã nâng ${email} lên ADMIN và đặt mật khẩu mới.`);
  } else {
    await prisma.user.create({
      data: {
        email,
        username: await uniqueUsername(),
        passwordHash,
        role: "ADMIN",
        profile: { create: { displayName: "Quản trị viên" } },
      },
    });
    console.log(`Đã tạo tài khoản ADMIN ${email}.`);
  }
  if (!fromStdin) console.log(`Mật khẩu (chỉ hiện 1 lần): ${password}`);
}

main()
  .catch((err) => {
    console.error(err instanceof ZodError ? z.prettifyError(err) : err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
