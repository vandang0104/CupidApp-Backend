// 40 hồ sơ demo quanh Trường ĐH Công nghệ Thông tin (UIT, Linh Trung, Thủ Đức) cho buổi demo trước lớp.
// Tách riêng khỏi seed-demo.ts để xóa gọn. Chạy lại không bị trùng (bỏ qua email đã có).
// Email demo.uitNN@cupid.dev (NN = 01..40), mật khẩu Cupid123, username demo_uit_NN.
//
//   Tạo:      npx tsx src/scripts/seed-uit.ts
//   Báo cáo:  npx tsx src/scripts/seed-uit.ts --report <tiền tố email>
//             (in hồ sơ + bộ lọc của tài khoản đó, rồi gọi hàm Khám phá với vị trí đặt tạm tại UIT;
//              vị trí cũ được trả lại ngay sau đó)
//   Xóa:      npx tsx src/scripts/seed-uit.ts --delete
//   VPS: biên dịch ra dist/scripts/seed-uit.js rồi `docker compose exec api node dist/scripts/seed-uit.js ...`

import type { Gender } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/security.js";
import { discover } from "../modules/discover/discover.service.js";

// Cổng chính UIT (Khu phố 6, P. Linh Trung, TP. Thủ Đức).
const UIT = { lat: 10.87, lng: 106.8031 };
const EMAIL_PREFIX = "demo.uit";
const EMAIL_DOMAIN = "@cupid.dev";

type Demo = {
  name: string;
  gender: Gender;
  age: number;
  heightCm: number | null;
  km: number; // khoảng cách tới UIT
  bearing: number; // hướng (độ, 0 = Bắc, 90 = Đông)
  photos: number; // số ảnh, 0 = không ảnh
  bio: string; // "" = để trống
  interests: string[];
};

