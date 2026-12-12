import { createServer } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { closeSocket, initSocket } from "./realtime/socket.js";

// Tự tạo http server (app.listen cũng tạo y hệt rồi trả về) để có biến `server` gắn Socket.IO
// vào cùng cổng ngay từ đầu, trước khi listen.
const server = createServer(createApp());
initSocket(server);

server.listen(env.PORT, () => {
  console.log(`API chạy tại http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// Docker chờ 10 giây sau SIGTERM rồi mới giết hẳn; chờ request dở tối đa 8 giây.
const DRAIN_TIMEOUT_MS = 8000;
let stopping = false;

// `docker stop` gửi SIGTERM: ngừng nhận request mới, chờ request đang chạy xong, đóng DB rồi mới thoát.
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`Nhận ${signal}, đang tắt...`);
  closeSocket();
  await new Promise<void>((resolve) => {
    setTimeout(resolve, DRAIN_TIMEOUT_MS).unref();
    // close() ngừng nhận kết nối mới và gọi callback khi mọi kết nối đã đóng. Kết nối keep-alive đang có
    // request thì trả lời xong vẫn mở (còn nhận tiếp request khác), nên cứ 100 ms đóng những kết nối vừa rảnh.
    setInterval(() => server.closeIdleConnections(), 100).unref();
    server.close(() => resolve());
  });
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
