# SPEC-Studio v0.1
Phạm vi được trưởng nhóm duyệt trực tiếp trong chat. Bản thử nghiệm nội bộ trên bản sao, không thay thế SPEC-04, không phát hành dữ liệu. Không thay đổi spec trong repo gốc.

## Nghiệp vụ
- A1 và A2 gán và kiểm tra theo thứ tự được giao. Bản nộp thứ nhất bất biến. Phiên độc lập chỉ nhận ảnh và nhãn của chính mình. Lưu hai bản riêng, không tự phân xử.
- Editor hai ảnh hoặc ảnh đơn, quét toàn ảnh, zoom, box, ghi chú, quyết định từng gợi ý. Chỉ xem yêu cầu sinh khi kết luận. Tham chiếu A:/aeroeyes-dataset/docs/data và SPEC-03,04,09 cho ngữ nghĩa.
- Nháp lưu có số phiên bản. Nộp chỉ thành công khi server chấp nhận. Xuất JSON thử nghiệm theo phiên kèm SHA-256.

## Kiến trúc và giao diện
React, TypeScript, SVG, Radix Themes. Thanh công cụ gọn, hai ảnh trung tâm, danh sách trái và inspector phải thu gọn, điều khiển bằng bàn phím. FastAPI + SQLAlchemy. SQLite cho thử nghiệm cá nhân, PostgreSQL qua URL cấu hình riêng. Tệp ảnh cục bộ tách khỏi bundle web.
## Nghiệm thu
Thử round trip import/export, sửa box, từ chối, kiểm tra thiếu trường, nộp hai bước, cô lập phiên, xung đột phiên bản, đóng và mở lại. Không tính đồng thuận hoặc đánh giá test. Chờ duyệt UI và ADR trước khi thay CVAT.
## Mở rộng v0.2 theo yêu cầu trực tiếp của người dùng
Pilot kỹ thuật cục bộ với tài khoản, phân quyền và phân công theo lô cho nhóm 6–15. Giữ hai người khác nhau cho mỗi mẫu. Không thay đổi protocol nghiên cứu. Giữ nguyên database v0.1.
