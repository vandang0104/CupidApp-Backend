# Video call: phía Android cần làm gì

Thêm ngày 11/12/2026. Hợp đồng đầy đủ ở Swagger: `https://cupid-nhom5.eastasia.cloudapp.azure.com/docs`, nhóm **Cuộc gọi**.

Mọi API cần header `Authorization: Bearer <accessToken>`, gốc `/api/v1`. Socket dùng cùng kết nối Socket.IO của chat.

## Chia việc: ai lo gì

| Phần | Ai lo |
|---|---|
| Hình, tiếng, nút bật/tắt camera, micro, đổi camera, cúp máy | **ZEGOCLOUD UIKit Prebuilt Call** trong app |
| Mời gọi, đổ chuông, nghe, từ chối, hủy, kết thúc, cuộc gọi nhỡ | **Backend**: gửi qua REST, nhận qua socket (giống chat) |
| Vé vào phòng ZEGO (token) | **Backend** sinh Token04 từ ServerSecret. App chỉ nhận `appId` + `token` từ API |

- **Không dùng** plugin mời gọi của ZEGOCLOUD (ZIM / Call Invitation): đã có backend báo cuộc gọi.
- App **không chứa** AppSign hay ServerSecret, và **không gắn cứng** `appId`: lấy từ `zego` trong response.
- Phòng ZEGO: `roomId = "call_<callId>"` (dùng làm `callID` của UIKit). `userID` ZEGO = id người dùng CupidApp. `userName` = `displayName`.

## API

| Màn / nút | Gọi | Kết quả |
|---|---|---|
| Bấm nút gọi video (màn chat / hồ sơ) | `POST /calls { "calleeId": "<id>", "type": "VIDEO" }` | 201 `{ call, zego }`, `call.status = "RINGING"` |
| Bấm gọi thoại | như trên, `"type": "AUDIO"` (bỏ `type` thì mặc định `VIDEO`) | như trên |
| Người gọi bấm Hủy (đang đổ chuông) | `POST /calls/{id}/cancel` | 200 `{ call }`, `CANCELLED` |
| Người nhận bấm Nghe | `POST /calls/{id}/accept` | 200 `{ call, zego }`, `ACCEPTED` |
| Người nhận bấm Từ chối | `POST /calls/{id}/reject` | 200 `{ call }`, `REJECTED` |
| Cúp máy trong phòng (bên nào cũng được) | `POST /calls/{id}/end` | 200 `{ call }`, `ENDED`, `endedReason: "HANGUP"` |
| Mở lại app, socket nối lại, chạm push | `GET /calls/current` | 200 `{ call }` hoặc `{ call: null }`; có `zego` nếu đã `ACCEPTED` |

### `call`

```json
{
  "id": "6f1c2b1e-…",
  "type": "VIDEO",
  "status": "RINGING",
  "callerId": "…",
  "calleeId": "…",
  "createdAt": "2026-12-11T13:00:00.000Z",
  "acceptedAt": null,
  "endedAt": null,
  "endedReason": null,
  "peer": { "...UserCard người kia (ảnh, tên, tuổi...)..." }
}
```

- `status`: `RINGING` → `ACCEPTED` → `ENDED`. Từ `RINGING` cũng có thể sang `REJECTED`, `CANCELLED`, `MISSED`, hoặc `ENDED` (mất kết nối, chặn, khóa).
- `endedReason` (chỉ khi `ENDED`): `HANGUP` (bấm cúp), `DISCONNECTED` (một bên mất mạng quá 15 giây), `BLOCKED` (một bên chặn), `LOCKED` (admin khóa tài khoản).
- `peer` luôn là **người kia** nhìn từ phía mình: người gọi thấy thẻ người nhận, người nhận thấy thẻ người gọi. Có thể `null` (hiếm, khi người kia không còn hồ sơ): hiện tên "Người dùng CupidApp".

### `zego`

```json
{
  "appId": 123456789,
  "token": "04AAAAAGd…",
  "roomId": "call_6f1c2b1e-…",
  "userId": "<id của mình>",
  "userName": "<displayName của mình>",
  "expiresIn": 3600
}
```

Đưa thẳng vào UIKit: `appID = appId`, `token = token`, `userID = userId`, `userName = userName`, `callID = roomId`. Token sống 1 giờ.

