// Tạo ~24 người dùng mẫu để test / demo màn Khám phá. Chạy lại nhiều lần không bị trùng.
//   Máy dev: npx tsx src/scripts/seed-demo.ts
//   VPS:     docker compose exec api node dist/scripts/seed-demo.js
// Mọi tài khoản mẫu: email demoXX@cupid.dev, mật khẩu Cupid123

import type { Gender } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/security.js";

type Demo = {
  name: string;
  gender: Gender;
  birthYear: number;
  city: string;
  heightCm: number;
  bio: string;
  interests: string[];
};

const people: Demo[] = [
  { name: "Thảo Linh", gender: "FEMALE", birthYear: 2001, city: "TP. Hồ Chí Minh", heightCm: 160, bio: "Một ly cà phê ngon và một câu chuyện vui?", interests: ["Cà phê", "Âm nhạc", "Du lịch"] },
  { name: "Minh Anh", gender: "MALE", birthYear: 1999, city: "TP. Hồ Chí Minh", heightCm: 175, bio: "Thích cà phê sáng, những chuyến đi ngắn và một playlist hay.", interests: ["Cà phê", "Âm nhạc", "Du lịch", "Chụp ảnh"] },
  { name: "Ngọc Hân", gender: "FEMALE", birthYear: 2000, city: "TP. Hồ Chí Minh", heightCm: 158, bio: "Mê nấu ăn, cuối tuần hay đi chợ hoa.", interests: ["Nấu ăn", "Làm vườn", "Phim ảnh"] },
  { name: "Quốc Bảo", gender: "MALE", birthYear: 1997, city: "TP. Hồ Chí Minh", heightCm: 178, bio: "Dân văn phòng, tối đá bóng, cuối tuần trốn lên Đà Lạt.", interests: ["Bóng đá", "Du lịch", "Gym"] },
  { name: "Khánh Vy", gender: "FEMALE", birthYear: 2002, city: "TP. Hồ Chí Minh", heightCm: 163, bio: "Yoga buổi sáng, đọc sách buổi tối.", interests: ["Yoga", "Đọc sách", "Cà phê"] },
  { name: "Hoàng Nam", gender: "MALE", birthYear: 2000, city: "TP. Hồ Chí Minh", heightCm: 170, bio: "Chơi game nhưng biết nấu ăn.", interests: ["Trò chơi", "Nấu ăn", "Phim ảnh"] },
  { name: "Bảo Trâm", gender: "FEMALE", birthYear: 1998, city: "TP. Hồ Chí Minh", heightCm: 165, bio: "Nhiếp ảnh nghiệp dư, tìm người làm mẫu bất đắc dĩ.", interests: ["Chụp ảnh", "Du lịch", "Nghệ thuật"] },
  { name: "Đức Huy", gender: "MALE", birthYear: 1996, city: "TP. Hồ Chí Minh", heightCm: 182, bio: "Gym, bơi và một chú mèo tên Mỡ.", interests: ["Gym", "Bơi lội", "Thú cưng"] },
  { name: "Mai Phương", gender: "FEMALE", birthYear: 2003, city: "TP. Hồ Chí Minh", heightCm: 156, bio: "Hát karaoke không hay nhưng rất nhiệt tình.", interests: ["Ca hát", "Âm nhạc", "Nhảy múa"] },
  { name: "Tuấn Kiệt", gender: "MALE", birthYear: 2001, city: "TP. Hồ Chí Minh", heightCm: 173, bio: "Sinh viên năm cuối, thích leo núi.", interests: ["Đi bộ đường dài", "Du lịch", "Cà phê"] },
  { name: "Thu Hà", gender: "FEMALE", birthYear: 1999, city: "TP. Hồ Chí Minh", heightCm: 162, bio: "Có một khu vườn nhỏ trên ban công.", interests: ["Làm vườn", "Đọc sách", "Thú cưng"] },
  { name: "Gia Huy", gender: "MALE", birthYear: 1998, city: "TP. Hồ Chí Minh", heightCm: 168, bio: "Thích phim Ghibli và trà sữa ít đường.", interests: ["Phim ảnh", "Nghệ thuật", "Âm nhạc"] },
  { name: "Lan Chi", gender: "FEMALE", birthYear: 2000, city: "TP. Hồ Chí Minh", heightCm: 167, bio: "Chạy bộ 5km mỗi sáng.", interests: ["Thể thao", "Yoga", "Du lịch"] },
  { name: "An Nhiên", gender: "OTHER", birthYear: 2001, city: "TP. Hồ Chí Minh", heightCm: 164, bio: "Vẽ tranh màu nước và nuôi hai bé chó.", interests: ["Nghệ thuật", "Thú cưng", "Cà phê"] },
  { name: "Phương Thảo", gender: "FEMALE", birthYear: 1997, city: "Hà Nội", heightCm: 160, bio: "Người Hà Nội, mê phở và mùa thu.", interests: ["Nấu ăn", "Chụp ảnh", "Cà phê"] },
  { name: "Việt Hoàng", gender: "MALE", birthYear: 1998, city: "Hà Nội", heightCm: 176, bio: "Kỹ sư phần mềm, cuối tuần đá bóng.", interests: ["Bóng đá", "Trò chơi", "Đọc sách"] },
  { name: "Hồng Nhung", gender: "FEMALE", birthYear: 2002, city: "Hà Nội", heightCm: 159, bio: "Học piano từ nhỏ.", interests: ["Âm nhạc", "Ca hát", "Đọc sách"] },
  { name: "Thành Long", gender: "MALE", birthYear: 1996, city: "Hà Nội", heightCm: 180, bio: "Thích phượt và chụp ảnh phong cảnh.", interests: ["Du lịch", "Chụp ảnh", "Đi bộ đường dài"] },
  { name: "Minh Thư", gender: "FEMALE", birthYear: 2001, city: "Đà Nẵng", heightCm: 161, bio: "Sống gần biển, mê bơi.", interests: ["Bơi lội", "Du lịch", "Yoga"] },
  { name: "Hải Đăng", gender: "MALE", birthYear: 1999, city: "Đà Nẵng", heightCm: 174, bio: "Lướt sóng và cà phê muối.", interests: ["Bơi lội", "Cà phê", "Thể thao"] },
  { name: "Yến Nhi", gender: "FEMALE", birthYear: 1998, city: "Cần Thơ", heightCm: 157, bio: "Thích chợ nổi và đờn ca tài tử.", interests: ["Âm nhạc", "Nấu ăn", "Du lịch"] },
  { name: "Trọng Nhân", gender: "MALE", birthYear: 2000, city: "Cần Thơ", heightCm: 171, bio: "Nuôi chó, trồng rau, chơi guitar.", interests: ["Thú cưng", "Làm vườn", "Âm nhạc"] },
  { name: "Diễm My", gender: "FEMALE", birthYear: 1999, city: "Đà Lạt", heightCm: 163, bio: "Làm ở một homestay trên đồi.", interests: ["Cà phê", "Làm vườn", "Chụp ảnh"] },
  { name: "Khôi Nguyên", gender: "OTHER", birthYear: 1997, city: "Hà Nội", heightCm: 172, bio: "Nhảy hiện đại và thích triển lãm.", interests: ["Nhảy múa", "Nghệ thuật", "Phim ảnh"] },
];

