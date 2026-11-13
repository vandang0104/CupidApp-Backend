// Dữ liệu QUAN HỆ cho 40 hồ sơ UIT (seed-uit.ts phải chạy trước): match, lời thích chờ, hội thoại có tin nhắn,
// lời mời và bạn bè, bài viết, bình luận, cảm xúc, thông báo. Mục đích: tài khoản demo mở app lên là thấy đủ mọi màn.
// Chạy lại không trùng: mỗi quan hệ chỉ tạo khi chưa có.
//
//   Quan hệ:            npx tsx src/scripts/seed-uit-social.ts
//   Ảnh lên Cloudinary: npx tsx src/scripts/seed-uit-social.ts --photos
//                       (thay ảnh randomuser 128px bằng ảnh chân dung 256px từ xsgames.co, tải lên Cloudinary
//                        với public_id cố định cupid/demo/uit-NN-P nên chạy lại không tạo ảnh trùng)
//   Xóa quan hệ:        npx tsx src/scripts/seed-uit-social.ts --delete   (giữ 40 tài khoản)
//   VPS: docker compose exec -T api node dist/scripts/seed-uit-social.js [--photos]
//
// Tài khoản nên dùng khi thuyết trình (mật khẩu Cupid123):
//   demo.uit01@cupid.dev  Ngọc Trâm (nữ, 21)   demo.uit19@cupid.dev  Hoàng Phúc (nam, 22)
// Hai tài khoản này đã match nhau, có hội thoại, có tin chưa đọc, có lời mời kết bạn đang chờ, có bài viết.
// Ở Khám phá của Ngọc Trâm còn 3 người đã thích cô ấy trước (Quang Huy, Nhật Minh, Bảo Long): vuốt thích họ
// là thấy "It's a match!" ngay trên sân khấu.

// Nạp .env TRƯỚC khi import cloudinary: thư viện này đọc CLOUDINARY_URL ngay lúc được nạp.
import "../config/env.js";
import { v2 as cloudinary } from "cloudinary";
import { uploadsEnabled } from "../lib/cloudinary.js";
import { prisma } from "../lib/prisma.js";
import { orderPair } from "../lib/relationship.js";

const EMAIL_PREFIX = "demo.uit";
const EMAIL_DOMAIN = "@cupid.dev";
const emailOf = (n: number) => `${EMAIL_PREFIX}${String(n).padStart(2, "0")}${EMAIL_DOMAIN}`;

type U = { id: string; n: number; name: string; gender: string };
const users = new Map<number, U>();
const u = (n: number) => {
  const found = users.get(n);
  if (!found) throw new Error(`Chưa có ${emailOf(n)}: chạy seed-uit.ts trước`);
  return found;
};

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const log = (s: string) => console.log(s);

async function loadUsers() {
  const rows = await prisma.user.findMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
    select: { id: true, email: true, profile: { select: { displayName: true, gender: true } } },
  });
  for (const r of rows) {
    const n = Number(r.email.slice(EMAIL_PREFIX.length, EMAIL_PREFIX.length + 2));
    users.set(n, { id: r.id, n, name: r.profile?.displayName ?? "?", gender: r.profile?.gender ?? "OTHER" });
  }
  if (users.size < 40) throw new Error(`Chỉ có ${users.size}/40 hồ sơ UIT. Chạy: npx tsx src/scripts/seed-uit.ts`);
}

// ── Match và lời thích ──

async function like(from: U, to: U, when: Date) {
  await prisma.swipe.createMany({ data: [{ swiperId: from.id, targetId: to.id, action: "LIKE", createdAt: when }], skipDuplicates: true });
}

/** Hai người thích nhau → match + thông báo NEW_MATCH cho cả hai (chỉ khi chưa có match). */
async function ensureMatch(a: U, b: U, minutes: number) {
  await like(a, b, minutesAgo(minutes + 30));
  await like(b, a, minutesAgo(minutes));
  const pair = orderPair(a.id, b.id);
  if (await prisma.match.findUnique({ where: { userAId_userBId: pair } })) return false;
  const match = await prisma.match.create({ data: { ...pair, createdAt: minutesAgo(minutes) } });
  await prisma.notification.createMany({
    data: [
      { userId: a.id, actorId: b.id, type: "NEW_MATCH", data: { matchId: match.id }, createdAt: match.createdAt },
      { userId: b.id, actorId: a.id, type: "NEW_MATCH", data: { matchId: match.id }, createdAt: match.createdAt },
    ],
  });
  return true;
}

// ── Chat ──

type Line = [from: number, text: string] | [from: number, text: null, imageUrl: string];

