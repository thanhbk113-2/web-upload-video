# AGENTS.md — CloudVideo Sync

## Tổng quan
App quản lý/đồng bộ video theo thư mục trên Cloudinary và lên lịch đăng Facebook Reels + auto-comment affiliate + import TikTok hàng loạt.
- **Stack**: Vanilla HTML/JS + Tailwind CDN + Lucide Icons CDN (zero build step, zero npm dependencies). Backend là Vercel Serverless Functions (Node.js CommonJS).
- **Không dùng database ngoài**: toàn bộ dữ liệu (folder, video metadata, ghi chú, hàng đợi comment) lưu trực tiếp trên Cloudinary.
- **Deploy**: Vercel (`vercel.json` rewrite `/api/(.*)` → `/api/$1`, `/(.*)` → `/public/$1`).
- **Chạy local**: `npm run dev` → `node dev.js` (`http://localhost:3000`, tự đọc `.env.local`).

## Cấu trúc file
- `dev.js` — HTTP server local map 4 route `/api/*` + serve static từ `public/`.
- `vercel.json` — rewrites cho Vercel.
- `package.json` — chỉ có script `dev`, không dependencies.
- `api/cloudinary.js` — API đồng bộ Cloudinary (GET `config`, `sync`, `get_notes`, `get_cta`; POST `create_folder`, `update_title`, `update_ratio`, `delete_video`, `delete_folder`, `save_notes`, `save_cta`; dùng chung helper `loadRawJson`/`saveRawJson` và `sanitizeCtaEntry`/`sanitizeStringMap`; đã bỏ endpoint `toggle_posted`).
- `api/schedule-reel.js` — Facebook Reels Graph API (GET `pages`; POST lên lịch 1 hoặc nhiều Fanpage, transform 9:16 nền mờ + overlay CTA/GIF ngón tay, chờ Cloudinary HEAD ready, tùy chọn tự xóa bản tạm sau khi FB upload xong, đưa first comment vào queue kèm `cloudinaryPublicId` rỗng nếu đã tự xóa, dùng chung thumbnail `so_0,w_640,q_auto/`).
- `api/auto-comment.js` — Hàng đợi bình luận đầu tiên hỗ trợ spintax `{a|b|c}`. GET/POST mặc định quét bài tới hạn (`scheduledAt + 90s`); `action=list|update|delete` (`delete` nhận thêm `deleteVideo` để xóa video Cloudinary khi đã `commented`, có `cloudinaryPublicId`, và không còn Page khác pending cùng video; trả `502` giữ item nếu Cloudinary lỗi, vẫn dọn item nếu `not_found`). Bảo vệ bằng `CRON_SECRET` (query `secret` hoặc `Bearer`). Export thêm `enqueueComments`, `resolveSpintax`, `getDeleteVideoBlockReason`.
- `api/tiktok-bulk.js` — Quét link TikTok qua API bên thứ 3 (`tikwm`), lưu cấu hình & lịch sử `_cloudvideo_tiktok.json`, gọi `schedule-reel.js` hàng loạt (`GET status|get_state`; `POST resolve|upload_cloudinary|save_state|schedule_bulk`).
- `public/index.html` (~3195 dòng) — SPA chính: sidebar folder, upload trực tiếp trình duyệt → Cloudinary (né giới hạn 4.5MB Vercel; `scheduleAfterUpload` đã truyền `cta`), filter (`all|unscheduled|scheduled|posted`; đã bỏ nút đánh dấu Đã đăng/Chưa đăng & lọc `unposted`, thay bằng `unscheduled` = `Chưa lên lịch`, URL cũ `?filter=unposted` fallback về `all`), ratio per-card (`original|1:1|9:16`; preview dùng video gốc + nền mờ CSS, tải qua `fetch().blob()` bỏ `fl_attachment/` mặc định để dùng chung transform FB Reels, lỗi mới fallback), `pendingAutoplayVideoId` đảm bảo `<video>` chỉ `autoplay` khi bấm nút Play (không tự phát lại khi `onScheduled`/đổi tỉ lệ/render lại lưới), thẻ video gắn `data-folder-id`/`data-folder-name` cho CTA Studio, mobile tách hàng nút xuống dưới (`delete-video-btn` đẩy `ml-auto`), caption mobile xếp dọc, dải giờ lên lịch + tên Page + pill trạng thái auto-comment `.video-schedule-strip` (nghe `cloudvideo:comment-queue-updated` & `cloudvideo:video-deleted`), `initAndSync()` gọi `CloudVideoCtaStudio.syncFromCloud()` song song `loadNotesFromCloud(false)`, `renderAll()` gọi `CloudVideoCtaStudio.refreshTriggerDot(activeScope)`, `#statusPill` ẩn trên mobile, toast `bottom-20` tránh nút pin ghi chú, nút Dán `#pasteTitleBtn` không auto-focus khi dán OK/clipboard trống (chỉ focus ở nhánh `catch`), đã bỏ nút `Bỏ dấu _ / -`, edit title + auto hashtag, tải & copy 1 chạm, floating quick notes (`_cloudvideo_notes.json`), query-string routing (`window.CloudVideoRoute` + `popstate`).
- `public/fb-scheduler.js` (`?v=18`) — Modal lên lịch từ thẻ video (tự nhận diện video dọc `height > width * 1.1` để chọn sẵn `original`, kèm ghi chú `#fbSchedRatioAutoNote`) + toggle "Lên lịch FB luôn sau khi tải lên" trong tab Upload; nhớ page/link/spintax template **và CTA** riêng theo từng folder (`localStorage`: `cloudvideo_fb_cta_by_folder_v1`, `cloudvideo_fb_spintax_by_folder_v1`, `cloudvideo_fb_link_by_folder_v1`; đồng bộ Cloudinary qua `CloudVideoCtaStudio.pushToCloud({ immediate: true })` khi lưu mẫu/link/lên lịch; folder chưa cấu hình CTA tự tắt `enabled: false` tránh dính chữ & render thừa; nghe `cloudvideo:cta-updated` kể cả `fromCloud`). Global: `window.CloudVideoFbScheduler` (export thêm helper spintax dùng chung với TikTok).
- `public/comment-queue.js` (`?v=10`) — Nút "Hàng đợi" trên header + modal `max-w-4xl` quản lý `_cloudvideo_comment_queue.json` (lọc `all|pending|nolink|done|failed`, pill lọc theo Page có badge cảnh báo thiếu link/lỗi, gom cụm thu gọn/mở theo Page, hàng gọn 2 dòng + chip link mở tab mới, bấm `Xem` bung spintax & Video ID, sort tăng dần theo giờ (nhỏ → lớn) cho mọi tab, sửa gắn link, hủy/xóa — mục đã CMT xong có `cloudinaryPublicId` mở popup xác nhận kèm checkbox "Xóa luôn video trên Cloudinary" và khóa nếu còn Page khác đang chờ CMT, phát `cloudvideo:video-deleted` khi xóa video OK, quét ngay, lưu `CRON_SECRET` ở `localStorage`), tự `prefetchQueueSilent()` khi đã lưu secret và phát `cloudvideo:comment-queue-updated`. Global: `window.CloudVideoCommentQueue` (`open`, `close`, `getStatusForVideo`).
- `public/cta-studio.js` (`?v=10`) — Nút "Banner CTA" trên header (`hidden sm:inline-flex` trên mobile để đỡ chật; chấm cam đổi theo folder đang mở; vẫn mở từ nút mắt "CTA" trên mỗi thẻ video & modal lên lịch); modal preview 9:16 Safe Zone với video thật + badge thư mục đang chỉnh (`#ctaStFolderBadge`), lưu riêng theo folder & **đồng bộ Cloudinary `_cloudvideo_cta.json`** (gồm `default`, `byFolder`, `spintaxByFolder`, `linkByFolder`, cờ `hasFolderPrefs`; tự động migration 1 lần nếu cloud trống/cũ mà local có dữ liệu; so hash tránh POST thừa; debounce `1.2s` khi sửa từ `fb-scheduler.js`) và phát `cloudvideo:cta-updated`. Global: `window.CloudVideoCtaStudio` (`open`, `close`, `loadSettings`, `saveSettings`, `refreshTriggerDot`, `syncFromCloud`, `pushToCloud`).
- `public/tiktok-scheduler.js` (`?v=16`) — Giao diện riêng "Lên lịch TikTok" (3 sub-tab: `bulk|api|history`), lên lịch trực tiếp bằng URL TikWM (bỏ qua upload Cloudinary), chọn nhiều khung giờ theo từng video, đồng bộ link ↔ danh sách video, tự tách các link dính cùng 1 dòng trên mobile (`splitUrlLines` / `normalizeGluedUrls` ở `input` & `paste`), auto-comment spintax giống `fb-scheduler.js`, cache localStorage + lưu `_cloudvideo_tiktok.json` trên Cloudinary (TTL 5 phút, so hash tránh ghi thừa), xóa lịch sử. Global: `window.CloudVideoTikTokScheduler`.
- `public/privacy.html` — Trang chính sách quyền riêng tư cho Facebook App.
- `README.md` — Hướng dẫn sử dụng, mẹo tiết kiệm credit Cloudinary, triển khai Vercel & bảng biến môi trường.

