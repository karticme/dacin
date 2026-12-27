export { cn } from "cn";
export {
  fetchAndCacheProfile,
  getProfile,
  clearProfileCache,
} from "@/lib/profile";

export const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform?.toLowerCase().includes("mac");

export const isWindows =
  typeof navigator !== "undefined" &&
  navigator.platform?.toLowerCase().startsWith("win");
