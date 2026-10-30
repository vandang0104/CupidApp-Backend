import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { bearerAuth, errors, json, registry } from "../../lib/openapi.js";
import { z } from "../../lib/zod.js";
import { currentUserId, requireAuth } from "../../middlewares/auth.js";
import { InterestRef } from "../profile/profile.schemas.js";

// Danh mục dùng chung: thành phố (4.3) và sở thích (4.4, 4.4a, 5.1a).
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
    where: name ? { name: { contains: name, mode: "insensitive" } } : { isPreset: true },
    orderBy: [{ isPreset: "desc" }, { id: "asc" }],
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
  summary: "Sở thích: không có q thì trả danh sách có sẵn (4.4); có q thì gợi ý theo từ khóa (\"#bóng\" ở 4.4a)",
  request: { query: InterestQuery },
  responses: { 200: json(z.array(InterestRef)) },
});

// Theo 4.4a: "Từ 1–2 từ, tối đa 20 ký tự. Tag chưa có sẽ được tạo mới."
const CreateInterestBody = z
  .object({
    name: z
      .string()
      .transform((s) => s.replace(/^#/, "").replace(/\s+/g, " ").trim())
      .pipe(
        z
          .string()
          .min(1, "Tên sở thích trống")
          .max(20, "Tối đa 20 ký tự")
          .refine((s) => s.split(" ").length <= 2, "Tối đa 2 từ"),
      )
      .openapi({ example: "#leo núi" }),
  })
  .openapi("CreateInterestBody");

catalogRouter.post("/interests", requireAuth, async (req, res) => {
  const { name } = CreateInterestBody.parse(req.body);
  const existing = await prisma.interest.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: { id: true, name: true, icon: true },
  });
  if (existing) {
    res.json(existing);
    return;
  }
  const created = await prisma.interest.create({
    data: { name: name.toLowerCase(), createdById: currentUserId(res) },
    select: { id: true, name: true, icon: true },
  });
  res.status(201).json(created);
});
registry.registerPath({
  method: "post",
  path: "/interests",
  tags,
  security,
  summary: "Tạo tag sở thích tự đặt (4.4a, 5.1a)",
  description: "Tag đã có (không phân biệt hoa thường) thì trả tag đó với 200, chưa có thì tạo mới và trả 201.",
  request: { body: { content: { "application/json": { schema: CreateInterestBody } } } },
  responses: {
    200: json(InterestRef, "Tag đã tồn tại"),
    201: json(InterestRef, "Đã tạo tag mới"),
    ...errors({ 400: "VALIDATION_ERROR" }),
  },
});
