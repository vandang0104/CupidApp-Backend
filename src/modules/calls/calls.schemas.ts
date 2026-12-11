import { z } from "../../lib/zod.js";
import { UserCard } from "../users/user-card.js";

export const CallType = z.enum(["VIDEO", "AUDIO"]).openapi("CallType");
export type CallType = z.infer<typeof CallType>;

export const CallStatus = z
  .enum(["RINGING", "ACCEPTED", "REJECTED", "CANCELLED", "MISSED", "ENDED"])
  .openapi("CallStatus", {
    description:
      "RINGING → ACCEPTED → ENDED. Từ RINGING cũng có thể sang REJECTED (người nhận từ chối), CANCELLED (người gọi hủy), " +
      "MISSED (30 giây không ai nghe) hoặc ENDED (mất kết nối, bị chặn, bị khóa).",
  });
export type CallStatus = z.infer<typeof CallStatus>;

export const EndedReason = z.enum(["HANGUP", "DISCONNECTED", "BLOCKED", "LOCKED"]).openapi("CallEndedReason", {
  description:
    "Chỉ có khi status = ENDED. HANGUP: một bên bấm cúp. DISCONNECTED: một bên mất socket quá 15 giây. " +
    "BLOCKED: một bên chặn người kia. LOCKED: admin khóa tài khoản một bên.",
});
export type EndedReason = z.infer<typeof EndedReason>;

const iso = (example: string) => z.string().openapi({ example });

export const Call = z
  .object({
    id: z.uuid(),
    type: CallType,
    status: CallStatus,
    callerId: z.uuid(),
    calleeId: z.uuid(),
    createdAt: iso("2026-12-11T13:00:00.000Z"),
    acceptedAt: iso("2026-12-11T13:00:05.000Z").nullable(),
    endedAt: iso("2026-12-11T13:05:00.000Z").nullable(),
    endedReason: EndedReason.nullable(),
    peer: UserCard.nullable().openapi({ description: "Thẻ người kia (nhìn từ phía người nhận response / sự kiện)" }),
  })
  .openapi("Call");
export type Call = z.infer<typeof Call>;

export const ZegoConfig = z
  .object({
    appId: z.number().int().openapi({ example: 123456789 }),
    token: z.string().openapi({ example: "04AAAAAGd…", description: "Token04, dùng khi đăng nhập phòng ZEGO" }),
    roomId: z.string().openapi({ example: "call_6f1c2b1e-…", description: "call_<callId>, cũng là callID của UIKit" }),
    userId: z.uuid().openapi({ description: "userID ZEGO = id người dùng CupidApp của mình" }),
    userName: z.string().openapi({ example: "Thảo Linh", description: "displayName của mình" }),
    expiresIn: z.number().int().openapi({ example: 3600, description: "Token sống bao nhiêu giây" }),
    appSign: z.string().optional().openapi({
      description: "Chỉ có khi server bật phương án dự phòng (UIKit không nhận token). Bình thường không có.",
    }),
  })
  .openapi("ZegoConfig");
export type ZegoConfig = z.infer<typeof ZegoConfig>;

export const CreateCallBody = z
  .object({
    calleeId: z.uuid(),
    type: CallType.default("VIDEO"),
  })
  .openapi("CreateCallBody");

export const CallIdParams = z.object({ id: z.uuid() });

export const CallWithZego = z.object({ call: Call, zego: ZegoConfig }).openapi("CallWithZego");
export const CallOnly = z.object({ call: Call }).openapi("CallOnly");
export const CurrentCall = z
  .object({ call: Call.nullable(), zego: ZegoConfig.optional() })
  .openapi("CurrentCall", { description: "`zego` chỉ có khi cuộc gọi đã ACCEPTED" });