// prettier-ignore
const people: Demo[] = [
  // ── Nữ (18) ──
  { name: "Ngọc Trâm",  gender: "FEMALE", age: 21, heightCm: 158,  km: 0.6, bearing: 20,  photos: 3, bio: "Sinh viên UIT năm 3, ngành KHMT. Tìm người cùng chạy deadline đồ án rồi đi ăn ốc.", interests: ["Lập trình", "Cà phê", "Ẩm thực"] },
  { name: "Thanh Hương", gender: "FEMALE", age: 20, heightCm: 162, km: 1.1, bearing: 60,  photos: 2, bio: "Ở KTX khu A, chiều hay ra hồ đá đi dạo. Hỏi mình quán cơm ngon ở Làng ĐH nha.", interests: ["Đọc sách", "Du lịch", "Chụp ảnh"] },
  { name: "Bảo Ngọc",   gender: "FEMALE", age: 22, heightCm: null, km: 1.4, bearing: 110, photos: 2, bio: "Mê trà sữa, sợ deadline. Cuối tuần hay đi Suối Tiên với đám bạn cùng phòng.", interests: ["Trà sữa", "Âm nhạc", "K-pop"] },
  { name: "Minh Châu",  gender: "FEMALE", age: 19, heightCm: 155,  km: 0.9, bearing: 200, photos: 1, bio: "Tân sinh viên, vẫn hay lạc đường trong Làng Đại học 😅", interests: ["Âm nhạc", "Anime", "Vẽ tranh"] },
  { name: "Hải Yến",    gender: "FEMALE", age: 23, heightCm: 165,  km: 1.7, bearing: 300, photos: 3, bio: "Năm cuối, đang chạy khóa luận. Thích cà phê sáng sớm và những cuộc nói chuyện dài.", interests: ["Cà phê", "Đọc sách", "Viết lách", "Âm nhạc"] },
  { name: "Khánh Linh", gender: "FEMALE", age: 24, heightCm: 160,  km: 2.6, bearing: 280, photos: 2, bio: "Ở KTX khu B, tối hay đạp xe một vòng Làng ĐH. Đang học tiếng Nhật.", interests: ["Học ngoại ngữ", "Đạp xe", "Du lịch"] },
  { name: "Phương Anh", gender: "FEMALE", age: 21, heightCm: 168,  km: 3.2, bearing: 150, photos: 2, bio: "", interests: ["Chụp ảnh", "Thời trang", "Cà phê"] },
  { name: "Thùy Dung",  gender: "FEMALE", age: 25, heightCm: 163,  km: 4.5, bearing: 230, photos: 2, bio: "Làm frontend ở một công ty gần Thủ Đức. Code ban ngày, piano ban đêm.", interests: ["Lập trình", "Piano", "Âm nhạc"] },
  { name: "Diệu Linh",  gender: "FEMALE", age: 20, heightCm: null, km: 1.9, bearing: 340, photos: 1, bio: "Thích chụp film và đi lang thang. Gặp nhau ở hồ đá Làng ĐH nhé?", interests: ["Chụp ảnh", "Du lịch", "Cắm trại"] },
  { name: "Quỳnh Như",  gender: "FEMALE", age: 22, heightCm: 157,  km: 5.8, bearing: 190, photos: 2, bio: "Nhà ở Thủ Đức, mê nấu ăn và nuôi hai bé mèo.", interests: ["Nấu ăn", "Yêu mèo", "Phim Hàn"] },
  { name: "Hoài An",    gender: "FEMALE", age: 27, heightCm: 166,  km: 7.4, bearing: 250, photos: 3, bio: "Kỹ sư dữ liệu, cuối tuần leo núi hoặc ngồi quán sách cả buổi.", interests: ["Đọc sách", "Leo núi", "Công nghệ", "Cà phê"] },
  { name: "Mỹ Duyên",   gender: "FEMALE", age: 19, heightCm: 152,  km: 0.7, bearing: 260, photos: 0, bio: "Sinh viên năm nhất ở KTX khu A, đang tập chạy bộ mỗi sáng.", interests: ["Chạy bộ", "Âm nhạc", "Cà phê"] },
  { name: "Thu Trang",  gender: "FEMALE", age: 23, heightCm: 170,  km: 3.9, bearing: 30,  photos: 2, bio: "Ngồi thư viện trung tâm ĐHQG cả ngày, tối thì đi ăn vặt.", interests: ["Đọc sách", "Ẩm thực", "Netflix"] },
  { name: "Ngân Hà",    gender: "FEMALE", age: 26, heightCm: 161,  km: 8.6, bearing: 210, photos: 2, bio: "", interests: ["Yoga", "Thiền", "Du lịch"] },
  { name: "Tường Vi",   gender: "FEMALE", age: 21, heightCm: null, km: 1.3, bearing: 170, photos: 2, bio: "Đồ án sắp nộp mà vẫn muốn đi Suối Tiên chơi 🎢", interests: ["Âm nhạc", "Karaoke", "Trà sữa"] },
  { name: "Gia Hân",    gender: "FEMALE", age: 29, heightCm: 164,  km: 6.5, bearing: 120, photos: 2, bio: "Giảng viên trẻ, thích cà phê và nhạc indie.", interests: ["Cà phê", "Âm nhạc", "Concert"] },
  { name: "Lan Anh",    gender: "FEMALE", age: 24, heightCm: 159,  km: 2.2, bearing: 80,  photos: 1, bio: "UI/UX designer, hay ngồi quán cà phê gần Suối Tiên để vẽ.", interests: ["Thiết kế", "Vẽ tranh", "Cà phê", "Chụp ảnh"] },
  { name: "Kim Ngân",   gender: "FEMALE", age: 31, heightCm: 167,  km: 8.1, bearing: 160, photos: 2, bio: "Làm marketing ở Thủ Đức, cuối tuần hay chạy xe ra biển Vũng Tàu.", interests: ["Đi biển", "Du lịch", "Chụp ảnh"] },
  // ── Nam (18) ──
  { name: "Hoàng Phúc", gender: "MALE", age: 22, heightCm: 175,  km: 0.5, bearing: 340, photos: 3, bio: "UIT, ngành Kỹ thuật phần mềm. Biết sửa máy tính và nấu mì rất ngon.", interests: ["Lập trình", "Game online", "Nấu ăn"] },
  { name: "Đức Anh",    gender: "MALE", age: 21, heightCm: 172,  km: 1.2, bearing: 40,  photos: 2, bio: "Ở KTX khu A, chiều nào cũng đá bóng ở sân KTX. Tìm người ra cổ vũ.", interests: ["Bóng đá", "Gym", "Âm nhạc"] },
  { name: "Minh Khang", gender: "MALE", age: 23, heightCm: null, km: 1.6, bearing: 90,  photos: 2, bio: "Năm cuối, vừa thực tập vừa làm khóa luận. Cần người nhắc ăn đúng bữa.", interests: ["Lập trình", "Cà phê", "Công nghệ"] },
  { name: "Tuấn Anh",   gender: "MALE", age: 20, heightCm: 178,  km: 0.8, bearing: 150, photos: 1, bio: "Guitar, cà phê muối và những buổi tối ở hồ đá Làng ĐH.", interests: ["Guitar", "Âm nhạc", "Cà phê"] },
  { name: "Quang Huy",  gender: "MALE", age: 24, heightCm: 180,  km: 2.7, bearing: 270, photos: 2, bio: "Ở KTX khu B, mê cầu lông và phim Marvel.", interests: ["Cầu lông", "Phim ảnh", "Du lịch"] },
  { name: "Thành Đạt",  gender: "MALE", age: 19, heightCm: null, km: 1.0, bearing: 230, photos: 2, bio: "", interests: ["Game online", "Anime", "Bóng rổ"] },
  { name: "Nhật Minh",  gender: "MALE", age: 22, heightCm: 174,  km: 3.5, bearing: 200, photos: 3, bio: "Thích chụp ảnh đường phố Thủ Đức và đi phượt Đà Lạt.", interests: ["Chụp ảnh", "Phượt", "Du lịch", "Cà phê"] },
  { name: "Bảo Long",   gender: "MALE", age: 25, heightCm: 182,  km: 4.8, bearing: 320, photos: 2, bio: "Backend dev, gym 5 buổi một tuần, cuối tuần đọc sách.", interests: ["Lập trình", "Gym", "Đọc sách"] },
  { name: "Trung Kiên", gender: "MALE", age: 21, heightCm: 166,  km: 1.8, bearing: 10,  photos: 2, bio: "Chạy deadline giỏi hơn chạy bộ. Mê cà phê và board game.", interests: ["Board game", "Cà phê", "Lập trình"] },
  { name: "Văn Hậu",    gender: "MALE", age: 26, heightCm: null, km: 6.1, bearing: 180, photos: 2, bio: "Kỹ sư ở Khu Công nghệ cao, thích câu cá và cắm trại.", interests: ["Câu cá", "Cắm trại", "Du lịch"] },
  { name: "Hữu Nghĩa",  gender: "MALE", age: 20, heightCm: 171,  km: 0.6, bearing: 100, photos: 1, bio: "Tân sinh viên UIT, đang tìm bạn đi ăn khắp Làng ĐH.", interests: ["Ẩm thực", "Âm nhạc", "Bóng đá"] },
  { name: "Gia Bảo",    gender: "MALE", age: 23, heightCm: 177,  km: 2.4, bearing: 130, photos: 2, bio: "Đọc sách triết học và nghe podcast lúc chạy bộ.", interests: ["Đọc sách", "Chạy bộ", "Cà phê"] },
  { name: "Đăng Khoa",  gender: "MALE", age: 28, heightCm: 185,  km: 7.9, bearing: 240, photos: 3, bio: "Làm startup nhỏ ở Thủ Đức. Thích đi biển và nói chuyện công nghệ.", interests: ["Khởi nghiệp", "Công nghệ", "Đi biển"] },
  { name: "Phú Quý",    gender: "MALE", age: 22, heightCm: 168,  km: 3.0, bearing: 60,  photos: 0, bio: "Mới chuyển vào KTX, chưa kịp chụp ảnh đẹp 😄", interests: ["Âm nhạc", "Karaoke", "Trà sữa"] },
  { name: "Thiện Nhân", gender: "MALE", age: 27, heightCm: null, km: 5.3, bearing: 280, photos: 2, bio: "", interests: ["Gym", "Võ thuật", "Du lịch"] },
  { name: "Anh Khoa",   gender: "MALE", age: 19, heightCm: 173,  km: 1.5, bearing: 290, photos: 2, bio: "Sinh viên năm nhất, mê K-pop và nhảy cover.", interests: ["K-pop", "Nhảy múa", "Âm nhạc"] },
  { name: "Trọng Tín",  gender: "MALE", age: 30, heightCm: 176,  km: 8.8, bearing: 140, photos: 2, bio: "Kiến trúc sư, cuối tuần vẽ ký họa ở quán cà phê.", interests: ["Vẽ tranh", "Cà phê", "Chụp ảnh"] },
  { name: "Hoàng Long", gender: "MALE", age: 24, heightCm: 190,  km: 4.1, bearing: 350, photos: 2, bio: "Chiều nào cũng chơi bóng rổ ở Làng ĐH, ai rủ là đi.", interests: ["Bóng rổ", "Thể thao", "Âm nhạc"] },
  // ── Khác (4) ──
  { name: "An Khuê",    gender: "OTHER", age: 21, heightCm: 163,  km: 1.1, bearing: 320, photos: 2, bio: "Vẽ màu nước, nuôi một bé mèo ở phòng trọ gần KTX khu A.", interests: ["Vẽ tranh", "Yêu mèo", "Cà phê"] },
  { name: "Sơn Lâm",    gender: "OTHER", age: 23, heightCm: null, km: 2.9, bearing: 210, photos: 1, bio: "Nghe nhạc indie, đi concert và ngồi cà phê một mình.", interests: ["Concert", "Âm nhạc", "Cà phê"] },
  { name: "Minh Thy",   gender: "OTHER", age: 25, heightCm: 160,  km: 5.5, bearing: 50,  photos: 2, bio: "Viết blog du lịch, đang ở trọ gần Suối Tiên.", interests: ["Viết lách", "Du lịch", "Chụp ảnh"] },
  { name: "Khải Hoàn",  gender: "OTHER", age: 32, heightCm: 174,  km: 7.0, bearing: 300, photos: 2, bio: "Thiết kế đồ họa tự do, thích board game và chó mèo.", interests: ["Thiết kế", "Board game", "Yêu chó"] },
];