## Lưu trữ trên Cloudinary
- Video lưu trong `<CLOUDINARY_ROOT_FOLDER>/<folderSlug>/` (mặc định root: `video-upload`).
- Metadata video lưu trong `context` (dùng base64 cho field tiếng Việt/emoji để né lỗi Cloudinary 4-byte UTF-8): `caption`, `caption_b64`, `filename`, `filename_b64`, `posted`, `aspect_ratio`, `fb_reel_id`, `fb_pages`, `fb_pages_b64`, `scheduled_at`.
- Ghi chú nhanh: raw JSON `<rootFolder>/_cloudvideo_notes.json`.
- Cấu hình theo thư mục (Banner CTA, mẫu spintax, link affiliate): raw JSON `<rootFolder>/_cloudvideo_cta.json`.
- Hàng đợi auto-comment: raw JSON `<rootFolder>/_cloudvideo_comment_queue.json` (giữ item hoàn tất 30 ngày, retry tối đa 5 lần, tự bỏ qua nếu FB báo video đã xóa).
- Cấu hình & lịch sử TikTok: raw JSON `<rootFolder>/_cloudvideo_tiktok.json` (giữ 200 item / 30 ngày).

## Biến môi trường
- **Bắt buộc (Cloudinary)**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_PRESET` (Unsigned, để trống ô Folder).
- **Tùy chọn (Cloudinary)**: `CLOUDINARY_ROOT_FOLDER` (mặc định `video-upload`).
- **Facebook Reels**: `FB_PAGES_JSON` (`[{"id","name","token"}]`) hoặc fallback 1 page `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, `FB_PAGE_NAME`; `FB_GRAPH_VERSION` (mặc định `v27.0`); `FB_CTA_HAND_PUBLIC_ID` (mặc định `1798231067826_uhwfv7`).
- **Auto-comment**: `CRON_SECRET` (khuyến nghị).
- **TikTok**: `TIKTOK_API_URL` (mặc định `https://www.tikwm.com/api/`).
- **Hiện có trong `.env.local`** (không ghi giá trị): `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_PRESET`, `CLOUDINARY_ROOT_FOLDER`, `CRON_SECRET`, `FB_PAGES_JSON`.

