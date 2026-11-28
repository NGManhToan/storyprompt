# Giao diện R2

Một trang làm việc với ba bước: **1 Kịch bản**, **2 Lời thoại & Prompt**, **3 Tạo ảnh**. Danh sách cảnh dùng chung cho cả ba bước; mỗi cảnh có vòng trạng thái 3 cung (kịch bản · prompt · ảnh).

## Nối với tính năng thật

| Phần | Nối vào |
| --- | --- |
| Thả file / chọn file / file mẫu | `useStudio.onFile` → `buildScenes` / `parseSrt` (giữ nguyên). Hiệu ứng phân tích chỉ hiển thị các cue thật từ `parseCues`. Nhận `.srt` và `.txt`; file khác → rung + thông báo lỗi. |
| Bước 1 | `masterScript`, `settings.topic`, `settings.protagonist`, `recut` (tiêu đề / cụm nghĩa / cố định 4–10s), danh sách nhân vật (`addName` / `removeName`), cảnh báo khi parse. |
| Bước 2 · Lời thoại | Sửa trực tiếp, đổi người nói, tách / gộp / thêm / xoá dòng, chỉnh mốc thời gian cảnh. Ghi vào `scene.source/start/end` qua `useStudio.editScene` (lưu checkpoint), nên lượt viết prompt sau dùng lời thoại đã sửa. |
| Bước 2 · Prompt | Ô prompt + tự lưu (`saveEdit`), "AI viết lại" = `run(lastMode, { only })`, sao chép, lưu & cảnh tiếp, xoá, phong cách. |
| Bước 2 · Ảnh | Ảnh người dùng thêm (IndexedDB `stills`): thêm, phóng to, lưu, xoá, chuyển ảnh. |
| Bước 3 | Lưới Google Flow: ảnh đầu của mỗi cảnh hoặc đoạn prompt, % theo trạng thái thật của cảnh (`running` → ước lượng theo thời gian, `accepted/edited` → 100%), chạy / dừng, xuất gói Flow, TXT, CSV. |
| Header | ⌘K (lệnh AI, đi tới bước, tìm cảnh theo lời thoại/prompt), menu ⋯ (chạy, mô phỏng, nhập file, báo cáo, giao diện, cài đặt), nút Xuất. |

## Chưa có API (đang để "Sắp có")

- "Viết lại tự nhiên hơn" và "Dịch sang tiếng Anh" cho lời thoại: server chỉ có `/api/generate` cho pipeline prompt.
- Ứng dụng không tự tạo ảnh. Bước 3 hiển thị ảnh người dùng thêm vào từ Google Flow.

## Phím tắt

⌘K bảng lệnh · ⌘O mở file · ⌘S lưu prompt · ⌘↵ lưu & cảnh tiếp · ⌘⇧S tách dòng · ⌘J gộp dòng.

## Chuyển động

Theo lucianlabs.dev/en/uxui-prompt: 032 viền gạch chạy, 432 tải file, 090 rung báo lỗi, 229 terminal tự gõ, 082 vòng tiến độ, 098 số đếm, 349 tan thành hạt, 075 tiến độ tải, 228 viền phát sáng, 475 popover, 010 nút tách, 037 menu so le, 039 thanh trượt, 390 số lăn, 453 shimmer "đang nghĩ", 458 orb, 319 nền aurora. Tất cả tắt khi bật `prefers-reduced-motion`.

Font: Geist / Geist Mono + Be Vietnam Pro (Google Fonts), dự phòng Inter và font hệ thống. Mặc định nền tối; có nền sáng.
