# Kế hoạch pilot 6–15 người, chưa triển khai
## Phương án
Một dịch vụ HTTPS cho React build và FastAPI. Chọn Render Free cho demo ngắn nếu không có ngân sách, chấp nhận khởi động nguội và đĩa tạm. Cloud Run theo request là phương án khi được phép mở billing và quản lý chi phí. Không có cam kết miễn phí lâu dài. Không chạy ứng dụng này trên HPC login node.

Neon PostgreSQL cho metadata, phân công, nhãn, quyết định, phiên bản. Dùng endpoint pooler, TLS và biến bí mật STUDIO_DB ở server. Không đặt URL trong frontend. Không tạo tài khoản hay nhập dữ liệu thật trước khi được phép. 100 CU-giờ tương đương 400 giờ ở 0,25 CU, tùy tải. Giảm số lần ghi bằng cách gộp nháp trên máy, lưu thay đổi nhỏ kèm revision và giữ nguyên các lần nộp. v0.1 hiện vẫn ghi snapshot mỗi lần lưu.

Ảnh lưu bucket riêng tư R2 Standard, chỉ cấp URL GET ngắn hạn theo quyền assignment. Không bật endpoint đọc công khai. Phải xác minh quyền lưu trữ ngoài trường trước khi upload. Mẫu 24 ảnh PNG có 11.579.408 byte. Ngoại suy 11.000 ảnh cùng cỡ khoảng 5,31 GB, chưa gồm thumbnail, backup hay ảnh thay thế. Đo theo manifest thật trước khi quyết định. Có thể vượt hạn mức, không tự mở thanh toán.

## Điều kiện triển khai
- Không đưa server.py bản mô phỏng lên Internet. Bỏ chuyển vai tự do, xác thực theo tài khoản mời, phân quyền theo assignment từ server, cô lập cache theo tài khoản và xóa khi logout. Không dựa vào header X-Actor do client gửi. Tách quyền xem ảnh, prompt và proposal. HTTPS, quản lý bí mật và ghi nhật ký truy cập.
- Chuyển manifest sang bảng phân trang theo batch. Xác minh ảnh khi nhập, không tải kho ảnh lúc khởi động. Chỉ cấp URL sau kiểm tra quyền. Không trả nhãn, gợi ý hoặc metadata thừa cho phiên độc lập.
- Duyệt riêng nếu mở rộng số người gán chính thức vượt A1/A2 hoặc thay CVAT. Công suất 15 người dùng không thay đổi thiết kế khoa học.
- Trước pilot dùng fixture giả, mô phỏng 15 phiên đồng thời, đo p95 khi lưu và chuyển mẫu, xung đột, truy cập chéo, số byte trên mỗi lần lưu, CU-giờ và egress. Chưa chạy kiểm thử tải này. Backup PostgreSQL độc lập và kiểm tra restore trước khi dùng thật.
- Đặt cảnh báo khi đạt 70% và 85% từng hạn mức. Cần giới hạn thực tế ở nhà cung cấp hoặc dừng nhập dữ liệu trước khi hết quota. Cảnh báo không phải trần chi phí.
- Giữ CVAT và export gốc để quay lại. Chưa cho Studio ghi lên nguồn.

[Neon](https://neon.com/pricing) · [R2](https://developers.cloudflare.com/r2/pricing/) · [Render](https://render.com/docs/free) · [Cloud Run](https://cloud.google.com/run/pricing)

## Cập nhật v0.2
Đã thay chọn vai bằng tài khoản, phiên và phân công. Trước khi đưa lên cloud cần tắt thiết lập admin cục bộ, cấu hình domain và HTTPS, kiểm tra cache máy dùng chung, khôi phục tài khoản và đo tải cloud.

## Pilot kỹ thuật local và cấu hình staging

Bản này chưa deploy. Chạy từ thư mục Studio trong virtualenv với requirements.txt và npm ci. Dữ liệu kiểm thử tách riêng khỏi team.sqlite.

- Chạy `python -m unittest discover -s tests/unit -q`, `npm run build`, `npm test`.
- Trên Windows có PostgreSQL 18, chạy riêng `python -m tests.integration.check_postgres` và `python -m tests.integration.check_cloud`. Mỗi lệnh tạo cluster tạm. Bài thứ nhất dùng 15 phiên, mỗi phiên đọc và lưu nháp nhỏ 4 lần qua TestClient. Bài thứ hai mô phỏng HTTPS và R2 trong bộ nhớ. Không dùng số đo này để dự báo độ trễ Internet.
- Chỉ dùng project Neon trống dành riêng cho pilot. Cấu hình STUDIO_DB ở máy quản trị và secret của server, URL PostgreSQL có sslmode=require hoặc verify-full. Chạy `python -m scripts.data.pilot admin` một lần trong terminal riêng để nhập mật khẩu ẩn. Lệnh chỉ tạo tài khoản mới.
- Chuẩn bị bucket R2 private, tắt public access. Đặt R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY theo phạm vi bucket. Dùng khóa ghi riêng tại máy quản trị, server chỉ đọc. Không lưu khóa trong repo, ảnh chụp, lệnh shell hay log.
- Chỉ sau khi xác nhận dữ liệu pilot được phép lên cloud, dùng `python -m scripts.data.pilot upload <manifest> --approved-pilot`. Kiểm tra trước toàn bộ manifest, kể cả prompt và đường dẫn. Không dùng ảnh nghiên cứu mặc định. Lấy STUDIO_PROJECT từ kết quả, hash bao gồm kích thước ảnh và không tự chuyển các phiên local. Ảnh tối đa 32 MiB mỗi tệp.
- Container chạy STUDIO_MODE=cloud. Đặt STUDIO_HOST là hostname chính xác, STUDIO_PROXY_IPS là IP hoặc mạng proxy tin cậy, không dùng dấu sao. Chỉ nhận kết nối qua reverse proxy HTTPS thay thế các header chuyển tiếp, giới hạn dung lượng request và tần suất truy cập. Dùng một worker cho pilot. Kiểm tra /api/session trả setup=false. Xác minh truy cập chéo, backup và phục hồi trước khi mời nhóm. Máy dùng chung cần tách profile vì nháp chưa lưu có thể còn trong IndexedDB.
- Chạy thử với 2–3 tài khoản trước, sau đó 6–15 người. Kiểm tra nháp khi mất kết nối, đăng nhập lại, xung đột hai tab, bàn giao và xuất dữ liệu. Nếu có mất nháp, lộ phiên hoặc sai ảnh thì dừng pilot, ngắt truy cập staging và giữ nguyên CVAT.

### Báo cáo AI cho pilot

`python -m scripts.data.proposals <manifest> <thư-mục-report> <run-id> <manifest-mới>` tạo tệp mới cạnh manifest gốc. Chỉ hỗ trợ assisted pair với report <id>.json theo SPEC-03 và hai trường before_sha256, after_sha256 đã xác minh từ lần chạy mô hình. Report cũ thiếu hash cần bước xác minh độc lập. Công cụ chỉ lấy matching.refined_rescue_objects phía sau, không tự suy diễn nhãn mới hay đổi ontology. Chưa chạy inference hay xác nhận tương thích đầy đủ với dữ liệu nghiên cứu. Giữ riêng bản xuất sandbox.