/** Hội thoại với các tin nhắn cách nhau ~2 phút, kết thúc `endMinutesAgo` phút trước. `unreadLast` tin cuối chưa đọc. */
async function ensureConversation(a: U, b: U, lines: Line[], endMinutesAgo: number, unreadLast = 0) {
  const pair = orderPair(a.id, b.id);
  const existing = await prisma.conversation.findUnique({ where: { userAId_userBId: pair }, include: { _count: { select: { messages: true } } } });
  if (existing && existing._count.messages > 0) return false;
  const conv = existing ?? (await prisma.conversation.create({ data: pair }));
  let last: Date | null = null;
  for (const [i, line] of lines.entries()) {
    const createdAt = minutesAgo(endMinutesAgo + (lines.length - 1 - i) * 2);
    const sender = u(line[0]);
    const unread = i >= lines.length - unreadLast;
    await prisma.message.create({
      data: {
        conversationId: conv.id,
        senderId: sender.id,
        type: line[1] === null ? "IMAGE" : "TEXT",
        content: line[1],
        mediaUrl: line[1] === null ? line[2] : null,
        createdAt,
        readAt: unread ? null : new Date(createdAt.getTime() + 60_000),
      },
    });
    last = createdAt;
  }
  await prisma.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: last } });
  return true;
}

// ── Bạn bè ──

async function ensureFriendship(requester: U, other: U, status: "PENDING" | "ACCEPTED", minutes: number) {
  const pair = orderPair(requester.id, other.id);
  if (await prisma.friendship.findUnique({ where: { userAId_userBId: pair } })) return false;
  const f = await prisma.friendship.create({
    data: {
      ...pair,
      requesterId: requester.id,
      status,
      createdAt: minutesAgo(minutes),
      acceptedAt: status === "ACCEPTED" ? minutesAgo(minutes - 5) : null,
    },
  });
  if (status === "PENDING") {
    await prisma.notification.create({
      data: { userId: other.id, actorId: requester.id, type: "FRIEND_REQUEST", data: { friendshipId: f.id }, createdAt: f.createdAt },
    });
  } else {
    await prisma.notification.create({
      data: { userId: requester.id, actorId: other.id, type: "FRIEND_ACCEPTED", data: { friendshipId: f.id }, createdAt: f.acceptedAt! },
    });
  }
  return true;
}

// ── Bài viết ──

// Ảnh minh họa bài viết: kho ảnh mẫu công khai của Cloudinary (ổn định, không cần tải lên). publicId "demo:" nên không bị xóa nhầm.
const SAMPLE = (name: string) => `https://res.cloudinary.com/demo/image/upload/w_1080,q_auto/${name}.jpg`;
const POST_IMAGES = {
  coffee: SAMPLE("samples/coffee"),
  dessert: SAMPLE("samples/food/dessert"),
  beach: SAMPLE("samples/landscapes/beach-boat"),
  nature: SAMPLE("samples/landscapes/nature-mountains"),
  city: SAMPLE("samples/landscapes/architecture-signs"),
  dog: SAMPLE("samples/animals/three-dogs"),
  cat: SAMPLE("samples/animals/cat"),
  bike: SAMPLE("samples/bike"),
  balloons: SAMPLE("samples/balloons"),
  food: SAMPLE("samples/food/spices"),
};

type PostSeed = {
  author: number;
  content: string;
  images?: string[];
  minutes: number;
  comments?: [from: number, text: string][];
  reactions?: [from: number, type: "LIKE" | "LOVE" | "HAHA" | "WOW" | "SAD" | "ANGRY"][];
};

