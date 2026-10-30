import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

// Mọi schema trong app import `z` từ file này: có thêm .openapi() để sinh Swagger,
// và thông báo lỗi validate bằng tiếng Việt.
extendZodWithOpenApi(z);
z.config(z.locales.vi());

export { z };
