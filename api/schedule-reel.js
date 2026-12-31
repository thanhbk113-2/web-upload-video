// Vercel Serverless Function — Lên lịch đăng Facebook Reels (hỗ trợ 1 hoặc nhiều Fanpage)
// Graph API v27.0 • Chỉ nhận JSON/URL (không upload file video) để né giới hạn 4.5MB của Vercel.
//
// Biến môi trường (Vercel Env hoặc .env.local):
//   Cách 1 (khuyên dùng khi có nhiều Page):
//     FB_PAGES_JSON=[{"id":"1524658914065690","name":"Meme Vui Tươi","token":"TOKEN_1"},{"id":"ID_2","name":"Page 2","token":"TOKEN_2"}]
//   Cách 2 (tương thích ngược khi chỉ có 1 Page):
//     FB_PAGE_ID=...
//     FB_PAGE_ACCESS_TOKEN=...
//     FB_PAGE_NAME=... (tùy chọn)
//   Tùy chọn khác:
//     FB_GRAPH_VERSION=v27.0
//     CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET

const { enqueueComments } = require('./auto-comment.js');

const REEL_TRANSFORM = 'b_blurred:1800:-20,c_pad,h_1920,w_1080/';
const DEFAULT_CTA_HAND_PUBLIC_ID = (process.env.FB_CTA_HAND_PUBLIC_ID || '1798231067826_uhwfv7').trim();
const MIN_LEAD_SECONDS = 10 * 60;           // Facebook yêu cầu >= 10 phút
const MAX_LEAD_SECONDS = 29 * 24 * 60 * 60; // Facebook cho phép tối đa 29 ngày
const HEAD_MAX_ATTEMPTS = 25;               // Tối đa ~75s chờ Cloudinary render lần đầu
const HEAD_RETRY_MS = 3000;
const HEAD_TIMEOUT_MS = 10000;

function getEnv() {
  return {
    fbPagesJson: (process.env.FB_PAGES_JSON || '').trim(),
    fbPageId: (process.env.FB_PAGE_ID || '').trim(),
    fbAccessToken: (process.env.FB_PAGE_ACCESS_TOKEN || '').trim(),
    fbPageName: (process.env.FB_PAGE_NAME || 'Fanpage mặc định').trim(),
    fbGraphVersion: (process.env.FB_GRAPH_VERSION || 'v27.0').trim(),
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim()
  };
}