> Phương án dự phòng (chỉ khi bản UIKit đang dùng **không nhận token**, và người dùng đã đồng ý): server bật biến `ZEGO_APP_SIGN`, khi đó `zego` có thêm `"appSign": "…"`. Bình thường không có trường này. Đừng lưu `appSign` xuống máy.

## Sự kiện socket (server → app)

Payload luôn là `{ "call": { ... } }` (cùng kiểu `call` ở trên, `peer` nhìn từ phía người nhận sự kiện).

| Sự kiện | Ai nhận | Khi nào | App làm gì |
|---|---|---|---|
| `call:incoming` | người nhận | có người gọi | Mở màn **Cuộc gọi đến** (ảnh, tên, Nghe / Từ chối, chuông + rung) |
| `call:accepted` | người gọi | người nhận bấm Nghe | Đóng màn "Đang gọi…", vào phòng UIKit bằng `zego` đã có từ `POST /calls` |
| `call:rejected` | người gọi | người nhận bấm Từ chối | Đóng màn, toast "Người kia đang bận" |
| `call:cancelled` | người nhận | người gọi bấm Hủy | Đóng màn Cuộc gọi đến, tắt chuông |
| `call:missed` | **cả hai** | 30 giây không ai nghe | Người gọi: đóng màn, toast "Không ai trả lời". Người nhận: đóng màn |
| `call:ended` | người còn lại (cả hai nếu chặn / khóa) | bên kia cúp, mất mạng quá 15 giây, bị chặn, bị khóa | Thoát phòng UIKit, đóng màn gọi |

Khi socket **mất kết nối rồi nối lại**: gọi `GET /calls/current` để biết cuộc gọi còn không (có thể đã lỡ sự kiện lúc mất mạng).

**App gửi lên (thêm 14/12/2026):** `call:join` với `{ "callId": "<id>" }`, gửi ngay khi vào phòng UIKit **và gửi lại mỗi lần socket nối lại**
trong lúc còn ở phòng. Server nhớ socket này là "thiết bị đang gọi". Server bỏ qua im lặng nếu cuộc gọi chưa `ACCEPTED` hoặc mình không phải người trong cuộc gọi.

## Push FCM (data-only)

Sửa ngày 11/12/2026. Push cuộc gọi là **data-only**: không có phần `notification`, chỉ có `data` (mọi giá trị là chuỗi) và `android.priority = "high"`.
Vì vậy Android **không tự hiện** thông báo mà luôn gọi `onMessageReceived` của app, **kể cả khi app đã tắt**. App tự hiện
thông báo / màn gọi, tự chọn kênh, tự bật và tắt chuông. (Push khác như match, tin nhắn, kết bạn vẫn có `notification` như cũ.)

| `data.type` | Khi nào, gửi cho ai | Các trường `data` (chuỗi) | Hạn FCM |
|---|---|---|---|
| `INCOMING_CALL` | Có người gọi, người nhận **không online** (không có socket). Đang mở app thì chỉ có socket `call:incoming` | `callId`, `callerId`, `callerName`, `callType` (`VIDEO`/`AUDIO`), `expiresAt`, `title` (= `callerName`), `body` ("Đang gọi video cho bạn" / "Đang gọi thoại cho bạn") | 30 giây |
| `MISSED_CALL` | 30 giây không ai nghe; gửi người nhận (kể cả lúc đang mở app) | `callId`, `callerId`, `callerName`, `title` ("Cuộc gọi nhỡ"), `body` ("Cuộc gọi nhỡ từ <callerName>") | không |
| `CALL_CANCELLED` | Người gọi bấm Hủy lúc đang đổ chuông; **luôn** gửi người nhận, không xét online | `callId`, `callerId`, `callerName`, `title` ("Cuộc gọi nhỡ"), `body` ("Cuộc gọi nhỡ từ <callerName>") | 60 giây |

- `expiresAt`: thời điểm hết đổ chuông, chuỗi ISO 8601 UTC (vd `"2026-12-11T13:00:30.000Z"`) = `createdAt` + 30 giây.
- Hạn FCM: quá hạn mà push chưa tới máy (máy mất mạng) thì FCM bỏ, không hiện cuộc gọi cũ.
- Cuộc gọi **không** lưu vào `GET /notifications` (giống tin nhắn: chỉ push).

### App làm gì khi nhận

