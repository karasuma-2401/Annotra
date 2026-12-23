# Annotra — pilot kỹ thuật

Mở https://annotra-studio.vercel.app trên laptop. Lần đầu mặc định sáng. Chuyển Sáng hoặc Tối trên thanh trên cùng. Tùy chọn được nhớ theo trình duyệt. Phím ? mở hướng dẫn và danh sách phím tắt trong editor.

## Dữ liệu và quyền

- Không dùng chung profile trình duyệt giữa thành viên. Nháp cục bộ chưa đồng bộ có thể còn trong IndexedDB. Khi thấy xung đột, tải bản nháp trước khi thay bằng bản máy chủ.
- Tài khoản hiển thị 30 bản lưu gần nhất của chính người dùng trên mẫu đang mở. Đổi mật khẩu sẽ kết thúc mọi phiên của tài khoản. Quản trị viên cấp lại mã cho thành viên sau khi kiểm tra danh tính. Mã khôi phục có hạn một giờ, dùng một lần. Cấp lại sẽ vô hiệu hóa ngay mật khẩu cũ và các phiên đang mở.
- Báo cáo dành cho admin. Dữ liệu thời gian lấy từ các lượt đã nộp. Thống kê gợi ý dùng bước đầu của mẫu assisted. Hai phiên độc lập chỉ được so sánh sau khi cả hai đã nộp. Số lượng theo lớp không phải điểm đồng thuận hay kết quả nghiên cứu. Nhật ký hiển thị tối đa 100 thao tác gần nhất.
- Xuất cả hai phiên của mẫu đã hoàn tất, không gộp thành GT. Dữ liệu thử dùng legacy-v1 và AI mô phỏng. Xem docs/data/label-schema.md, docs/specs/SPEC-03-auto-annotation.md và docs/specs/SPEC-04-annotation-protocol.md trong repo nghiên cứu. CVAT vẫn là nguồn chính thức.

## Vận hành từ thư mục Studio trong virtualenv

1. Chạy `python -m scripts.data.dataset private/fixture/manifest.json --batch Pilot` để kiểm tra và sao chép vào private/datasets theo SHA-256. Batch khác tạo phiên bản khác. Không tự kích hoạt phiên bản mới trên server. Chỉ đưa dữ liệu pilot đã duyệt vào công cụ. Không trỏ tới split test.
2. Để kiểm tra JSON quản trị, chạy `python -m scripts.data.dataset <manifest-đúng-phiên-bản> --verify <tệp-json>`. Công cụ tính lại manifest chuẩn R2 từ bản cục bộ và kích thước ảnh đã xác minh nếu hash đầu vào khác.
3. Chạy `python -m scripts.ops.backup_neon` trên Windows với PostgreSQL 18. Bản sao nằm ở private/backups. Dùng `python -m scripts.ops.backup_neon <tệp.dpapi>` để kiểm tra lại checksum và restore vào PostgreSQL tạm trên localhost. Bản mã hóa gắn với tài khoản Windows hiện tại, chưa thay thế bản sao ngoại vi. Không chứa ảnh, nhãn ngoài Neon hoặc token phiên. Không ghi đè production.
4. Khi rollback, dùng deployment Vercel ngay trước phiên bản này và revision ACA rescuepair-studio--0000004. Không đổi STUDIO_PROJECT. Đảm bảo phiên bản cũ còn khả dụng trước khi chuyển lưu lượng.

## Điều phối batch thử

- Chạy `python -m tests.integration.check_batch` trong virtualenv để kiểm tra ba cặp mẫu trong SQLite tạm. Kịch bản tạo tài khoản thử nội bộ rồi dọn thư mục sau khi chạy.
- Để tạo lô calibration, dùng manifest riêng đã rà soát, chỉ gồm mẫu phát triển có split pilot, train hoặc dev và không có subsets. Chạy `python -m scripts.data.dataset manifest.json --batch Calibration --calibration`. Bản sao này loại bỏ đề xuất và thông tin lần chạy, chuyển mọi mẫu sang gán độc lập. Giữ riêng manifest nguồn. Không dùng cùng ảnh cho cả calibration và đánh giá.
- Để nhập lô thường, dùng `python -m scripts.data.dataset manifest.json --batch Pilot`. Dùng manifest trong private/datasets/<version>/manifest.json cho chức năng kiểm tra trên web. Thao tác trên web chỉ kiểm tra metadata. CLI kiểm tra tệp ảnh và checksum. Đổi STUDIO_MANIFEST khi chạy máy chủ cục bộ để mở phiên bản đã chuẩn bị. Không đổi project cloud trong pilot.
- Trong Điều phối, xem trước người được giao trước khi áp dụng. Hệ thống chỉ ghép người có quyền và đã kích hoạt cho mẫu chưa giao. Mẫu không ghép được vẫn chờ. Khi một thành viên không thể tiếp tục, chọn **Chuyển giao** trên mẫu đã bắt đầu, chọn lượt chưa nộp, người nhận và lý do. Người nhận phải đang hoạt động, có đúng vai trò và chưa lưu mẫu đó. Lượt tuần tự sao chép nháp gần nhất trên máy chủ và yêu cầu quét lại ảnh. Lượt độc lập bắt đầu lại, không lộ nháp cũ. Bản lưu cũ vẫn còn trong cơ sở dữ liệu.
- Sau cả hai lượt nộp, đối chiếu từng box và thuộc tính. Có thể chọn một bản hoặc ghép theo box. Bản nền cung cấp thông tin cấp ảnh. Khi ghép, giữ đúng một quyết định cho từng đề xuất, kể cả quyết định từ chối, và kiểm tra liên kết Before. Nếu cả hai bản đều thiếu box cần thiết, để mở. Không thể hoàn tác sau khi chốt trong giao diện. Hai bản gốc được giữ nguyên bên cạnh bản đã chọn.
- Tải lại các bản xuất cũ nếu gặp lỗi checksum. Giữ nguyên tệp vừa tải, không dùng công cụ định dạng lại JSON trước khi kiểm tra. Lệnh xác minh bên dưới dành cho hai bản xuất quản trị.
- Chỉ tải bản khóa sau khi chốt tất cả. Dùng `python -m scripts.data.dataset manifest.json --verify export.json` với đúng manifest đã chạy để kiểm tra. Kết quả dùng cho sandbox, không thay thế nhãn nghiên cứu. Checksum phát hiện sai lệch dữ liệu, không chứng minh danh tính người tạo.