// Ảnh mẫu từ randomuser.me (miễn phí, chỉ dùng cho demo).
const photoUrl = (gender: Gender, n: number) =>
  `https://randomuser.me/api/portraits/${gender === "MALE" ? "men" : "women"}/${n}.jpg`;

// Lệch toạ độ ngẫu nhiên tối đa ~8 km quanh trung tâm thành phố, giống vị trí GPS thật.
const jitter = () => (Math.random() - 0.5) * 0.15;

async function main() {
  const passwordHash = await hashPassword("Cupid123");
  const cities = new Map((await prisma.city.findMany()).map((c) => [c.name, c]));
  const interests = new Map((await prisma.interest.findMany()).map((i) => [i.name, i.id]));

  let created = 0;
  for (const [index, person] of people.entries()) {
    const n = index + 1;
    const email = `demo${String(n).padStart(2, "0")}@cupid.dev`;
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) continue;

    const city = cities.get(person.city)!;
    const birthDate = new Date(Date.UTC(person.birthYear, (n * 5) % 12, ((n * 7) % 27) + 1));
    const interestedIn: Gender[] =
      person.gender === "MALE" ? ["FEMALE"] : person.gender === "FEMALE" ? ["MALE"] : ["MALE", "FEMALE", "OTHER"];
    const age = new Date().getUTCFullYear() - person.birthYear;

    await prisma.user.create({
      data: {
        email,
        username: `demo_${String(n).padStart(2, "0")}`,
        passwordHash,
        profile: {
          create: {
            displayName: person.name,
            birthDate,
            gender: person.gender,
            bio: person.bio,
            heightCm: person.heightCm,
            cityId: city.id,
            latitude: city.latitude + jitter(),
            longitude: city.longitude + jitter(),
            locationUpdatedAt: new Date(),
          },
        },
        preference: {
          create: { minAge: Math.max(18, age - 5), maxAge: age + 5, maxDistanceKm: 15, interestedIn },
        },
        photos: {
          create: [0, 1].map((position) => ({
            url: photoUrl(person.gender, (n * 3 + position * 41) % 99),
            publicId: `demo:${n}-${position}`,
            position,
          })),
        },
        interests: {
          create: person.interests.map((name) => ({ interestId: interests.get(name)! })),
        },
      },
    });
    created++;
  }
  console.log(`Đã tạo ${created} người dùng mẫu (bỏ qua ${people.length - created} đã có).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