## Quy ước & lưu ý khi sửa
- **Zero build step**: không thêm bundler/framework trừ khi được yêu cầu. Sửa file `public/*.js` nhớ bump query `?v=` trong `public/index.html` để phá cache.
- **Bảo toàn context Cloudinary**: `saveVideoContext` (`api/cloudinary.js`) và `persistScheduleToCloudinary` (`api/schedule-reel.js`) ghi đè `context` theo payload gửi lên — luôn truyền đủ field hiện có (`title`, `fileName`, `posted`, `ratio`, `fbReelId`, `fbPages`, `scheduledAt`) tránh mất metadata.
- **Upload video**: luôn upload thẳng từ browser lên Cloudinary (hoặc để Cloudinary fetch remote URL) để không vượt limit 4.5MB của Vercel Serverless.
- **Bảo mật**: không trả `CLOUDINARY_API_SECRET` hay FB Page token về client.
- **Bắt buộc sau mỗi thay đổi code**: luôn cập nhật `AGENTS.md` (cấu trúc, `?v=`, `Git hiện tại`, danh sách lỗi), cập nhật `README.md` (khi đổi tính năng/cách dùng/env nhìn thấy bởi người dùng), và luôn gợi ý sẵn tên commit trong phản hồi.
- **Git hiện tại**: thay đổi chưa commit ở `public/index.html`, `AGENTS.md` (chỉ `autoplay` video khi bấm nút Play, sửa lỗi video đã dừng tự phát lại sau khi lên lịch FB xong).

## Lỗi / điểm lệch đã phát hiện (chưa sửa)
1. **`public/cta-studio.js`**: hardcode cloud name `deeesqyam` trong `getHandPreviewUrl()` thay vì lấy từ `/api/cloudinary?action=config`.
2. **`api/cloudinary.js` & `api/tiktok-bulk.js`**: các endpoint mutate (`save_state`, CRUD Cloudinary) chưa có auth (chỉ `api/auto-comment.js` check `CRON_SECRET`, và mở tự do nếu biến trống).
3. **Dead listener**: `.ratio-select-btn` trong `public/index.html` không còn element tương ứng.
4. **Tham số thừa**: `makeThumbUrl(..., ratio)` (`api/cloudinary.js`) và `buildPreviewThumbUrl(..., vRatio)` (`public/index.html`) chỉ dùng 1 tham số.
5. **`schedule-reel.js`**: radio chỉ hỗ trợ `9:16` / `original` — video có ratio `1:1` từ card sẽ bị ép sang `9:16` nếu không chọn `original`.
6. **Rename folder**: chỉ lưu tên hiển thị ở `localStorage` (`prefs.folderNames`), không đồng bộ sang thiết bị khác.
