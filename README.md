# CloudVideo Sync

Ứng dụng web quản lý và đồng bộ video giữa **Điện thoại và Máy tính** trực tiếp trên **Cloudinary** — không cần database ngoài, hỗ trợ **lên lịch đăng Facebook Reels**, **tự động bình luận đầu tiên (affiliate + Spintax)**, **gắn Banner CTA**, và **lên lịch TikTok hàng loạt**.

## Tính năng chính

### 1. Quản lý & đồng bộ video
- **Phân loại theo thư mục** trên Cloudinary, tự đồng bộ giữa mọi thiết bị.
- **Tải video trực tiếp** từ trình duyệt lên Cloudinary (không bị giới hạn 4.5 MB của Vercel; gói Free Cloudinary tối đa 100 MB/video).
- **Lọc nhanh**: `Tất cả`, `Chưa lên lịch`, `Đã lên lịch`, `Đã đăng` (cho video cũ đã đánh dấu), kèm ô tìm kiếm theo tiêu đề hoặc tên file.
- **Chỉnh tỉ lệ riêng từng video**: `Gốc`, `1:1`, `9:16` (xem trước bằng nền mờ CSS, không tốn credit render).
- **Tải & Copy 1 chạm**: tự copy tiêu đề kèm hashtag và tải video về máy.
- **Ghi chú nhanh (nút ghim góc phải)**: lưu sẵn văn bản/link để copy nhanh, đồng bộ mọi thiết bị.
- **Tối ưu cho điện thoại**:
  - Thẻ video hiển thị trực tiếp **giờ hẹn đăng**, **tên Fanpage** và **trạng thái bình luận tự động** (nếu đã nhập `CRON_SECRET`).
  - Nút **Dán** tiêu đề không tự bật bàn phím khi dán xong.
  - Hàng nút thao tác và caption được tách gọn, tránh bấm nhầm nút xóa.

### 2. Lên lịch đăng Facebook Reels
- Chọn **1 hoặc nhiều Fanpage** cùng lúc, tự nhớ cấu hình (**mẫu bình luận spintax**, **link tiếp thị**, **Banner CTA**) riêng theo từng thư mục và **tự đồng bộ giữa PC & điện thoại** qua Cloudinary (riêng danh sách Page đang nhớ trên trình duyệt).
- Hỗ trợ lên lịch từ **thẻ video đã lưu** hoặc bật công tắc **Lên lịch FB luôn sau khi tải lên**.
- **Tự nhận diện video dọc** để chọn sẵn *Giữ nguyên gốc*, hạn chế render `9:16` thừa.
- Tùy chọn **tự xóa bản tạm trên Cloudinary** sau khi Facebook tải video xong để tiết kiệm dung lượng.

### 3. Banner CTA & Ngón tay click động
- Mở qua nút **Banner CTA** (trên máy tính) hoặc biểu tượng **mắt (CTA)** trên từng thẻ video / popup lên lịch.
- Chỉnh nội dung, màu nền, vị trí, kích thước, góc xoay và lật ngang GIF ngón tay trực tiếp trên khung preview `9:16`.
- Cấu hình lưu **riêng theo từng thư mục** và **tự đồng bộ giữa PC & điện thoại** qua Cloudinary (kế thừa vị trí/màu/GIF mặc định nhưng thư mục mới chưa cài đặt sẽ tự tắt CTA để không dính nội dung của thư mục khác).

### 4. Auto-Comment & Hàng đợi bình luận
- Tự động đăng bình luận đầu tiên (kèm link tiếp thị) khoảng **90 giây sau giờ hẹn đăng**.
- Hỗ trợ xoay vòng nội dung **Spintax**: `{câu 1|câu 2|câu 3}`.
- Mở nút **Hàng đợi** để lọc (`Đang chờ`, `Thiếu link`, `Đã xong`, `Lỗi`), lọc/gom cụm theo Page, sửa gắn bổ sung link, hủy/xóa hoặc bấm **Quét ngay**.
- Khi **Xóa** mục đã bình luận xong (các bài lên lịch mới có lưu `cloudinaryPublicId`), popup xác nhận có tùy chọn **Xóa luôn video trên Cloudinary** — tự động khóa nếu còn Fanpage khác đang chờ bình luận cùng video.