// Người "Khác" lấy ảnh nam hoặc nữ xen kẽ.
const otherUsesMen = new Set(["Sơn Lâm", "Khải Hoàn"]);

// Ảnh randomuser.me (0..99 mỗi giới) mà seed-demo.ts đã dùng; bỏ qua để không lặp khuôn mặt.
// prettier-ignore
const USED = {
  men: [2, 6, 8, 12, 18, 24, 30, 36, 47, 48, 53, 54, 59, 60, 65, 66, 71, 77, 89, 95],
  women: [3, 5, 9, 11, 14, 15, 21, 27, 33, 39, 42, 44, 45, 50, 51, 56, 57, 62, 63, 68, 69, 72, 74, 80, 83, 86, 92, 98],
};

function photoPool(kind: "men" | "women") {
  const used = new Set(USED[kind]);
  // Bước nhảy 37 (nguyên tố cùng nhau với 100) để ảnh liền nhau không giống "bộ" liên tiếp.
  const order = Array.from({ length: 100 }, (_, i) => (i * 37 + 1) % 100);
  return order.filter((k) => !used.has(k));
}

// Điểm cách UIT `km` theo hướng `bearing` (xấp xỉ phẳng, sai số không đáng kể dưới 10 km).
function offset(km: number, bearing: number) {
  const rad = (bearing * Math.PI) / 180;
  return {
    latitude: UIT.lat + (km * Math.cos(rad)) / 111.32,
    longitude: UIT.lng + (km * Math.sin(rad)) / (111.32 * Math.cos((UIT.lat * Math.PI) / 180)),
  };
}