| `data.type` | App làm |
|---|---|
| `INCOMING_CALL` | Bỏ qua nếu `expiresAt` đã qua. Hiện thông báo kênh `cupid_call` (mức ưu tiên cao, full-screen intent) mở màn **Cuộc gọi đến**, phát chuông, hẹn tắt chuông + gỡ thông báo đúng lúc `expiresAt` (vd `setTimeoutAfter(expiresAt - now)`). Mở màn → **gọi `GET /calls/current` trước**: còn `RINGING` thì hiện Nghe / Từ chối; `call: null` hoặc trạng thái khác thì báo "Cuộc gọi đã kết thúc". |
| `CALL_CANCELLED` | Nếu đang đổ chuông cho đúng `callId`: tắt chuông, gỡ thông báo / đóng màn Cuộc gọi đến, hiện thông báo thường (kênh `cupid_default`) `title` / `body`. |
| `MISSED_CALL` | Như `CALL_CANCELLED`: tắt chuông + gỡ thông báo cuộc gọi đến của `callId` (nếu còn), hiện thông báo thường "Cuộc gọi nhỡ từ …". |

- **Có thể nhận trùng**: `CALL_CANCELLED` / `MISSED_CALL` đi kèm socket `call:cancelled` / `call:missed` khi app đang mở. App xử lý theo `callId`: lần thứ hai thấy cùng `callId` đã kết thúc thì bỏ qua (không hiện 2 thông báo nhỡ).
- Push có thể tới muộn hoặc không theo thứ tự: nhận `CALL_CANCELLED` / `MISSED_CALL` trước `INCOMING_CALL` cùng `callId` thì đừng đổ chuông nữa.

## Luồng (sơ đồ chữ)

### Gọi đi, người kia nghe, rồi cúp

```
 Người gọi (A)                         Backend                          Người nhận (B)
 ─────────────                         ───────                          ──────────────
 bấm Gọi video
 POST /calls {calleeId: B} ─────────▶  tạo call RINGING
 ◀── 201 {call, zego(A)}               hẹn giờ 30s
 màn "Đang gọi…"                       ──── socket call:incoming ─────▶ màn Cuộc gọi đến
                                       (B offline: push INCOMING_CALL)
                                                                        bấm Nghe
                                       ◀──────── POST /calls/{id}/accept
                                       call ACCEPTED, bỏ hẹn giờ
                                       ──── 200 {call, zego(B)} ──────▶ vào phòng UIKit
 ◀──── socket call:accepted ────────
 vào phòng UIKit bằng zego(A)
          ═══════════ hình + tiếng đi thẳng qua ZEGOCLOUD ═══════════
 bấm cúp trong UIKit
 POST /calls/{id}/end ─────────────▶  call ENDED (HANGUP)
 ◀── 200 {call}                        ──── socket call:ended ────────▶ thoát phòng, đóng màn
 đóng màn
```

### Từ chối / hủy

```
 A: POST /calls ─▶ RINGING ─▶ B nhận call:incoming
   B bấm Từ chối: POST /calls/{id}/reject ─▶ REJECTED ─▶ A nhận call:rejected → đóng màn "Đang gọi…"
   A bấm Hủy:     POST /calls/{id}/cancel ─▶ CANCELLED ─▶ B nhận call:cancelled → đóng màn Cuộc gọi đến
                                                       ─▶ B nhận push CALL_CANCELLED → tắt chuông (khi app đang tắt)
```

### Cuộc gọi nhỡ

```
 A: POST /calls ─▶ RINGING ─▶ B nhận call:incoming (hoặc push INCOMING_CALL)
   … 30 giây không ai bấm …
 Backend: MISSED ─▶ A nhận call:missed  → đóng màn, toast "Không ai trả lời"
                 ─▶ B nhận call:missed  → đóng màn Cuộc gọi đến
                 ─▶ B nhận push MISSED_CALL "Cuộc gọi nhỡ từ A"
```

### Mất mạng

```
 Đang ACCEPTED, máy B đã gửi call:join; socket của máy đó ngắt (kể cả khi B còn máy khác đang mở app)
   ─▶ backend chờ 15 giây
        máy đó nối lại và gửi lại call:join kịp ─▶ không có gì xảy ra
        không                                   ─▶ call ENDED (DISCONNECTED) ─▶ A nhận call:ended → thoát phòng, toast "Mất kết nối"

 Chưa có call:join (đang RINGING, hoặc app bản cũ): xét theo tài khoản như trước
   ─▶ B mất HẾT kết nối socket thì chờ 15 giây; B có lại bất kỳ kết nối nào thì dừng chờ
```

