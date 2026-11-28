# Design system

Token nằm trong `src/styles.css`.

| Thuộc tính | Giá trị |
| --- | --- |
| Nền | `#F6F5F0` |
| Thẻ | `#FFFFFF` |
| Primary | `#456B50` |
| Selected | `#E8EFE3` |
| Chữ chính | `#202720` |
| Chữ phụ | `#737B72` |
| Font | Inter |
| Cỡ nội dung | 14.5px |
| Cỡ tiêu đề cảnh | 24px |
| Bo góc | 12–16px |
| Cao nút | 36px |
| Khoảng cách thẻ | 16px |
| Padding thẻ | 16px |
| Rail icon | 68px |
| Cột cảnh | 280–320px |
| Header | 64px |
| Icon | `lucide-react`, 16–20px |
| Chuyển động | 180ms, tắt khi `prefers-reduced-motion` |

Trạng thái cảnh: chờ dùng nền xám, hoàn thành dùng xanh lá, cần kiểm tra dùng vàng.

## Cập nhật chuẩn hóa UI

- Palette trong `src/styles.css` khớp bảng trên. Chữ phụ đậm hơn (`#5F685E`) để đạt tương phản AA; nút chính dùng màu đặc `#456B50` thay gradient.
- Hình học vẫn theo `design-reference` (đơn vị `--u` co giãn theo viewport), nhưng cỡ chữ có sàn 11–12.5px.
- Trạng thái cảnh dùng cùng bộ màu cho chấm, pill và icon thống kê: chờ (xám), xong (xanh lá), cần kiểm tra (vàng).
- Dưới 900px trang chuyển sang một cột, rail icon thành thanh ngang (vẫn có Cài đặt, Báo cáo).
- Hộp thoại xác nhận, ảnh phóng to và báo cáo là modal căn giữa có lớp phủ.