### 5. Lên lịch TikTok hàng loạt
Gồm 3 mục trong menu bên trái (**Lên lịch TikTok**):
- **Tải & Lên lịch bulk**: dán nhiều link TikTok, lấy video không watermark qua API bên thứ 3 (mặc định `tikwm`) và lên lịch thẳng sang Facebook Reels mà không cần tải lại lên Cloudinary.
- **Cấu hình API**: tùy chỉnh nguồn API, mẫu bình luận, link và khung giờ mặc định.
- **Lịch sử tải TikTok**: xem lại hoặc xóa lịch sử đã lên lịch (lưu tối đa 200 mục trong 30 ngày).

## Hướng dẫn sử dụng nhanh

1. **Tải video mới**: chọn thư mục → tab **Tải lên** → chọn video → bấm **Dán** để lấy tiêu đề → (tùy chọn) bật tự nối hashtag hoặc lên lịch FB luôn → bấm tải lên.
2. **Xem lịch & đăng thủ công**: vào tab **Đã lưu**, dùng bộ lọc để xem tất cả / bài chưa lên lịch / bài đã lên lịch / bài đã đăng cũ. Trên mỗi thẻ có thể bấm **Tải & Copy**, **Lên lịch FB** hoặc **CTA**.
3. **Theo dõi bình luận tự động**: bấm **Hàng đợi**, nhập mã `CRON_SECRET` một lần để lưu trên trình duyệt. Sau đó ứng dụng sẽ tự hiện nhãn trạng thái bình luận (`Chờ CMT`, `Thiếu link`, `CMT lỗi`, `Đã CMT`) ngay trên thẻ video.

## Mẹo tiết kiệm credit Cloudinary

- **Xem trước video** và **chỉnh Banner CTA** hoàn toàn dùng video gốc + CSS, không tốn credit transform.
- Video đã là **tỉ lệ dọc**, nên để **Giữ nguyên gốc** khi lên lịch Facebook Reels.
- Nếu tải video lên chỉ để lên lịch Facebook rồi bỏ, bật tùy chọn **tự xóa bản tạm Cloudinary**.
- Nút **Tải & Copy** mặc định tái sử dụng cùng URL chuyển đổi với Facebook Reels (chỉ fallback `fl_attachment/` nếu tải lỗi) để tránh tạo 2 bản video trùng nhau.
- Hạn chế đổi nhỏ vị trí/chữ CTA cho từng bài vì mỗi kiểu CTA khác nhau sẽ khiến Cloudinary tạo thêm 1 bản video mới.
- Thư mục chưa cấu hình Banner CTA riêng sẽ mặc định **tắt**, tránh render CTA nhầm và tốn credit thừa.

## Triển khai lên Vercel

### Bước 1: Chuẩn bị Cloudinary
1. Vào **Cloudinary Dashboard** và copy `Cloud Name`, `API Key`, `API Secret`.
2. Vào **Settings → Upload → Upload presets → Edit** preset loại **Unsigned**:
   - **Để trống hoàn toàn** ô `Folder` (hoặc `Asset folder` nếu dùng Dynamic Folders).
   - Bấm **Save** và copy tên preset.

### Bước 2: Cấu hình biến môi trường trên Vercel
Vào **Project → Settings → Environment Variables**, thêm các biến sau:

| Biến | Bắt buộc | Mô tả |
| --- | :---: | --- |
| `CLOUDINARY_CLOUD_NAME` | Có | Cloud Name trên Cloudinary |
| `CLOUDINARY_API_KEY` | Có | API Key trên Cloudinary |
| `CLOUDINARY_API_SECRET` | Có | API Secret trên Cloudinary |
| `CLOUDINARY_UPLOAD_PRESET` | Có | Tên preset Unsigned (đã để trống ô Folder) |
| `CLOUDINARY_ROOT_FOLDER` | Không | Thư mục gốc trên Cloudinary (mặc định: `video-upload`) |
| `FB_PAGES_JSON` | Khi dùng FB | Mảng JSON danh sách Page: `[{"id":"...","name":"...","token":"..."}]` |
| `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, `FB_PAGE_NAME` | Tùy chọn | Dùng thay `FB_PAGES_JSON` nếu chỉ kết nối 1 Page |
| `FB_GRAPH_VERSION` | Không | Phiên bản Facebook Graph API (mặc định: `v27.0`) |
| `FB_CTA_HAND_PUBLIC_ID` | Không | Public ID ảnh GIF ngón tay mặc định trên Cloudinary |
| `CRON_SECRET` | Khuyến nghị | Mã bảo vệ endpoint `/api/auto-comment` |
| `TIKTOK_API_URL` | Không | URL API lấy video TikTok (mặc định: `https://www.tikwm.com/api/`) |

> **Lưu ý:** Token Fanpage cần quyền đăng Reels và `pages_manage_engagement` (nếu dùng auto-comment). Sau khi thêm/sửa biến môi trường, vào **Deployments → Redeploy**.

### Bước 3: Bật lịch chạy Auto-Comment (Cron)
Tạo lịch gọi định kỳ mỗi **5–10 phút** (ví dụ trên [cron-job.org](https://cron-job.org)):

```text
GET https://<ten-mien-cua-ban>/api/auto-comment?secret=<CRON_SECRET>
```

Khi chưa có bài nào tới giờ, endpoint trả về ngay và không tốn lượt gọi Facebook API.

## Chạy thử trên máy local

Yêu cầu Node.js (không cần cài package npm). Tạo file `.env.local` với các biến ở bảng trên, sau đó chạy:

```bash
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

## Cấu trúc dự án

```text
web-upload-video/
├── api/
│   ├── cloudinary.js       # Đồng bộ thư mục, video, metadata, ghi chú nhanh
│   ├── schedule-reel.js    # Lên lịch Facebook Reels, transform 9:16 & Banner CTA
│   ├── auto-comment.js     # Hàng đợi & tự động bình luận đầu tiên (Spintax)
│   └── tiktok-bulk.js      # Quét link TikTok, lưu trạng thái & lên lịch hàng loạt
├── public/
│   ├── index.html          # Giao diện chính (SPA)
│   ├── fb-scheduler.js     # Modal & công tắc lên lịch Facebook Reels
│   ├── comment-queue.js    # Giao diện quản lý hàng đợi Auto-Comment
│   ├── cta-studio.js       # Giao diện chỉnh Banner CTA & ngón tay click
│   ├── tiktok-scheduler.js # Giao diện lên lịch TikTok hàng loạt
│   └── privacy.html        # Trang chính sách quyền riêng tư cho Facebook App
├── dev.js                  # Server chạy local
├── package.json
└── vercel.json             # Cấu hình rewrite route trên Vercel
```

## Lưu ý bảo mật & giới hạn hiện tại

- `CLOUDINARY_API_SECRET` và Page Access Token chỉ nằm trên server, không trả về trình duyệt.
- Các API chỉnh sửa dữ liệu Cloudinary và TikTok hiện chưa có đăng nhập; chỉ nên dùng trên link riêng tư.
- Nên đặt `CRON_SECRET` để tránh người ngoài gọi vào `/api/auto-comment`.
- Tên hiển thị khi đổi tên thư mục hiện chỉ lưu trên trình duyệt (`localStorage`), chưa đồng bộ sang thiết bị khác.
- Trang chính sách quyền riêng tư cho Facebook App nằm tại `/privacy.html`.
