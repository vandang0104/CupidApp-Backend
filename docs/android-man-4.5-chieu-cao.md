# Màn 4.5 Chọn chiều cao: phía Android cần làm gì

Thay đổi ngày 07/11/2026, theo màn "4.5 Chọn chiều cao" trong Figma. Hợp đồng API đầy đủ xem ở Swagger: `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`.

## Luật mới

| Mục | Luật |
|---|---|
| Thứ tự onboarding | Ngày sinh → Giới tính → Thành phố → Sở thích → **Chiều cao** |
| Nút cuối | Màn 4.4 là "Tiếp tục", màn 4.5 là "Hoàn tất" |
| Bắt buộc | Không. Có nút "Bỏ qua" |
| Khoảng hợp lệ | Số nguyên **140–200 cm**, ngoài khoảng trả 400 `VALIDATION_ERROR` |
| Giá trị mặc định của wheel | 170 cm |
| `onboardingCompleted` | Không đổi: vẫn chỉ xét ngày sinh + giới tính |

## Gọi API

**Bấm "Hoàn tất":**

```http
PATCH /api/v1/me
{ "heightCm": 170 }
```

**Bấm "Bỏ qua":** không gọi API, vào thẳng Home.

**Bộ lọc 5.1** (`PUT /api/v1/me/preferences`):

| Thanh chiều cao | Gửi | Kết quả ở Khám phá |
|---|---|---|
| Để nguyên 140–200 | `minHeightCm: null, maxHeightCm: null` | Không lọc, người chưa nhập chiều cao vẫn hiện |
| Đã kéo, vd 155–180 | `minHeightCm: 155, maxHeightCm: 180` | Chỉ hiện người trong khoảng, **người chưa nhập chiều cao không hiện** |

Nếu gửi `140` và `200` thay vì `null`, người chưa nhập chiều cao sẽ bị ẩn, nên phải gửi `null` khi để nguyên cả khoảng.

## Việc cần sửa

**Bắt buộc:** `ui/profile/EditProfileFragment.java` đang cho chọn chiều cao 100–250. Đổi 2 hằng số:

```java
private static final int MIN_HEIGHT = 140;
private static final int MAX_HEIGHT = 200;
```

Nếu không đổi, chọn ngoài 140–200 sẽ bị server trả lỗi 400.

**Nên làm:** nếu màn 5.1 có chỗ giải thích bộ lọc, thêm một dòng cho biết lọc chiều cao sẽ ẩn người chưa nhập chiều cao.

## Đã đúng, không cần sửa

Đã đối chiếu với code trên máy dev (nhánh `fix/api-audit`, có thay đổi chưa commit):

- `HeightFragment`: wheel 140–200, mặc định 170, gửi `heightCm` khi bấm "Hoàn tất".
- `OnboardingSteps`: "Bỏ qua" vào thẳng Home, không gọi API.
- `FilterState`: `minHeightForApi()` và `maxHeightForApi()` trả `null` khi để nguyên 140–200.

## Hành vi cần biết

Tắt app sau màn 4.2 thì `onboardingCompleted` đã là `true`, nên lần mở sau vào thẳng Home và không hỏi lại thành phố, sở thích, chiều cao. Người dùng bổ sung được ở Chỉnh sửa hồ sơ.

## Việc phía Figma

Màn 4.5 ghi "Bạn có thể thay đổi sau trong Chỉnh sửa hồ sơ", nhưng màn 10.1 trong Figma chưa có ô chiều cao. Code Android đã có ô này, chỉ cần thêm vào Figma cho khớp.
