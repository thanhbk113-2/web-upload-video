# CloudVideo Sync (Vercel + Cloudinary)

Phiên bản nâng cấp tự động **đồng bộ 2 chiều giữa Điện thoại và Máy tính** trực tiếp trên Cloudinary — **không cần database ngoài (Firebase/Supabase)**, không cần xuất/nhập JSON, không lộ API Secret ra trình duyệt.

## Cấu trúc project

```text
cloudvideo-vercel/
├── api/
│   └── cloudinary.js    # Vercel Serverless Function (đồng bộ folder, video, tiêu đề, xóa)
├── public/
│   └── index.html       # Giao diện CloudVideo Sync (upload trực tiếp lên Cloudinary)
├── package.json
├── vercel.json
└── README.md
```

## Hướng dẫn triển khai lên Vercel (3 phút)

### Bước 1: Lấy 4 thông số trên Cloudinary

1. Vào **Dashboard** → copy:
   - `Cloud Name`
   - `API Key`
   - `API Secret`
2. Vào **Settings → Upload → Upload presets → Edit** preset `Unsigned` của bạn:
   - **Xóa trống ô `Folder` (để trắng hoàn toàn)** _(nếu dùng Dynamic Folders thì xóa trống `Asset folder`)_.
   - **Bấm nút `Save` màu xanh dương ở góc trên bên phải.**
   - Copy tên **Upload Preset**.

### Bước 2: Đưa code lên Vercel

1. Giải nén file `cloudvideo-vercel.zip`, đẩy toàn bộ thư mục lên một repository GitHub (hoặc upload bằng Vercel CLI).
2. Vào **Vercel → Project → Settings → Environment Variables**, thêm 5 biến sau:
   - `CLOUDINARY_CLOUD_NAME` = Cloud Name của bạn (ví dụ `deeesqyam`)
   - `CLOUDINARY_API_KEY` = API Key của bạn
   - `CLOUDINARY_API_SECRET` = API Secret của bạn
   - `CLOUDINARY_UPLOAD_PRESET` = tên preset Unsigned của bạn (ví dụ `vwx790fm`)
   - `CLOUDINARY_ROOT_FOLDER` = `video-upload` _(tùy chọn)_
3. Vào tab **Deployments** → bấm **Redeploy**.

## Cách hoạt động đồng bộ

- **Mở trên điện thoại hoặc máy tính bất kỳ:** Web tự gọi `/api/cloudinary?action=sync` để lấy toàn bộ **thư mục con** và **video** trong `CLOUDINARY_ROOT_FOLDER` về ngay lập tức.
- **Tải video lên:** Trình duyệt tải **trực tiếp** lên Cloudinary (không bị giới hạn 4.5 MB của Vercel Serverless) và gắn tiêu đề (kèm hashtag nếu bật) vào metadata `context.caption` của video trên Cloudinary.
- **Sửa tiêu đề / Tạo thư mục / Xóa video:** Cập nhật thẳng lên Cloudinary để thiết bị kia bấm **Đồng bộ** là thấy ngay.