const emailOf = (n: number) => `${EMAIL_PREFIX}${String(n).padStart(2, "0")}${EMAIL_DOMAIN}`;

async function seed() {
  const passwordHash = await hashPassword("Cupid123");
  const hcm = await prisma.city.findUniqueOrThrow({ where: { name: "TP. Hồ Chí Minh" } });
  const interests = new Map((await prisma.interest.findMany()).map((i) => [i.name, i.id]));
  for (const p of people) {
    for (const name of p.interests) if (!interests.has(name)) throw new Error(`Không có sở thích "${name}"`);
  }

  const pools = { men: photoPool("men"), women: photoPool("women") };
  const today = new Date();
  let created = 0;

  for (const [index, person] of people.entries()) {
    const n = index + 1;
    const nn = String(n).padStart(2, "0");
    // Lấy ảnh trước khi kiểm tra trùng để mỗi người luôn giữ đúng bộ ảnh của mình khi chạy lại.
    const kind = person.gender === "MALE" || otherUsesMen.has(person.name) ? "men" : "women";
    const photoIds = pools[kind].splice(0, person.photos);

    const email = emailOf(n);
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) continue;

    // Sinh nhật trong tháng 1–9 để tuổi hiển thị đúng bằng `age` suốt phần còn lại của năm.
    const birthDate = new Date(Date.UTC(today.getUTCFullYear() - person.age, (n * 5) % 9, ((n * 7) % 27) + 1));
    const interestedIn: Gender[] =
      person.gender === "MALE" ? ["FEMALE"] : person.gender === "FEMALE" ? ["MALE"] : ["MALE", "FEMALE", "OTHER"];

    await prisma.user.create({
      data: {
        email,
        username: `demo_uit_${nn}`,
        passwordHash,
        lastActiveAt: today,
        profile: {
          create: {
            displayName: person.name,
            birthDate,
            gender: person.gender,
            bio: person.bio || null,
            heightCm: person.heightCm,
            cityId: hcm.id,
            ...offset(person.km, person.bearing),
            locationUpdatedAt: today,
          },
        },
        preference: {
          create: {
            minAge: Math.max(18, person.age - 5),
            maxAge: person.age + 5,
            maxDistanceKm: 15,
            interestedIn,
          },
        },
        photos: {
          create: photoIds.map((k, position) => ({
            url: `https://randomuser.me/api/portraits/${kind}/${k}.jpg`,
            publicId: `demo:uit-${nn}-${position}`,
            position,
          })),
        },
        interests: { create: person.interests.map((name) => ({ interestId: interests.get(name)! })) },
      },
    });
    created++;
  }
  console.log(`Đã tạo ${created} hồ sơ UIT (bỏ qua ${people.length - created} đã có).`);
}

