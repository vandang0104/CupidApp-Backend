import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { bearerAuth, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { requireAuth } from "../../middlewares/auth.js";
import { InterestRef } from "../profile/profile.schemas.js";

// Danh mục dùng chung: thành phố (4.3) và sở thích (4.4, 4.4a, 5.1a).
// Sở thích là danh sách cố định: người dùng chỉ tìm và chọn, không tạo mới được.
export const catalogRouter = Router();

const security = [{ [bearerAuth.name]: [] }];
const tags = ["Danh mục"];

const City = z
  .object({ id: z.number(), name: z.string(), isPopular: z.boolean() })
  .openapi("City");

const SearchQuery = z.object({
  q: z.string().trim().max(50).optional().openapi({ description: "Từ khóa tìm, bỏ trống để lấy mặc định" }),
});

catalogRouter.get("/cities", requireAuth, async (req, res) => {
  const { q } = SearchQuery.parse(req.query);
  const cities = await prisma.city.findMany({
    where: q ? { name: { contains: q, mode: "insensitive" } } : undefined,
    orderBy: [{ isPopular: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, isPopular: true },
  });
  res.json(cities);
});
registry.registerPath({
  method: "get",
  path: "/cities",
  tags,
  security,
  summary: "Danh sách tỉnh/thành (màn 4.3). isPopular = mục \"Gợi ý phổ biến\"",
  request: { query: SearchQuery },
  responses: { 200: json(z.array(City)) },
});

const InterestQuery = SearchQuery.extend({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

catalogRouter.get("/interests", requireAuth, async (req, res) => {
  const { q, limit } = InterestQuery.parse(req.query);
  const name = q?.replace(/^#/, "").trim();
  const interests = await prisma.interest.findMany({
    where: name ? { name: { contains: name, mode: "insensitive" } } : undefined,
    orderBy: { id: "asc" },
    take: limit,
    select: { id: true, name: true, icon: true },
  });
  res.json(interests);
});
registry.registerPath({
  method: "get",
  path: "/interests",
  tags,
  security,
  summary: "Sở thích có sẵn: không có q thì trả theo thứ tự mặc định (4.4); có q thì tìm theo từ khóa (\"#bóng\" ở 4.4a)",
  description: "Danh sách cố định, không tạo mới được. Màn 4.4 chỉ hiện 15 mục đầu thì gửi `limit=15`.",
  request: { query: InterestQuery },
  responses: { 200: json(z.array(InterestRef)) },
});
