import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Web admin được Express phục vụ tại https://<tên miền>/admin, nên mọi file build nằm dưới /admin/.
// Máy dev: `npm run dev` mở http://localhost:5173/admin/, gọi /api sang backend ở cổng 3000.
export default defineConfig({
  base: "/admin/",
  plugins: [react()],
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