function getConfiguredPages(env) {
  const pages = [];
  if (env.fbPagesJson) {
    try {
      const parsed = JSON.parse(env.fbPagesJson);
      if (Array.isArray(parsed)) {
        for (const p of parsed) {
          const id = String(p?.id || '').trim();
          const token = String(p?.token || p?.access_token || '').trim();
          const name = String(p?.name || id).trim();
          if (id && token) {
            pages.push({ id, name, token });
          }
        }
      }
    } catch {
      // Nếu JSON lỗi thì trả về rỗng để báo rõ cho user
      return { pages: [], error: 'Biến môi trường FB_PAGES_JSON không đúng định dạng JSON.' };
    }
  }

  // Fallback tương thích ngược với biến đơn FB_PAGE_ID + FB_PAGE_ACCESS_TOKEN
  if (pages.length === 0 && env.fbPageId && env.fbAccessToken) {
    pages.push({ id: env.fbPageId, name: env.fbPageName, token: env.fbAccessToken });
  }

  return { pages, error: '' };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function encodePathSegments(p) {
  return String(p || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function stripNonBmpChars(val) {
  return String(val || '').replace(/[\u{10000}-\u{10FFFF}]/gu, '').trim();
}

function sanitizeContextValue(val) {
  return stripNonBmpChars(val).replace(/\\/g, '').replace(/[|=]/g, ' ').replace(/\s+/g, ' ').trim();
}

function encodeB64(val) {
  return Buffer.from(String(val || ''), 'utf8').toString('base64').replace(/=+$/g, '');
}

function encodeCloudinaryText(text) {
  const safe = String(text || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!safe) return '';
  // Cloudinary yêu cầu double-encode cho % , / ? # trong l_text
  return encodeURIComponent(safe)
    .replace(/%25/g, '%2525')
    .replace(/%2C/g, '%252C')
    .replace(/%2F/g, '%252F')
    .replace(/%3F/g, '%253F')
    .replace(/%23/g, '%2523');
}

function normalizeHexColor(val, fallback = 'ea580c') {
  const clean = String(val || '').replace(/^#/, '').trim().toLowerCase();
  return /^[0-9a-f]{6}$/.test(clean) ? clean : fallback;
}

function buildCtaOverlayTransforms(cta, ratio) {
  if (!cta || !cta.enabled) return '';
  const text = String(cta.text || '').trim();
  const showHand = cta.showHand !== false;
  const handPublicId = String(cta.handPublicId || DEFAULT_CTA_HAND_PUBLIC_ID).trim().replace(/\.(gif|png|webp|mp4)$/i, '');
  const bgColor = normalizeHexColor(cta.bgColor, 'ea580c');
  const posY = Number.isFinite(Number(cta.posY)) ? Math.round(Number(cta.posY)) : (ratio === 'original' ? 0 : 315);
  const handX = Number.isFinite(Number(cta.handX)) ? Math.round(Number(cta.handX)) : 165;
  const handY = Number.isFinite(Number(cta.handY)) ? Math.round(Number(cta.handY)) : posY + 60;
  const handWidth = Math.max(50, Math.min(240, Math.round(Number(cta.handWidth) || 105)));
  const handAngle = Number.isFinite(Number(cta.handAngle)) ? Math.max(-180, Math.min(180, Math.round(Number(cta.handAngle)))) : 0;
  const handFlipX = Boolean(cta.handFlipX);

  const segs = [];
  if (text) {
    const padded = `\u00A0\u00A0${text}\u00A0\u00A0`;
    const encText = encodeCloudinaryText(padded);
    const fontSize = ratio === 'original' ? 30 : 32;
    const gravity = ratio === 'original' ? 'g_south' : 'g_center';
    const yVal = ratio === 'original' ? Math.max(60, Math.abs(posY || 220)) : posY;
    segs.push(`l_text:Arial_${fontSize}_bold:${encText},co_white,b_rgb:${bgColor},c_fit,w_860,r_18/fl_layer_apply,${gravity},y_${yVal}/`);
  }
  if (showHand && handPublicId) {
    const safeId = handPublicId.replace(/\//g, ':');
    const gravity = ratio === 'original' ? 'g_south' : 'g_center';
    const yVal = ratio === 'original' ? Math.max(10, Math.abs((posY || 220) - 55)) : handY;
    let handTransform = `l_${safeId},w_${handWidth}`;
    if (handFlipX && handAngle !== 0) {
      handTransform += `,a_hflip/a_${handAngle}`;
    } else if (handFlipX) {
      handTransform += `,a_hflip`;
    } else if (handAngle !== 0) {
      handTransform += `,a_${handAngle}`;
    }
    segs.push(`${handTransform}/fl_layer_apply,${gravity},x_${handX},y_${yVal}/`);
  }
  return segs.join('');
}

function isCloudinaryVideoUrl(url) {
  return url.startsWith('https://res.cloudinary.com/') && url.includes('/video/upload/');
}

function buildReelUrl(videoUrl, ratio, cta) {
  const raw = String(videoUrl || '').trim();
  if (!isCloudinaryVideoUrl(raw)) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error('URL video không hợp lệ.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('URL video phải là liên kết http/https.');
    }
    return parsed.href;
  }

  // Tuyệt đối loại bỏ fl_attachment nếu lỡ truyền nhầm URL tải về
  const cleaned = raw.replace(/\/fl_attachment[^/]*\//g, '/');
  const baseTransform = (ratio === 'original' || cleaned.includes('b_blurred:1800:-20,c_pad,h_1920,w_1080'))
    ? ''
    : REEL_TRANSFORM;
  const ctaTransform = buildCtaOverlayTransforms(cta, ratio);
  const combined = baseTransform + ctaTransform;

  if (!combined) return cleaned;
  return cleaned.replace('/video/upload/', '/video/upload/' + combined);
}

async function waitForCloudinaryReady(url) {
  for (let attempt = 1; attempt <= HEAD_MAX_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(HEAD_TIMEOUT_MS)
      });

      if (resp.ok || resp.status === 206) {
        return { ready: true, attempts: attempt };
      }

      if (resp.status === 423 || resp.status === 502 || resp.status === 503 || resp.status === 504) {
        if (attempt < HEAD_MAX_ATTEMPTS) {
          await sleep(HEAD_RETRY_MS);
          continue;
        }
        throw new Error('Cloudinary đang render video 9:16 hơi lâu (HTTP ' + resp.status + '). Vui lòng bấm lại sau khoảng 30 giây.');
      }

      throw new Error(`Không truy cập được video Cloudinary sau khi chuyển đổi (HTTP ${resp.status}).`);
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        if (attempt < HEAD_MAX_ATTEMPTS) {
          await sleep(HEAD_RETRY_MS);
          continue;
        }
        throw new Error('Quá thời gian chờ Cloudinary chuẩn bị video. Vui lòng thử lại.');
      }
      throw err;
    }
  }
  throw new Error('Quá thời gian chờ Cloudinary chuẩn bị video. Vui lòng thử lại.');
}

async function parseJsonSafe(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

function extractFbError(data, fallback) {
  if (data?.error?.message) return data.error.message;
  if (data?.debug_info?.message) return data.debug_info.message;
  if (data?.raw) return String(data.raw).slice(0, 220);
  return fallback;
}

async function scheduleOnSinglePage(page, { graphVersion, reelUrl, description, scheduledUnixTime }) {
  const graphBase = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(page.id)}/video_reels`;

  // Bước C1: Khởi tạo phiên upload Reels
  const startRes = await fetch(graphBase, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      upload_phase: 'start',
      access_token: page.token
    })
  });
  const startData = await parseJsonSafe(startRes);
  if (!startRes.ok || !startData.video_id) {
    throw new Error(`Bước 1: ${extractFbError(startData, 'Không lấy được video_id')}`);
  }
  const videoId = String(startData.video_id);

  // Bước C2: Đẩy URL video cho Facebook (bắt buộc truyền file_url trong Headers)
  const uploadUrl = `https://rupload.facebook.com/video-upload/${graphVersion}/${encodeURIComponent(videoId)}`;
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${page.token}`,
      file_url: reelUrl
    }
  });
  const uploadData = await parseJsonSafe(uploadRes);
  if (!uploadRes.ok || uploadData.success === false) {
    throw new Error(`Bước 2: ${extractFbError(uploadData, 'Upload URL thất bại')}`);
  }

  // Bước C3: Hoàn tất & lên lịch đăng
  const finishForm = new URLSearchParams();
  finishForm.append('access_token', page.token);
  finishForm.append('video_id', videoId);
  finishForm.append('upload_phase', 'finish');
  finishForm.append('video_state', 'SCHEDULED');
  finishForm.append('description', description);
  finishForm.append('scheduled_publish_time', String(scheduledUnixTime));

  const finishRes = await fetch(graphBase, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: finishForm.toString()
  });
  const finishData = await parseJsonSafe(finishRes);
  if (!finishRes.ok || finishData.success === false) {
    throw new Error(`Bước 3: ${extractFbError(finishData, 'Không thể lên lịch đăng')}`);
  }

  return videoId;
}

async function waitForFbUploadComplete(graphVersion, videoId, token) {
  const statusUrl = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(videoId)}?fields=status&access_token=${encodeURIComponent(token)}`;
  const MAX_POLLS = 15; // Tối đa ~45s chờ FB tải xong video từ Cloudinary
  for (let i = 1; i <= MAX_POLLS; i++) {
    try {
      const resp = await fetch(statusUrl, { signal: AbortSignal.timeout(10000) });
      const data = await parseJsonSafe(resp);
      const upStatus = String(data?.status?.uploading_phase?.status || '').toLowerCase();
      const procStatus = String(data?.status?.processing_phase?.status || '').toLowerCase();
      if (upStatus === 'complete' || procStatus === 'complete' || procStatus === 'in_progress') {
        return true;
      }
      if (upStatus === 'error' || procStatus === 'error') {
        return false;
      }
    } catch {
      // Thử lại ở lần kế tiếp
    }
    if (i < MAX_POLLS) await sleep(3000);
  }
  return false;
}

async function deleteVideoFromCloudinary(env, publicId) {
  if (!publicId || !env.cloudName || !env.apiKey || !env.apiSecret) {
    return false;
  }
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const auth = 'Basic ' + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64');
  const resp = await fetch(
    `${baseUrl}/resources/video/upload?public_ids[]=${encodeURIComponent(publicId)}&invalidate=true`,
    { method: 'DELETE', headers: { Authorization: auth } }
  );
  if (!resp.ok) {
    const data = await parseJsonSafe(resp);
    throw new Error(data?.error?.message || `HTTP ${resp.status}`);
  }
  return true;
}

async function persistScheduleToCloudinary(env, { publicId, title, fileName, posted, ratio, fbReelId, scheduledUnixTime, fbPages }) {
  if (!publicId || !env.cloudName || !env.apiKey || !env.apiSecret) {
    return { persisted: false };
  }

  const parts = [];
  if (title) {
    const cleanCap = sanitizeContextValue(title);
    if (cleanCap) parts.push(`caption=${cleanCap}`);
    parts.push(`caption_b64=${encodeB64(title)}`);
  }
  if (fileName) {
    const cleanFile = sanitizeContextValue(fileName);
    if (cleanFile) parts.push(`filename=${cleanFile}`);
    parts.push(`filename_b64=${encodeB64(fileName)}`);
  }
  if (typeof posted === 'boolean') {
    parts.push(`posted=${posted ? 'true' : 'false'}`);
  }
  if (ratio) {
    parts.push(`aspect_ratio=${ratio === '1:1' || ratio === '9:16' ? ratio : 'original'}`);
  }
  if (fbReelId) {
    parts.push(`fb_reel_id=${sanitizeContextValue(fbReelId)}`);
  }
  if (fbPages) {
    const cleanPages = sanitizeContextValue(fbPages);
    if (cleanPages) parts.push(`fb_pages=${cleanPages}`);
    parts.push(`fb_pages_b64=${encodeB64(fbPages)}`);
  }
  parts.push(`scheduled_at=${Math.floor(Number(scheduledUnixTime))}`);

  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const auth = 'Basic ' + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64');
  const form = new URLSearchParams();
  form.append('context', parts.join('|'));

  const res = await fetch(`${baseUrl}/resources/video/upload/${encodePathSegments(publicId)}`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });

  if (!res.ok) {
    const data = await parseJsonSafe(res);
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
  return { persisted: true };
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const env = getEnv();
  const { pages: configuredPages, error: configError } = getConfiguredPages(env);
  const action = (req.query?.action || '').toString();

  // Endpoint công khai lấy danh sách Page (KHÔNG BAO GIỜ trả token về trình duyệt)
  if (req.method === 'GET' && action === 'pages') {
    if (configError) {
      return res.status(400).json({ error: configError, pages: [] });
    }
    return res.status(200).json({
      pages: configuredPages.map(p => ({ id: p.id, name: p.name }))
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Chỉ hỗ trợ phương thức GET ?action=pages hoặc POST.' });
  }

  if (configError) {
    return res.status(400).json({ error: configError });
  }
  if (configuredPages.length === 0) {
    return res.status(400).json({
      error: 'Chưa cấu hình FB_PAGES_JSON hoặc FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN trên Vercel / .env.local.'
    });
  }

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.' });
  }

  const cloudinaryUrl = String(body.cloudinaryUrl || body.videoUrl || '').trim();
  const description = String(body.description || '').trim();
  const ratio = body.ratio === 'original' ? 'original' : '9:16';
  const scheduledUnixTime = Math.floor(Number(body.scheduledUnixTime));

  if (!cloudinaryUrl) {
    return res.status(400).json({ error: 'Thiếu URL video (cloudinaryUrl hoặc videoUrl).' });
  }
  if (!Number.isFinite(scheduledUnixTime) || scheduledUnixTime <= 0) {
    return res.status(400).json({ error: 'Thời gian lên lịch không hợp lệ.' });
  }

  // Validate lại trên server: tối thiểu 10 phút, tối đa 29 ngày
  const nowUnix = Math.floor(Date.now() / 1000);
  if (scheduledUnixTime < nowUnix + MIN_LEAD_SECONDS) {
    return res.status(400).json({
      error: 'Thời gian lên lịch Facebook phải cách hiện tại ít nhất 10 phút.'
    });
  }
  if (scheduledUnixTime > nowUnix + MAX_LEAD_SECONDS) {
    return res.status(400).json({
      error: 'Facebook chỉ cho phép lên lịch tối đa 29 ngày kể từ hiện tại.'
    });
  }

  // Lọc danh sách Page được chọn
  const requestedIds = Array.isArray(body.pageIds)
    ? body.pageIds.map(x => String(x || '').trim()).filter(Boolean)
    : (body.pageId ? [String(body.pageId).trim()] : []);

  const targetPages = requestedIds.length > 0
    ? configuredPages.filter(p => requestedIds.includes(p.id))
    : [configuredPages[0]];

  if (targetPages.length === 0) {
    return res.status(400).json({ error: 'Không tìm thấy Fanpage đã chọn trong cấu hình server.' });
  }

  try {
    // Bước A & B: Tạo URL 9:16 & chờ Cloudinary render CHỈ khi dùng video Cloudinary
    const cta = body.cta && typeof body.cta === 'object' ? body.cta : null;
    const reelUrl = buildReelUrl(cloudinaryUrl, ratio, cta);
    if (isCloudinaryVideoUrl(reelUrl)) {
      await waitForCloudinaryReady(reelUrl);
    }

    // Bước C: Lên lịch lần lượt từng Page đã chọn
    const results = [];
    for (const page of targetPages) {
      try {
        const videoId = await scheduleOnSinglePage(page, {
          graphVersion: env.fbGraphVersion,
          reelUrl,
          description,
          scheduledUnixTime
        });
        results.push({ pageId: page.id, pageName: page.name, success: true, video_id: videoId });
      } catch (err) {
        results.push({
          pageId: page.id,
          pageName: page.name,
          success: false,
          error: err?.message || 'Lỗi không xác định'
        });
      }
    }

    const succeeded = results.filter(r => r.success);
    const failed = results.filter(r => !r.success);

    if (succeeded.length === 0) {
      const msg = failed.map(f => `${f.pageName}: ${f.error}`).join(' | ');
      return res.status(400).json({
        success: false,
        results,
        error: `Lên lịch thất bại — ${msg}`
      });
    }

    // Bước D: Nếu chọn "Chỉ đăng FB (tự xóa bản tạm)" và tất cả Page đều OK -> chờ FB nhận file xong rồi mới xóa
    const fbReelIdCombined = succeeded.map(r => r.video_id).join(',');
    const fbPagesCombined = succeeded.map(r => r.pageName).join(', ');
    const publicId = String(body.publicId || '').trim();
    const wantsDelete = Boolean(body.deleteFromCloudinaryAfter);
    let persisted = false;
    let deletedFromCloudinary = false;
    let warning = '';

    if (failed.length > 0) {
      warning = `Một số trang bị lỗi: ${failed.map(f => `${f.pageName} (${f.error})`).join('; ')}`;
    }

    if (wantsDelete && failed.length === 0 && publicId) {
      const checks = await Promise.all(
        succeeded.map(s => {
          const pObj = targetPages.find(tp => tp.id === s.pageId);
          return pObj ? waitForFbUploadComplete(env.fbGraphVersion, s.video_id, pObj.token) : Promise.resolve(false);
        })
      );
      if (checks.every(Boolean)) {
        try {
          deletedFromCloudinary = await deleteVideoFromCloudinary(env, publicId);
        } catch (delErr) {
          warning = `Đã lên lịch FB xong nhưng chưa tự xóa được bản tạm Cloudinary: ${delErr?.message || 'Lỗi không xác định'}`;
        }
      } else {
        warning = 'Đã lên lịch FB thành công, nhưng Facebook vẫn đang tải video về nên mình giữ tạm bản Cloudinary cho an toàn (bạn có thể xóa sau).';
      }
    }

    // Chỉ lưu context badge lên Cloudinary khi file KHÔNG bị xóa
    if (!deletedFromCloudinary) {
      try {
        const p = await persistScheduleToCloudinary(env, {
          publicId,
          title: String(body.title || description || '').trim(),
          fileName: String(body.fileName || '').trim(),
          posted: Boolean(body.posted),
          ratio: String(body.videoRatio || body.ratio || 'original'),
          fbReelId: fbReelIdCombined,
          fbPages: fbPagesCombined,
          scheduledUnixTime
        });
        persisted = p.persisted;
      } catch (persistErr) {
        const pWarn = `Đã lên lịch trên Facebook nhưng chưa đồng bộ badge lên Cloudinary: ${persistErr?.message || 'Lỗi không xác định'}`;
        warning = warning ? `${warning} | ${pWarn}` : pWarn;
      }
    }

    // Bước E: Đưa bình luận đầu tiên (affiliate / spintax) vào hàng đợi nếu có nhập
    const firstComment = String(body.firstComment || '').trim();
    let commentQueued = 0;
    if (firstComment) {
      try {
        const rawFileName = String(body.fileName || '').trim();
        const rawTitle = String(body.title || description || '').trim();
        let thumbUrl = String(body.thumbUrl || '').trim();
        if (!thumbUrl && cloudinaryUrl.includes('/video/upload/')) {
          thumbUrl = cloudinaryUrl
            .replace('/video/upload/', '/video/upload/so_0,w_640,q_auto/')
            .replace(/\.(mp4|mov|webm|m4v|avi)(\?.*)?$/i, '.jpg');
        }
        const qRes = await enqueueComments(
          succeeded.map(s => ({
            videoId: s.video_id,
            pageId: s.pageId,
            pageName: s.pageName,
            scheduledAt: scheduledUnixTime,
            comment: firstComment,
            fileName: rawFileName,
            videoTitle: rawTitle,
            thumbUrl,
            cloudinaryPublicId: deletedFromCloudinary ? '' : publicId
          }))
        );
        commentQueued = qRes.queued || 0;
        if (qRes.error) {
          warning = warning ? `${warning} | Chưa xếp được bình luận tự động: ${qRes.error}` : `Chưa xếp được bình luận tự động: ${qRes.error}`;
        }
      } catch (qErr) {
        const qWarn = `Chưa xếp được bình luận tự động: ${qErr?.message || 'Lỗi không xác định'}`;
        warning = warning ? `${warning} | ${qWarn}` : qWarn;
      }
    }

    return res.status(200).json({
      success: true,
      partial: failed.length > 0,
      video_id: succeeded[0].video_id,
      results,
      fbPages: fbPagesCombined,
      scheduledUnixTime,
      reelUrl,
      persisted,
      deletedFromCloudinary,
      commentQueued,
      ...(warning ? { warning } : {})
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Lỗi máy chủ khi lên lịch Facebook Reels.'
    });
  }
};
