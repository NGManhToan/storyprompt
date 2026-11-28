import { fileURLToPath } from "node:url";
import { installAutostart, isAutostartInstalled, uninstallAutostart, windowsStartupDir } from "./autostart.js";

/**
 * Bật / tắt tự chạy StoryPrompt khi đăng nhập Windows (thư mục Startup, không cần quyền admin).
 *   npm run autostart:install
 *   npm run autostart:uninstall
 * Không in mật khẩu. Không đụng tới job Flow đang chạy.
 */
const uninstall = process.argv.includes("--uninstall") || process.argv.includes("uninstall");
const startup = windowsStartupDir();
if (!startup) {
  console.error("Không tìm thấy thư mục Startup (thiếu APPDATA). Chỉ hỗ trợ Windows.");
  process.exit(1);
}

if (uninstall) {
  const result = uninstallAutostart(startup);
  console.log(result.removed ? `[autostart] Đã gỡ: ${result.path}` : "[autostart] Không có lối tắt nào để gỡ (đã tắt sẵn).");
  console.log("[autostart] Việc đang chạy (server, đường hầm) vẫn giữ nguyên. Muốn tắt hẳn thì đóng cửa sổ start-local hoặc kết thúc tiến trình node scripts/start-local.ts — không đóng Chrome của Flow.");
} else {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const { path } = installAutostart(root, startup);
  console.log(`[autostart] Đã bật tự chạy khi đăng nhập Windows: ${path}`);
  if (isAutostartInstalled(startup)) console.log("[autostart] Lần đăng nhập sau, server và đường link sẽ tự bật (cửa sổ ẩn). Chạy npm run autostart:uninstall để tắt.");
}