const posts: PostSeed[] = [
  { author: 1, content: "Chạy deadline đồ án xong rồi, ai đi ăn ốc không? 🐚", images: [POST_IMAGES.food], minutes: 40,
    comments: [[19, "Đi! Quán gần cổng sau nha"], [2, "Rủ tui với 😭"]], reactions: [[19, "LOVE"], [2, "LIKE"], [20, "HAHA"], [22, "LIKE"]] },
  { author: 19, content: "Sáng nay cà phê muối ở hồ đá, view này không nói nhiều.", images: [POST_IMAGES.coffee, POST_IMAGES.nature], minutes: 130,
    comments: [[1, "Lần sau rủ nha 😄"], [20, "Quán nào vậy bro"]], reactions: [[1, "LOVE"], [2, "LIKE"], [5, "WOW"], [28, "LIKE"]] },
  { author: 2, content: "Hồ đá Làng Đại học chiều nay đẹp lắm, ai rảnh ra đi dạo 🌇", images: [POST_IMAGES.beach], minutes: 300,
    comments: [[1, "Mình ra liền"], [19, "Đẹp quá"]], reactions: [[1, "LIKE"], [19, "LOVE"], [4, "LIKE"]] },
  { author: 20, content: "Chiều nay sân KTX thiếu người, ai đá bóng không? ⚽", minutes: 420,
    comments: [[19, "Có mặt lúc 5h"]], reactions: [[19, "LIKE"], [27, "LIKE"]] },
  { author: 5, content: "Khóa luận chương 3 xong. Tự thưởng một ly cà phê và một buổi tối không code.", images: [POST_IMAGES.dessert], minutes: 600,
    comments: [[19, "Chúc mừng!"]], reactions: [[19, "WOW"], [1, "LOVE"]] },
  { author: 4, content: "Tân sinh viên vẫn lạc đường trong Làng ĐH ngày thứ 30 😅 Ai chỉ đường cổng B với", minutes: 900,
    comments: [[1, "Đi thẳng qua KTX khu A rồi quẹo trái nha"]], reactions: [[1, "HAHA"], [2, "HAHA"], [20, "HAHA"]] },
  { author: 22, content: "Tối nay đàn ở hồ đá, bài mới. 🎸", images: [POST_IMAGES.balloons], minutes: 1500,
    reactions: [[1, "LOVE"], [4, "LIKE"]] },
  { author: 26, content: "Gym 5 buổi một tuần, tuần này đủ KPI. Cuối tuần đọc sách 📚", images: [POST_IMAGES.city], minutes: 2000,
    reactions: [[1, "LIKE"]] },
  { author: 18, content: "Vũng Tàu cuối tuần. Biển và gió, không deadline.", images: [POST_IMAGES.beach, POST_IMAGES.bike], minutes: 2800,
    comments: [[1, "Nhớ mua bánh khọt về 😆"]], reactions: [[1, "LOVE"], [19, "LIKE"]] },
  { author: 28, content: "Ai nuôi mèo cho mình hỏi: bé nhà mình cứ cắn dây sạc là sao 🐱", images: [POST_IMAGES.cat], minutes: 3500,
    comments: [[19, "Mua cái ống bọc dây đi bro"]], reactions: [[19, "HAHA"], [1, "HAHA"]] },
  { author: 1, content: "Ảnh chụp ở hồ đá hôm qua. Ai nhận ra góc này không?", images: [POST_IMAGES.nature, POST_IMAGES.dog], minutes: 4300,
    comments: [[19, "Góc gần cầu đúng không"], [22, "Chụp đẹp đó"]], reactions: [[19, "LOVE"], [22, "LOVE"], [2, "LIKE"]] },
];

async function ensurePost(seed: PostSeed) {
  const author = u(seed.author);
  if (await prisma.post.findFirst({ where: { authorId: author.id, content: seed.content }, select: { id: true } })) return false;
  const createdAt = minutesAgo(seed.minutes);
  const post = await prisma.post.create({
    data: {
      authorId: author.id,
      content: seed.content,
      createdAt,
      images: { create: (seed.images ?? []).map((url, position) => ({ url, publicId: `demo:post-${seed.author}-${seed.minutes}-${position}`, position })) },
    },
  });
  for (const [i, [from, text]] of (seed.comments ?? []).entries()) {
    const c = await prisma.comment.create({
      data: { postId: post.id, authorId: u(from).id, content: text, createdAt: new Date(createdAt.getTime() + (i + 1) * 5 * 60_000) },
    });
    if (from !== seed.author) {
      await prisma.notification.create({
        data: { userId: author.id, actorId: u(from).id, type: "POST_COMMENT", data: { postId: post.id, commentId: c.id }, createdAt: c.createdAt },
      });
    }
  }
  for (const [i, [from, type]] of (seed.reactions ?? []).entries()) {
    const at = new Date(createdAt.getTime() + (i + 1) * 3 * 60_000);
    await prisma.reaction.create({ data: { postId: post.id, userId: u(from).id, type, createdAt: at } });
    if (from !== seed.author) {
      await prisma.notification.create({
        data: { userId: author.id, actorId: u(from).id, type: "POST_REACTION", data: { postId: post.id, reaction: type }, createdAt: at },
      });
    }
  }
  return true;
}

// ── Kịch bản ──