async function remove() {
  const { count } = await prisma.user.deleteMany({
    where: { email: { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN } },
  });
  console.log(`Đã xóa ${count} hồ sơ ${EMAIL_PREFIX}NN${EMAIL_DOMAIN}.`);
}

/** Gọi Khám phá hết các trang (10 người/trang như app), in tóm tắt. */
async function runDiscover(label: string, userId: string) {
  const pages: Awaited<ReturnType<typeof discover>>["items"][] = [];
  let res;
  do {
    res = await discover(userId, 10, pages.length * 10);
    pages.push(res.items);
  } while (res.hasMore && pages.length < 20);

  const all = pages.flat();
  const emails = new Map(
    (await prisma.user.findMany({ where: { id: { in: all.map((i) => i.id) } }, select: { id: true, email: true } })).map(
      (u) => [u.id, u.email],
    ),
  );
  console.log(`\n=== Khám phá: ${label} ===`);
  console.log(`Bộ lọc: ${JSON.stringify(res.preferences)}`);
  console.log(`Tổng ${all.length} người; ${pages.map((p, i) => `trang ${i + 1}: ${p.length}`).join(", ")}`);
  all.forEach((it, i) => {
    const src = emails.get(it.id)?.startsWith(EMAIL_PREFIX) ? "uit " : "khác";
    console.log(
      `${String(i + 1).padStart(2)}. [${src}] ${it.displayName}, ${it.age}t, ${it.gender}, ` +
        `${it.distanceKm ?? "?"} km, điểm ${it.compatibility}, cao ${it.heightCm ?? "-"}, ` +
        `${it.photos.length} ảnh, chung: ${it.interests.filter((x) => x.isCommon).map((x) => x.name).join("/") || "-"}`,
    );
  });
}

