# Tự chạy StoryPrompt khi đăng nhập Windows

Không cần quyền quản trị. Ứng dụng tự mở server (`127.0.0.1:47230`), cổng đăng nhập (`127.0.0.1:47231`) và Cloudflare Quick Tunnel. Cửa sổ được ẩn.

## Bật

1. Cài [Node.js 20+](https://nodejs.org/) và `cloudflared` (`winget install Cloudflare.cloudflared`) nếu chưa có.
2. Mở thư mục repo rồi chạy `npm run autostart:install`, hoặc nhấp đúp `install-autostart.cmd`.
3. (Tuỳ chọn) Chạy ngay không cần đăng nhập lại: `npm run start-local`.

Lối tắt nằm ở thư mục Startup của tài khoản Windows:

`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\StoryPrompt-autostart.vbs`

Lần đăng nhập sau, app tự bật. Link hiện tại luôn nằm ở `public-link.txt` và trên thanh "Link chia sẻ" trong app. Mật khẩu không hiện trong app; nó nằm ở dòng `STORYPROMPT_ACCESS_PASSWORD` trong `.env`.

## Tắt

Nhấp đúp `disable-autostart.cmd` hoặc chạy `npm run autostart:uninstall`. Lối tắt bị gỡ, lần đăng nhập sau sẽ không tự mở nữa.

Việc đang chạy (server, đường hầm) **vẫn giữ nguyên**. Muốn tắt hẳn: kết thúc tiến trình `start-local` (Task Manager, `node … scripts\start-local.ts`). **Không đóng Chrome của Flow** nếu đang tạo ảnh.

## An toàn khi chạy trùng

Nếu server hoặc `npm run share` đã chạy, `start-local` không mở thêm bản thứ hai. Nếu đã có một `start-local` khác, lệnh mới sẽ thoát ngay.

## Lưu ý

- Máy phải bật, đã đăng nhập Windows, có mạng, và không ngủ thì đường link mới dùng được.
- Link `trycloudflare.com` **đổi mỗi lần tunnel khởi động lại**.
- Server chỉ lắng nghe `127.0.0.1` (không mở cổng 47230 ra wifi). Máy khác phải vào bằng link công khai và mật khẩu.
- Log tự chạy ghi ở `autostart.log` (đã gitignore). File này không chứa mật khẩu.

## Cổng

- `127.0.0.1:47230`: server app (đặt bằng `STORYPROMPT_PORT`, mặc định 47230 để không trùng `npm run dev` ở 47222).
- `127.0.0.1:47231`: cổng đăng nhập, chỉ máy này và Cloudflare Tunnel nối vào được.
