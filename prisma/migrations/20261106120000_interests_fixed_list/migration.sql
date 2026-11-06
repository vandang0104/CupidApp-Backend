-- Sở thích thành danh sách cố định: người dùng chỉ tìm và chọn, không tạo mới được.

-- Xóa tag tự tạo (is_preset = false). user_interests và preference_interests tự xóa theo (ON DELETE CASCADE).
DELETE FROM "interests" WHERE NOT "is_preset";

-- DropForeignKey
ALTER TABLE "interests" DROP CONSTRAINT "interests_created_by_id_fkey";

-- AlterTable
ALTER TABLE "interests" DROP COLUMN "created_at",
DROP COLUMN "created_by_id",
DROP COLUMN "is_preset";

-- Bổ sung danh sách, vì không tự thêm được nữa. 15 mục đầu (id nhỏ nhất) vẫn là 15 mục của màn 4.4.
INSERT INTO "interests" ("name") VALUES
  ('Bóng chuyền'), ('Bóng bàn'), ('Bóng chày'), ('Cầu lông'), ('Tennis'), ('Pickleball'),
  ('Leo núi'), ('Chạy bộ'), ('Đạp xe'), ('Cắm trại'), ('Câu cá'), ('Lướt sóng'),
  ('Trượt ván'), ('Võ thuật'), ('Boxing'), ('Bi-a'), ('Golf'), ('Phượt'),
  ('Ẩm thực'), ('Trà sữa'), ('Làm bánh'), ('Pha chế'),
  ('Guitar'), ('Piano'), ('Karaoke'), ('Concert'), ('K-pop'), ('Rap'),
  ('Anime'), ('Manga'), ('Truyện tranh'), ('Phim Hàn'), ('Netflix'),
  ('Vẽ tranh'), ('Thiết kế'), ('Thời trang'), ('Làm đẹp'), ('Đồ thủ công'),
  ('Viết lách'), ('Thơ ca'), ('Học ngoại ngữ'), ('Lập trình'), ('Công nghệ'), ('Khởi nghiệp'), ('Đầu tư'),
  ('Thiền'), ('Tình nguyện'), ('Yêu chó'), ('Yêu mèo'), ('Cờ vua'), ('Board game'), ('Game online'),
  ('Xe máy'), ('Ô tô'), ('Đi biển');
