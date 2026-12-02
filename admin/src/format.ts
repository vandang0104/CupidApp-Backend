import type { Gender } from "./types";

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

export const fmtDateTime = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : "—");
export const fmtDate = (iso: string | null) => (iso ? dateOnly.format(new Date(iso)) : "—");
export const fmtNumber = (n: number) => n.toLocaleString("vi-VN");

export const genderLabel = (g: Gender | null) => (g === "MALE" ? "Nam" : g === "FEMALE" ? "Nữ" : g === "OTHER" ? "Khác" : "—");
