import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { CallIdParams, CallOnly, CallWithZego, CreateCallBody, CurrentCall } from "./calls.schemas.js";
import * as calls from "./calls.service.js";

const tags = ["Cuộc gọi"];
const security = [{ [bearerAuth.name]: [] }];
const authErrors = { 401: "UNAUTHORIZED, TOKEN_EXPIRED, INVALID_TOKEN" };
const callErrors = (forbidden: string) => ({
  ...authErrors,
  400: "VALIDATION_ERROR (id không phải uuid)",
  403: forbidden,
  404: "CALL_NOT_FOUND (không có, hoặc mình không thuộc cuộc gọi)",
  409: "CALL_STATE_INVALID (không còn RINGING; details.status = trạng thái hiện tại)",
});

export const callsRouter = Router();
callsRouter.use(requireAuth);

callsRouter.post("/", async (req, res) => {
  const { calleeId, type } = CreateCallBody.parse(req.body);
  res.status(201).json(await calls.createCall(currentUserId(res), calleeId, type));
});
registry.registerPath({
  method: "post",
  path: "/calls",
  tags,
  security,
  summary: "Gọi video / thoại cho một người",
  description:
    "Chỉ gọi được khi hai người đang match HOẶC là bạn bè, và không ai chặn ai (giống luật chat). " +
    "Thành công: cuộc gọi RINGING, người nhận nhận socket `call:incoming` (nếu không online thì nhận push data-only `INCOMING_CALL`). " +
    "Người gọi dùng `zego` để vào phòng sau khi nhận `call:accepted`. 30 giây không ai nghe thì cả hai nhận `call:missed`.",
  request: { body: { content: { "application/json": { schema: CreateCallBody } } } },
  responses: {
    201: json(CallWithZego, "Đã tạo, đang đổ chuông"),
    ...errors({
      ...authErrors,
      400: "VALIDATION_ERROR, CANNOT_CALL_SELF",
      403: "CHAT_NOT_ALLOWED (chưa match và không là bạn, có chặn, hoặc tài khoản bị khóa)",
      404: "USER_NOT_FOUND",
      409: "USER_BUSY (một trong hai người đang có cuộc gọi chưa kết thúc)",
      503: "CALL_NOT_CONFIGURED (server chưa có ZEGO_APP_ID / ZEGO_SERVER_SECRET)",
    }),
  },
});

callsRouter.get("/current", async (_req, res) => {
  res.json(await calls.currentCall(currentUserId(res)));
});
registry.registerPath({
  method: "get",
  path: "/calls/current",
  tags,
  security,
  summary: "Cuộc gọi chưa kết thúc của tôi (gọi khi mở lại app)",
  description:
    "`{ call: null }` nếu không có. RINGING mà mình là người nhận: hiện màn Cuộc gọi đến. " +
    "ACCEPTED: có kèm `zego` để vào lại phòng.",
  responses: { 200: json(CurrentCall), ...errors(authErrors) },
});

callsRouter.post("/:id/accept", async (req, res) => {
  const { id } = CallIdParams.parse(req.params);
  res.json(await calls.acceptCall(currentUserId(res), id));
});
registry.registerPath({
  method: "post",
  path: "/calls/{id}/accept",
  tags,
  security,
  summary: "Người nhận bấm Nghe",
  description: "RINGING → ACCEPTED. Trả `zego` để vào phòng; người gọi nhận socket `call:accepted`.",
  request: { params: CallIdParams },
  responses: { 200: json(CallWithZego), ...errors(callErrors("FORBIDDEN (người gọi tự bấm nghe)")) },
});

callsRouter.post("/:id/reject", async (req, res) => {
  const { id } = CallIdParams.parse(req.params);
  res.json(calls.rejectCall(currentUserId(res), id));
});
registry.registerPath({
  method: "post",
  path: "/calls/{id}/reject",
  tags,
  security,
  summary: "Người nhận bấm Từ chối",
  description: "RINGING → REJECTED. Người gọi nhận socket `call:rejected`.",
  request: { params: CallIdParams },
  responses: { 200: json(CallOnly), ...errors(callErrors("FORBIDDEN (người gọi không từ chối được, dùng /cancel)")) },
});

callsRouter.post("/:id/cancel", async (req, res) => {
  const { id } = CallIdParams.parse(req.params);
  res.json(calls.cancelCall(currentUserId(res), id));
});
registry.registerPath({
  method: "post",
  path: "/calls/{id}/cancel",
  tags,
  security,
  summary: "Người gọi bấm Hủy khi đang đổ chuông",
  description: "RINGING → CANCELLED. Người nhận nhận socket `call:cancelled` và push data-only `CALL_CANCELLED` (để tắt chuông khi app đang tắt).",
  request: { params: CallIdParams },
  responses: { 200: json(CallOnly), ...errors(callErrors("FORBIDDEN (người nhận không hủy được, dùng /reject)")) },
});

callsRouter.post("/:id/end", async (req, res) => {
  const { id } = CallIdParams.parse(req.params);
  res.json(calls.endCall(currentUserId(res), id));
});
registry.registerPath({
  method: "post",
  path: "/calls/{id}/end",
  tags,
  security,
  summary: "Cúp máy (một trong hai bên)",
  description: "ACCEPTED → ENDED, `endedReason: \"HANGUP\"`. Người kia nhận socket `call:ended`.",
  request: { params: CallIdParams },
  responses: {
    200: json(CallOnly),
    ...errors({
      ...authErrors,
      400: "VALIDATION_ERROR (id không phải uuid)",
      404: "CALL_NOT_FOUND",
      409: "CALL_STATE_INVALID (chưa ACCEPTED hoặc đã kết thúc)",
    }),
  },
});