async function seedSocial() {
  await loadUsers();
  const tram = u(1); // Ngọc Trâm, nữ 21: tài khoản thuyết trình 1
  const phuc = u(19); // Hoàng Phúc, nam 22: tài khoản thuyết trình 2
  let created = 0;
  const count = (ok: boolean) => (ok ? created++ : 0);

  // Match: hai tài khoản thuyết trình match nhau và vài người khác
  count(await ensureMatch(tram, phuc, 60));
  count(await ensureMatch(tram, u(20), 24 * 60)); // Đức Anh
  count(await ensureMatch(tram, u(22), 2 * 24 * 60)); // Tuấn Anh
  count(await ensureMatch(tram, u(27), 5 * 24 * 60)); // Trung Kiên
  count(await ensureMatch(phuc, u(2), 3 * 60)); // Thanh Hương
  count(await ensureMatch(phuc, u(5), 26 * 60)); // Hải Yến
  count(await ensureMatch(phuc, u(9), 4 * 24 * 60)); // Diệu Linh
  for (const [a, b] of [[3, 21], [4, 24], [6, 26], [7, 25], [8, 29], [10, 30], [11, 32], [13, 34]] as const) {
    count(await ensureMatch(u(a), u(b), (a + 1) * 6 * 60));
  }

  // Người đã thích tài khoản thuyết trình trước (vuốt thích lại là match ngay khi demo)
  for (const n of [23, 25, 26]) await like(u(n), tram, minutesAgo(n * 60));
  for (const n of [3, 7, 10]) await like(u(n), phuc, minutesAgo(n * 60));

  // Hội thoại
  count(
    await ensureConversation(tram, phuc, [
      [19, "Chào Trâm 👋 Mình thấy bạn cũng học KHMT hả?"],
      [1, "Chào Phúc! Đúng rồi, năm 3. Bạn KTPM đúng không?"],
      [19, "Ừ, năm 4 rồi, đang chạy đồ án tốt nghiệp 😅"],
      [1, "Đồ án về gì vậy?"],
      [19, "App hẹn hò cho sinh viên 🤭 Có cần người test không?"],
      [1, "Haha trùng hợp ghê. Mình cũng mê cà phê, bạn hay ngồi quán nào?"],
      [19, "Quán ở hồ đá gần KTX khu A. Cuối tuần này rảnh không?"],
      [1, "Sáng chủ nhật được nè ☕"],
      [19, "Chốt nhé! 9h mình nhắn lại địa điểm"],
      [19, "À, bạn thích uống gì để mình gọi trước 😄"],
    ], 5, 2),
  );
  count(
    await ensureConversation(tram, u(20), [
      [20, "Trâm ơi chiều nay ra sân KTX cổ vũ không 😄"],
      [1, "Mấy giờ vậy?"],
      [20, "5h, sân cổng A"],
      [1, "Để mình xem deadline xong ghé nha"],
    ], 180),
  );
  count(
    await ensureConversation(tram, u(22), [
      [22, "Tối qua mình đàn bài này ở hồ đá"],
      [22, null, POST_IMAGES.balloons],
      [1, "Nghe hay quá! Bài gì vậy?"],
    ], 26 * 60, 0),
  );
  count(
    await ensureConversation(phuc, u(2), [
      [2, "Hi Phúc, bạn ở KTX khu nào?"],
      [19, "Khu A, bạn cũng khu A hả?"],
      [2, "Ừ, tòa A5. Hôm nào đi ăn cơm gà cổng sau nha"],
      [19, "Ok luôn, mai trưa được không?"],
      [2, "Được đó 🍗"],
    ], 50, 1),
  );
  count(
    await ensureConversation(phuc, u(5), [
      [19, "Chúc mừng xong chương 3 nha 🎉"],
      [5, "Cảm ơn Phúc, còn 2 chương nữa 😵"],
    ], 20 * 60),
  );

  // Bạn bè và lời mời
  count(await ensureFriendship(u(2), tram, "ACCEPTED", 10 * 24 * 60)); // Thanh Hương: bạn cùng KTX
  count(await ensureFriendship(tram, u(4), "ACCEPTED", 20 * 24 * 60)); // Minh Châu
  count(await ensureFriendship(u(18), tram, "ACCEPTED", 30 * 24 * 60)); // Kim Ngân
  count(await ensureFriendship(u(6), tram, "PENDING", 2 * 60)); // Khánh Linh mời Trâm (incoming)
  count(await ensureFriendship(u(12), tram, "PENDING", 8 * 60)); // Mỹ Duyên mời Trâm (incoming)
  count(await ensureFriendship(tram, u(13), "PENDING", 24 * 60)); // Trâm mời Thu Trang (outgoing)
  count(await ensureFriendship(u(20), phuc, "ACCEPTED", 15 * 24 * 60)); // Đức Anh: bạn đá bóng
  count(await ensureFriendship(phuc, u(28), "ACCEPTED", 40 * 24 * 60)); // Văn Hậu
  count(await ensureFriendship(u(24), phuc, "PENDING", 3 * 60)); // Thành Đạt mời Phúc (incoming)
  count(await ensureFriendship(phuc, u(30), "PENDING", 30 * 60)); // Phúc mời Gia Bảo (outgoing)
  count(await ensureFriendship(u(2), u(4), "ACCEPTED", 12 * 24 * 60));
  count(await ensureFriendship(u(20), u(27), "ACCEPTED", 18 * 24 * 60));

  // Bài viết
  for (const p of posts) count(await ensurePost(p));

  log(`Đã tạo ${created} quan hệ / bài viết mới (bỏ qua phần đã có).`);
  log(`Tài khoản thuyết trình: ${emailOf(1)} (${tram.name}) và ${emailOf(19)} (${phuc.name}), mật khẩu Cupid123.`);
}

