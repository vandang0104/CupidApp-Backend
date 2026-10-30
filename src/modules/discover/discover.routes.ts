import { Router } from "express";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { CityRef, GenderEnum, InterestRef, Photo } from "../profile/profile.schemas.js";
import { discover } from "./discover.service.js";

export const discoverRouter = Router();
discoverRouter.use(requireAuth);

const DiscoverQuery = z.object({
  limit: z.coerce.number().int().min(1).max(30).default(10),
  offset: z.coerce.number().int().min(0).default(0),
});

const DiscoverCard = z
  .object({
    id: z.uuid(),
    displayName: z.string().openapi({ example: "Thảo Linh" }),
    age: z.number().openapi({ example: 25 }),
    gender: GenderEnum,
    bio: z.string().nullable().openapi({ example: "Một ly cà phê ngon và một câu chuyện vui?" }),
    heightCm: z.number().nullable(),
    city: CityRef.nullable(),
    distanceKm: z.number().nullable().openapi({ example: 3.2, description: "null nếu một trong hai chưa có vị trí" }),
    compatibility: z.number().openapi({ example: 82, description: "Điểm tương hợp 0–100" }),
    photos: z.array(Photo),
    interests: z.array(
      InterestRef.extend({ isCommon: z.boolean().openapi({ description: "Trùng với sở thích của tôi" }) }),
    ),
  })
  .openapi("DiscoverCard");

const DiscoverResponse = z
  .object({
    preferences: z
      .object({ minAge: z.number(), maxAge: z.number(), maxDistanceKm: z.number() })
      .openapi({ description: "Để hiện 2 chip \"23–30 tuổi\", \"Trong 15 km\"" }),
    items: z.array(DiscoverCard),
    hasMore: z.boolean().openapi({ description: "true: gọi tiếp với offset += limit" }),
  })
  .openapi("DiscoverResponse");

discoverRouter.get("/", async (req, res) => {
  const { limit, offset } = DiscoverQuery.parse(req.query);
  res.json(await discover(currentUserId(res), limit, offset));
});
registry.registerPath({
  method: "get",
  path: "/discover",
  tags: ["Khám phá"],
  security: [{ [bearerAuth.name]: [] }],
  summary: "Danh sách người phù hợp cho màn Khám phá (5), theo bộ lọc đã lưu",
  description:
    "Sắp xếp theo điểm tương hợp giảm dần. Lọc theo bộ lọc của GET/PUT /me/preferences. " +
    "Đổi bộ lọc xong thì gọi lại từ offset = 0.",
  request: { query: DiscoverQuery },
  responses: {
    200: json(DiscoverResponse),
    ...errors({ 401: "UNAUTHORIZED, TOKEN_EXPIRED", 409: "PROFILE_INCOMPLETE" }),
  },
});