Lưu ý: trong phòng UIKit, hình và tiếng không đi qua socket của backend. Nếu socket của app bị ngắt khi đang nói chuyện (vd app bị đẩy xuống nền lâu), sau 15 giây backend sẽ kết thúc cuộc gọi. Giữ socket sống trong suốt cuộc gọi.
Đã gửi `call:join` thì một máy khác của B mở app **không** giữ được cuộc gọi: chỉ chính socket mới gửi lại `call:join` mới dừng đếm giờ (giống Messenger: cuộc gọi gắn với thiết bị đã nghe máy).

### Bị chặn / bị khóa giữa cuộc gọi

```
 A chặn B (POST /blocks)            ─▶ call ENDED (BLOCKED) ─▶ cả A và B nhận call:ended
 Admin khóa tài khoản B             ─▶ call ENDED (LOCKED)  ─▶ A nhận call:ended; B bị ngắt socket (connect_error ACCOUNT_LOCKED như cũ)
```

### Mở lại app

```
 GET /calls/current
   { call: null }                                  ─▶ không làm gì
   status RINGING, mình là người nhận (calleeId)   ─▶ hiện màn Cuộc gọi đến
   status RINGING, mình là người gọi (callerId)    ─▶ hiện màn "Đang gọi…" (chờ call:accepted), hoặc hủy luôn
   status ACCEPTED (có zego)                       ─▶ vào lại phòng UIKit
```

## Mã lỗi

| Route | HTTP | `code` | Khi nào | Gợi ý hiển thị |
|---|---|---|---|---|
| tất cả | 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_TOKEN` | token sai / hết hạn | như các API khác (refresh rồi gọi lại) |
| tất cả | 403 | `ACCOUNT_LOCKED` | tài khoản mình bị khóa | như các API khác |
| `POST /calls` | 400 | `VALIDATION_ERROR` | `calleeId` không phải uuid, `type` sai | |
| `POST /calls` | 400 | `CANNOT_CALL_SELF` | tự gọi mình | |
| `POST /calls` | 404 | `USER_NOT_FOUND` | người kia không tồn tại | "Không tìm thấy người dùng" |
| `POST /calls` | 403 | `CHAT_NOT_ALLOWED` | chưa match và không là bạn, có chặn, hoặc người kia bị khóa | "Bạn chỉ gọi được cho người đã match hoặc bạn bè" |
| `POST /calls` | 409 | `USER_BUSY` | mình hoặc người kia đang có cuộc gọi chưa kết thúc | "Người này đang bận" |
| `POST /calls` | 503 | `CALL_NOT_CONFIGURED` | server chưa cấu hình ZEGOCLOUD | "Chức năng gọi tạm thời chưa dùng được" |
| `accept` / `reject` / `cancel` / `end` | 400 | `VALIDATION_ERROR` | `{id}` không phải uuid | |
| `accept` / `reject` / `cancel` / `end` | 404 | `CALL_NOT_FOUND` | không có cuộc gọi này, mình không thuộc cuộc gọi, hoặc server vừa khởi động lại | đóng màn gọi |
| `accept` / `reject` | 403 | `FORBIDDEN` | người gọi tự bấm nghe / từ chối | (lỗi lập trình) |
| `cancel` | 403 | `FORBIDDEN` | người nhận bấm hủy (người nhận dùng `reject`) | (lỗi lập trình) |
| `accept` / `reject` / `cancel` | 409 | `CALL_STATE_INVALID` | cuộc gọi không còn `RINGING` (vd bấm Nghe đúng lúc người gọi hủy). `details.status` = trạng thái hiện tại | "Cuộc gọi đã kết thúc", đóng màn |
| `end` | 409 | `CALL_STATE_INVALID` | chưa `ACCEPTED` hoặc đã kết thúc | đóng màn |

## Giới hạn cần biết

- Trạng thái cuộc gọi chỉ giữ **trong bộ nhớ** của server: không có lịch sử cuộc gọi, và nếu server khởi động lại (deploy) thì cuộc gọi đang diễn ra mất (các nút trả 404 `CALL_NOT_FOUND`; app đóng màn gọi).
- Mỗi người chỉ có **1 cuộc gọi** chưa kết thúc tại một thời điểm.
- Luật được gọi giống luật chat: **đang match HOẶC là bạn bè**, không ai chặn ai. Chỉ xét lúc bắt đầu gọi; hủy match giữa chừng không tự ngắt cuộc gọi (chặn thì có).
