import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

// Dùng chung 1 instance cho cả app: mỗi PrismaClient giữ một pool kết nối riêng.
export const prisma = new PrismaClient({ adapter });
