# Annotra

[Mở Annotra](https://annotra-studio.vercel.app) · [Mã nguồn](https://github.com/karasuma-2401/Annotra) · [Hướng dẫn pilot](docs/PILOT.md)

Bản thử nội bộ hỗ trợ chạy cục bộ và trên cloud. Xem [phạm vi](docs/SPEC-Studio.md) và [kế hoạch dùng chung](docs/CLOUD.md). CVAT vẫn là quy trình chính thức. Chưa dùng để lập GT, báo cáo đồng thuận hay đo PV-human.

## Kiến trúc

Ứng dụng React và API FastAPI dùng chung một repository. Vercel build frontend từ index.html và chuyển tiếp /api đến Azure Container Apps. Neon lưu phiên bản và phân công. R2 lưu ảnh riêng tư. Khi chạy cục bộ có thể dùng SQLite và ảnh trong private.

| Thư mục | Trách nhiệm |
| --- | --- |
| frontend/src/app | Khởi tạo phiên, chuyển màn hình và điều phối editor |
| frontend/src/features | Chức năng theo nhóm người dùng, quản lý công việc, editor, đối chiếu phiên bản và báo cáo |
| frontend/src/shared | Phiên đăng nhập, giao diện dùng chung và tải tệp |
| backend/api | Xác thực, phân công, thông báo, báo cáo và dữ liệu so sánh |
| backend/domain | Kiểm tra dữ liệu và chuyển đổi nhãn |
| backend/services | Quy tắc quyền thao tác và lịch sử các lượt sửa |
| backend/infrastructure | PostgreSQL, SQLite và kho ảnh |
| tests | Kiểm thử đơn vị, tích hợp và trình duyệt |
| scripts | Công cụ dữ liệu, vận hành và launcher Windows |
| infra/azure | Mẫu cấu hình và công cụ triển khai Azure |
| docs | Hướng dẫn pilot, cloud và phạm vi đã duyệt |

Chạy lệnh từ thư mục gốc. Điểm vào backend là backend.server:app, trên Azure dùng backend.aca_entry:app. Docker chỉ sao chép backend và tài sản đã build vào image cuối. CI kiểm tra bản build và chạy kiểm thử với dữ liệu tạo tại chỗ trước khi cập nhật ACA.

## Sử dụng hằng ngày

- Mở **Công việc** để lọc mẫu cần sửa, chờ duyệt hoặc đã hoàn thành. Hai thanh bên ghi nhớ lựa chọn theo tài khoản trên trình duyệt.
- Chuông hiển thị tối đa 50 sự kiện gần nhất. Trạng thái đã đọc lưu riêng trên từng trình duyệt. Tab hiển thị kiểm tra thông báo mỗi 30 giây.
- Mở **Phiên bản → So sánh** để chọn hai bản lưu và bật tắt khung của từng bản. Thành viên chỉ xem các phiên bản của chính mình trong phân công còn hiệu lực. Admin có thể đối chiếu cả hai lượt.
- Trước khi người duyệt mở mẫu, người gán có thể thu hồi. Sau đó dùng yêu cầu mở khóa hoặc để reviewer trả về kèm lý do. Bản đã chốt cần tạo phiên bản mới.

## Mở trên Windows
Chạy scripts/Start-Studio.cmd trong thư mục dự án, mở http://127.0.0.1:8765 và giữ cửa sổ server. Ctrl+C để dừng. Nếu đã chạy, mở thẳng địa chỉ trên. Tệp private chứa ảnh nội bộ, lịch sử và ảnh màn hình. Không chia sẻ hoặc đưa thư mục này vào Git, Docker build context hay hosting công khai.

Để dựng lại trên máy đã có Node 24, Python 3.14 và Edge, chạy từng lệnh trong PowerShell từ thư mục dự án.

    py -m venv .venv
    .venv/Scripts/python.exe -m pip install -r requirements.txt
    npm.cmd ci --ignore-scripts
    npm.cmd run build

Bản mẫu đã có 12 cặp. Khi cần tạo lại trên máy mới, chạy py -m scripts.data.seed với đối số là đường dẫn tuyệt đối tới thư mục final-v2 L200. Chỉ dùng train. Script xác minh checksum và tạo private/fixture/manifest.json. Gợi ý mô phỏng lấy từ nhãn đã review, không phải prediction thật. Các phiên trống không mang gợi ý. Không suy luận chất lượng AI từ bộ này.

## Thử luồng
1. Trên http://127.0.0.1:8765 tải lại tab cũ và đặt mật khẩu admin 12–128 ký tự lần đầu. Dùng máy cá nhân tin cậy. Không mở cổng ra mạng. Admin có thể cấp mã khôi phục cho thành viên.
2. Tạo mã mời theo tên (2–32 ký tự chữ số ASCII, chấm, gạch ngang hoặc gạch dưới) và vai trò. Mã dùng một lần trong 24 giờ. Tạo lại cùng tên và vai trò khi chưa kích hoạt sẽ thay mã. Đăng xuất rồi chọn “Tôi có mã mời” để tự thử, hoặc dùng profile riêng. Phiên đăng nhập có hạn 8 giờ.
3. Admin chọn hàng loạt và giao hai người đã kích hoạt. Hai bước cần quyền gán rồi duyệt. Độc lập cần hai người có quyền gán. Quyền Gán và duyệt cho phép làm cả hai trên các mẫu khác nhau. Chỉ điều chuyển trước lần lưu đầu. Khóa thành viên thu hồi phiên và giữ nguyên công việc. Bấm làm mới để cập nhật.
4. Người gán chỉ nhận mẫu được giao. Chọn lớp dưới ảnh để vẽ hoặc chọn box có sẵn. Dùng V chọn, B vẽ, Shift+kéo để pan, cuộn để zoom, G lưới, H ẩn khung, F đổi ảnh phóng riêng và Esc về hai ảnh. Ctrl+Z và Ctrl+Y hoàn tác và làm lại. Chọn box qua danh sách khi khung chồng nhau.
5. Giữ, sửa hoặc loại gợi ý. Điền thuộc tính. Với đối tượng có sẵn, tạo box Before hợp lệ cùng lớp và chọn liên kết. Vùng khó cần ghi chú. Rà toàn ảnh rồi xem yêu cầu sinh, đánh giá kết quả, Ctrl+Enter để nộp. Lưu nháp không đồng nghĩa với đã nộp.
6. Vào tài khoản người duyệt để kiểm tra mẫu vừa nộp. Nêu kết luận bước 2. Phiên độc lập mở từ ảnh trống và không nhận nhãn người kia. Dữ liệu này dùng để thử phần mềm. Không dùng làm bằng chứng độc lập.
7. Nút tải xuống xuất các bản đã nộp của vai hiện tại. JSON thử nghiệm gồm label, evidence và checksum của records (JSON sắp khóa, UTF-8, không khoảng trắng). Chưa phải gói phát hành SPEC-06.
8. Nếu mất mạng, giữ tab, kiểm tra trạng thái và tải nháp khi có lỗi. Khi có xung đột, lưu bản cục bộ rồi tải lại, không tự gộp. IndexedDB có thể bị trình duyệt xóa. Thời gian chỉ tham khảo, không dùng pilot chính thức.

## Hợp đồng tích hợp
STUDIO_MANIFEST chỉ đến tệp JSON nội bộ đáng tin cậy theo mẫu private/fixture/manifest.json. Mỗi mục gồm id duy nhất, ontology legacy-v1 hoặc v2.1, first A1/A2, mode assisted/blank/independent, images có before và after hoặc real. Mỗi ảnh có file tương đối và sha256. Với assisted cung cấp method, run và proposals gồm side, cls và xy pixel. Không đưa bí mật hay dữ liệu của người gán khác vào manifest. Đổi manifest tạo không gian revision riêng. Tiến trình hiện kiểm tra tất cả ảnh khi khởi động, chỉ thích hợp bộ nhỏ.

GET /api trả phân công. GET /api/task/{id} lấy nháp. PUT cùng đường dẫn nhận Draft theo backend/domain/model.py, query rev và submit. Khóa chính (project, key, actor, rev) chống ghi đè. HTTP 409 yêu cầu đối chiếu phiên bản, 422 yêu cầu sửa dữ liệu. GET /api/export xuất theo vai. Ảnh và yêu cầu sinh được nạp riêng. Xem backend/server.py.

## Kiểm thử và backup
    .venv/Scripts/python.exe -m unittest discover -s tests/unit -v
    .venv/Scripts/python.exe -m tests.integration.check_batch
    npm.cmd test
    .venv/Scripts/python.exe -m scripts.ops.backup

Playwright dùng Edge, cổng 18761 và DB thử mới. Backup mặc định chỉ dành cho SQLite. Script chép DB, thử phục hồi vào bộ nhớ, kiểm tra integrity và tạo SHA-256. Sao lưu thư mục fixture riêng cùng DB. Khi khôi phục, kiểm tra SHA, dùng bản sao mới qua STUDIO_DB, không ghi đè DB gốc. STUDIO_DB mặc định sqlite:///private/team.sqlite. Có thể truyền URL PostgreSQL qua môi trường backend. Dùng database trống riêng vì lúc mở server sẽ tạo bảng revision.


Database nhóm tách khỏi private/studio.sqlite cũ. Bảo vệ backup như database vì có phiên và mật khẩu đã băm. Xem docs/CLOUD.md để cấu hình PostgreSQL. API quản trị /api/team, /api/members và /api/assign dùng phiên admin. Ghi dữ liệu yêu cầu X-Studio bằng 1.