async function report(prefix: string) {
  const users = await prisma.user.findMany({
    where: { email: { startsWith: prefix } },
    include: {
      profile: { include: { city: true } },
      preference: { include: { interests: { include: { interest: true } } } },
      interests: { include: { interest: true } },
      _count: { select: { swipesMade: true, blocksMade: true, blocksReceived: true } },
    },
  });
  if (users.length === 0) console.log(`Không có tài khoản nào có email bắt đầu bằng "${prefix}".`);

  for (const u of users) {
    const p = u.profile;
    const pr = u.preference;
    console.log(`\n### ${u.email} (${u.username}), tạo ${u.createdAt.toISOString()}`);
    console.log(
      `Hồ sơ: ${p?.displayName}, giới tính ${p?.gender ?? "-"}, sinh ${p?.birthDate?.toISOString().slice(0, 10) ?? "-"}, ` +
        `cao ${p?.heightCm ?? "-"}, TP ${p?.city?.name ?? "-"}, ` +
        `GPS ${p?.latitude ?? "-"},${p?.longitude ?? "-"} (cập nhật ${p?.locationUpdatedAt?.toISOString() ?? "-"})`,
    );
    console.log(`Sở thích: ${u.interests.map((i) => i.interest.name).join(", ") || "-"}`);
    console.log(
      `Bộ lọc: tuổi ${pr?.minAge}–${pr?.maxAge}, cao ${pr?.minHeightCm ?? "-"}–${pr?.maxHeightCm ?? "-"}, ` +
        `${pr?.maxDistanceKm} km, interestedIn ${pr?.interestedIn.join("/")}, ` +
        `lọc sở thích: ${pr?.interests.map((i) => i.interest.name).join(", ") || "không"}`,
    );
    console.log(`Đã swipe ${u._count.swipesMade}, block ${u._count.blocksMade}, bị block ${u._count.blocksReceived}`);
    if (!p?.birthDate || !p.gender) {
      console.log("Hồ sơ chưa hoàn tất onboarding, Khám phá sẽ trả lỗi.");
      continue;
    }

    // Đặt tạm vị trí tại UIT để giả lập đứng ở trường, xong trả lại như cũ.
    const saved = { latitude: p.latitude, longitude: p.longitude, locationUpdatedAt: p.locationUpdatedAt };
    await prisma.profile.update({ where: { userId: u.id }, data: { latitude: UIT.lat, longitude: UIT.lng } });
    try {
      await runDiscover(`${u.email} đứng tại UIT`, u.id);
    } finally {
      await prisma.profile.update({ where: { userId: u.id }, data: saved });
    }
  }

  // Thêm 2 góc nhìn mẫu: 1 nữ và 1 nam ngay cạnh trường, bộ lọc mặc định (tuổi ±5, 15 km).
  for (const email of [emailOf(1), emailOf(19)]) {
    const u = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (u) await runDiscover(`${email} (mẫu, ${email === emailOf(1) ? "nữ 21" : "nam 22"})`, u.id);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--delete") return remove();
  if (args[0] === "--report") return report(args[1] ?? "danganhvan11");
  return seed();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