async function removeSocial() {
  await loadUsers();
  const ids = [...users.values()].map((x) => x.id);
  const both = { userAId: { in: ids }, userBId: { in: ids } };
  const r = await prisma.$transaction([
    prisma.post.deleteMany({ where: { authorId: { in: ids } } }),
    prisma.conversation.deleteMany({ where: both }),
    prisma.friendship.deleteMany({ where: both }),
    prisma.match.deleteMany({ where: both }),
    prisma.swipe.deleteMany({ where: { swiperId: { in: ids }, targetId: { in: ids } } }),
    prisma.notification.deleteMany({ where: { userId: { in: ids } } }),
  ]);
  log(`Đã xóa: ${r[0].count} bài, ${r[1].count} hội thoại, ${r[2].count} bạn bè, ${r[3].count} match, ${r[4].count} swipe, ${r[5].count} thông báo.`);
}

// ── Ảnh chân dung lên Cloudinary ──

/**
 * Phương án B (chốt 13/11/2026): ảnh chân dung 256 px từ kho xsgames.co (nguồn Unsplash, chia nam/nữ, 79 ảnh mỗi giới),
 * nét hơn ảnh randomuser 128 px. Tải về rồi đưa lên Cloudinary với public_id cố định để chạy lại không trùng.
 * Muốn đổi nguồn ảnh: chỉ sửa hàm sourceUrl().
 */
const sourceUrl = (kind: "female" | "male", k: number) => `https://xsgames.co/randomusers/assets/avatars/${kind}/${k}.jpg`;
const otherUsesMen = new Set(["Sơn Lâm", "Khải Hoàn"]);

async function uploadPhotos() {
  if (!uploadsEnabled) throw new Error("Chưa cấu hình CLOUDINARY_URL");
  await loadUsers();
  const photos = await prisma.userPhoto.findMany({
    where: { userId: { in: [...users.values()].map((x) => x.id) }, publicId: { startsWith: "demo:" } },
    orderBy: [{ userId: "asc" }, { position: "asc" }],
  });
  if (photos.length === 0) return log("Không còn ảnh randomuser nào cần thay.");
  const byUser = new Map([...users.values()].map((x) => [x.id, x]));
  const next = { female: 0, male: 0 };
  let done = 0;
  for (const photo of photos) {
    const owner = byUser.get(photo.userId)!;
    const kind = owner.gender === "MALE" || otherUsesMen.has(owner.name) ? "male" : "female";
    // Mỗi giới 79 ảnh (0..78); mỗi ảnh chỉ dùng một lần để không lặp khuôn mặt.
    const k = next[kind]++ % 79;
    const nn = String(owner.n).padStart(2, "0");
    const res = await fetch(sourceUrl(kind, k), { headers: { "User-Agent": "cupid-seed" } });
    if (!res.ok) throw new Error(`Tải ${sourceUrl(kind, k)} lỗi ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const uploaded = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          { public_id: `cupid/demo/uit-${nn}-${photo.position}`, overwrite: true, resource_type: "image" },
          (err, result) => (err || !result ? reject(err) : resolve(result)),
        )
        .end(buffer);
    });
    await prisma.userPhoto.update({ where: { id: photo.id }, data: { url: uploaded.secure_url, publicId: uploaded.public_id } });
    done++;
    if (done % 10 === 0) log(`  ${done}/${photos.length} ảnh`);
  }
  log(`Đã thay ${done} ảnh bằng ảnh trên Cloudinary (thư mục cupid/demo).`);
}

async function main() {
  const arg = process.argv[2];
  if (arg === "--delete") return removeSocial();
  if (arg === "--photos") return uploadPhotos();
  return seedSocial();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
