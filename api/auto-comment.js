const crypto = require('crypto');

// Vercel Serverless Function — Hàng đợi & tự động bình luận đầu tiên (gắn link tiếp thị)
// cho các video Facebook Reels đã lên lịch, hỗ trợ xoay vòng nội dung Spintax: {câu 1|câu 2|câu 3}.
//
// Lưu hàng đợi tại 1 file JSON raw trên Cloudinary: <rootFolder>/_cloudvideo_comment_queue.json
// Gọi định kỳ mỗi 5–10 phút bằng cron-job.org:
//   GET https://ten-web-cua-ban.vercel.app/api/auto-comment?secret=MA_CRON_CUA_BAN
//
// Biến môi trường cần có:
//   CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET (bắt buộc)
//   FB_PAGES_JSON hoặc FB_PAGE_ID + FB_PAGE_ACCESS_TOKEN (bắt buộc — nhớ bật quyền pages_manage_engagement!)
//   CRON_SECRET (khuyến nghị — chống người lạ gọi vào route)
//   FB_GRAPH_VERSION (tùy chọn — mặc định "v27.0")

const COMMENT_DELAY_SECONDS = 90; // Đợi 90 giây sau giờ hẹn đăng để FB chuyển video sang công khai
const MAX_RETRY_ATTEMPTS = 5;
const KEEP_DONE_DAYS = 30;

function getEnv() {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
    rootFolder: (process.env.CLOUDINARY_ROOT_FOLDER || 'video-upload').trim().replace(/^\/+|\/+$/g, ''),
    fbPagesJson: (process.env.FB_PAGES_JSON || '').trim(),
    fbPageId: (process.env.FB_PAGE_ID || '').trim(),
    fbAccessToken: (process.env.FB_PAGE_ACCESS_TOKEN || '').trim(),
    fbGraphVersion: (process.env.FB_GRAPH_VERSION || 'v27.0').trim(),
    cronSecret: (process.env.CRON_SECRET || '').trim()
  };
}

function getQueuePublicId(env) {
  return env.rootFolder ? `${env.rootFolder}/_cloudvideo_comment_queue.json` : '_cloudvideo_comment_queue.json';
}

function getConfiguredPageTokenMap(env) {
  const map = new Map();
  if (env.fbPagesJson) {
    try {
      const parsed = JSON.parse(env.fbPagesJson);
      if (Array.isArray(parsed)) {
        for (const p of parsed) {
          const id = String(p?.id || '').trim();
          const token = String(p?.token || p?.access_token || '').trim();
          if (id && token) map.set(id, token);
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (env.fbPageId && env.fbAccessToken && !map.has(env.fbPageId)) {
    map.set(env.fbPageId, env.fbAccessToken);
  }
  return map;
}

// Giải mã Spintax {câu 1|câu 2|câu 3} -> chọn ngẫu nhiên 1 biến thể
function resolveSpintax(template) {
  let text = String(template || '').trim();
  const re = /\{([^{}]+)\}/g;
  for (let i = 0; i < 5 && re.test(text); i++) {
    text = text.replace(/\{([^{}]+)\}/g, (_, group) => {
      const opts = group.split('|').map(s => s.trim()).filter(Boolean);
      if (opts.length === 0) return '';
      return opts[Math.floor(Math.random() * opts.length)];
    });
  }
  return text.trim();
}

function encodePathSegments(p) {
  return String(p || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

async function parseJsonSafe(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

async function loadQueue(env) {
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const auth = 'Basic ' + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64');
  const publicId = getQueuePublicId(env);

  const metaRes = await fetch(`${baseUrl}/resources/raw/upload/${encodePathSegments(publicId)}`, {
    headers: { Authorization: auth }
  });
  if (metaRes.status === 404 || !metaRes.ok) {
    return [];
  }
  const meta = await parseJsonSafe(metaRes);
  const rawUrl = meta?.secure_url || meta?.url;
  if (!rawUrl) return [];

  const fileRes = await fetch(`${rawUrl}?t=${Date.now()}`, { cache: 'no-store' });
  if (!fileRes.ok) return [];
  const parsed = await fileRes.json().catch(() => ({}));
  return Array.isArray(parsed.items) ? parsed.items : [];
}

async function saveQueue(env, items) {
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const publicId = getQueuePublicId(env);
  const nowSec = Math.floor(Date.now() / 1000);
  const minKeepSec = nowSec - KEEP_DONE_DAYS * 86400;

  // Dọn bớt mục đã hoàn tất quá 30 ngày để file JSON luôn gọn nhẹ
  const pruned = items.filter(item => {
    if (!item.commented && !item.failedPermanent) return true;
    const stamp = Number(item.commentedAt || item.scheduledAt || item.createdAt || nowSec);
    return stamp >= minKeepSec;
  });

  const payload = {
    items: pruned,
    updatedAt: new Date().toISOString()
  };

  const timestamp = Math.floor(Date.now() / 1000);
  const signStr = `invalidate=true&overwrite=true&public_id=${publicId}&timestamp=${timestamp}${env.apiSecret}`;
  const signature = crypto.createHash('sha1').update(signStr).digest('hex');

  const dataUri = 'data:application/json;base64,' + Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const form = new URLSearchParams();
  form.append('file', dataUri);
  form.append('api_key', env.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);
  form.append('public_id', publicId);
  form.append('overwrite', 'true');
  form.append('invalidate', 'true');

  const upRes = await fetch(`${baseUrl}/raw/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });
  if (!upRes.ok) {
    const data = await parseJsonSafe(upRes);
    throw new Error(data?.error?.message || `HTTP ${upRes.status}`);
  }
  return pruned;
}

async function enqueueComments(newEntries) {
  const env = getEnv();
  if (!env.cloudName || !env.apiKey || !env.apiSecret) {
    return { queued: 0, error: 'Thiếu biến môi trường Cloudinary.' };
  }
  const clean = (Array.isArray(newEntries) ? newEntries : [])
    .filter(e => e && e.videoId && e.pageId && String(e.comment || '').trim());
  if (clean.length === 0) return { queued: 0 };

  const existing = await loadQueue(env);
  const nowSec = Math.floor(Date.now() / 1000);
  for (const e of clean) {
    existing.push({
      id: `cmt-${nowSec}-${Math.random().toString(36).slice(2, 8)}`,
      videoId: String(e.videoId),
      pageId: String(e.pageId),
      pageName: String(e.pageName || e.pageId),
      scheduledAt: Math.floor(Number(e.scheduledAt) || nowSec),
      comment: String(e.comment).trim(),
      fileName: String(e.fileName || '').trim(),
      videoTitle: String(e.videoTitle || '').trim().slice(0, 180),
      thumbUrl: String(e.thumbUrl || '').trim(),
      cloudinaryPublicId: String(e.cloudinaryPublicId || '').trim(),
      createdAt: nowSec,
      commented: false,
      failedPermanent: false,
      cancelledDeleted: false,
      attempts: 0,
      lastError: ''
    });
  }
  await saveQueue(env, existing);
  return { queued: clean.length };
}

function getDeleteVideoBlockReason(target, remainingItems) {
  if (!target?.commented) return 'not_commented';
  if (!target?.cloudinaryPublicId) return 'no_public_id';
  const hasPendingOther = remainingItems.some(
    i => i.cloudinaryPublicId === target.cloudinaryPublicId && !i.commented && !i.failedPermanent
  );
  if (hasPendingOther) return 'still_pending_other_page';
  return '';
}

async function deleteCloudinaryVideo(env, publicId) {
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const auth = 'Basic ' + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64');
  const resp = await fetch(
    `${baseUrl}/resources/video/upload?public_ids[]=${encodeURIComponent(publicId)}&invalidate=true`,
    { method: 'DELETE', headers: { Authorization: auth } }
  );
  const data = await parseJsonSafe(resp);
  if (!resp.ok) {
    throw new Error(data?.error?.message || `HTTP ${resp.status}`);
  }
  const status = data?.deleted?.[publicId];
  return { deleted: status === 'deleted', status: status || 'unknown' };
}

function isAuthorized(req, env) {
  if (!env.cronSecret) return true;
  const qSecret = String(req.query?.secret || '').trim();
  const authHeader = String(req.headers?.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  return qSecret === env.cronSecret || bearer === env.cronSecret;
}

function readBodyJson(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) || {};
    } catch {
      return {};
    }
  }
  return {};
}

async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const env = getEnv();
  if (!env.cloudName || !env.apiKey || !env.apiSecret) {
    return res.status(400).json({ error: 'Chưa cấu hình biến môi trường Cloudinary.' });
  }
  if (!isAuthorized(req, env)) {
    return res.status(401).json({ error: 'Sai hoặc thiếu CRON_SECRET.' });
  }

  const action = String(req.query?.action || '').trim();
  try {
    const items = await loadQueue(env);

    // Xem nhanh hàng đợi (sắp xếp mới nhất / sắp đăng lên trước)
    if (action === 'list') {
      const sorted = [...items].sort((a, b) => {
        const ta = Number(a.scheduledAt || a.createdAt || 0);
        const tb = Number(b.scheduledAt || b.createdAt || 0);
        return tb - ta;
      });
      const pending = sorted.filter(i => !i.commented && !i.failedPermanent).length;
      const done = sorted.filter(i => i.commented).length;
      const failed = sorted.filter(i => !i.commented && i.failedPermanent).length;
      return res.status(200).json({ total: sorted.length, pending, done, failed, items: sorted });
    }

    // Sửa nội dung bình luận / gắn bổ sung link cho mục chưa đăng xong
    if (action === 'update') {
      const body = readBodyJson(req);
      const targetId = String(req.query?.id || body.id || '').trim();
      const newComment = String(body.comment ?? '').trim();
      if (!targetId) {
        return res.status(400).json({ error: 'Thiếu id mục cần sửa.' });
      }
      if (!newComment) {
        return res.status(400).json({ error: 'Nội dung bình luận không được để trống.' });
      }
      const target = items.find(i => String(i.id) === targetId);
      if (!target) {
        return res.status(404).json({ error: 'Không tìm thấy mục cần sửa trong hàng đợi.' });
      }
      if (target.commented) {
        return res.status(400).json({ error: 'Không thể sửa mục đã bình luận xong.' });
      }
      target.comment = newComment;
      target.failedPermanent = false;
      target.cancelledDeleted = false;
      target.attempts = 0;
      target.lastError = '';
      target.updatedAt = Math.floor(Date.now() / 1000);
      await saveQueue(env, items);
      return res.status(200).json({ ok: true, item: target });
    }

    // Xóa / hủy một mục khỏi hàng đợi (tùy chọn xóa luôn video Cloudinary khi đã CMT xong)
    if (action === 'delete') {
      const body = readBodyJson(req);
      const targetId = String(req.query?.id || body.id || '').trim();
      if (!targetId) {
        return res.status(400).json({ error: 'Thiếu id mục cần xóa.' });
      }
      const target = items.find(i => String(i.id) === targetId);
      if (!target) {
        return res.status(404).json({ error: 'Không tìm thấy mục cần xóa trong hàng đợi.' });
      }
      const next = items.filter(i => String(i.id) !== targetId);

      const wantDeleteVideo =
        Boolean(body.deleteVideo) ||
        ['1', 'true'].includes(String(req.query?.deleteVideo || '').toLowerCase());
      let videoDeleted = false;
      let videoDeleteSkipped = '';
      if (wantDeleteVideo) {
        const blockReason = getDeleteVideoBlockReason(target, next);
        if (blockReason) {
          videoDeleteSkipped = blockReason;
        } else {
          try {
            const delRes = await deleteCloudinaryVideo(env, target.cloudinaryPublicId);
            if (delRes.deleted) {
              videoDeleted = true;
            } else if (delRes.status === 'not_found') {
              videoDeleteSkipped = 'not_found';
            } else {
              return res.status(502).json({
                error: `Chưa xóa được video trên Cloudinary (trạng thái: ${delRes.status}).`
              });
            }
          } catch (delErr) {
            return res.status(502).json({
              error: `Chưa xóa được video trên Cloudinary: ${delErr?.message || 'Lỗi không xác định'}`
            });
          }
        }
      }

      const saved = await saveQueue(env, next);
      return res.status(200).json({
        ok: true,
        deletedId: targetId,
        remaining: saved.length,
        videoDeleted,
        cloudinaryPublicId: videoDeleted ? target.cloudinaryPublicId : '',
        ...(videoDeleteSkipped ? { videoDeleteSkipped } : {})
      });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const due = items.filter(
      item => !item.commented && !item.failedPermanent && nowSec >= Number(item.scheduledAt) + COMMENT_DELAY_SECONDS
    );

    // Chưa có bài nào tới giờ -> kết thúc ngay (0 lượt gọi Facebook API!)
    if (due.length === 0) {
      return res.status(200).json({
        ok: true,
        checked: items.length,
        due: 0,
        posted: 0,
        message: 'Chưa có bài nào tới giờ bình luận (0 lượt gọi FB API).'
      });
    }

    const tokenMap = getConfiguredPageTokenMap(env);
    let posted = 0;
    let failed = 0;
    const details = [];

    for (const item of due) {
      const token = tokenMap.get(String(item.pageId));
      if (!token) {
        item.attempts = (Number(item.attempts) || 0) + 1;
        item.lastError = `Không tìm thấy token cho Page ID ${item.pageId}`;
        if (item.attempts >= MAX_RETRY_ATTEMPTS) item.failedPermanent = true;
        failed++;
        details.push({ videoId: item.videoId, status: 'error', error: item.lastError });
        continue;
      }

      const finalMessage = resolveSpintax(item.comment);
      if (!finalMessage) {
        item.failedPermanent = true;
        item.lastError = 'Nội dung bình luận trống sau khi giải mã spintax.';
        failed++;
        continue;
      }

      const form = new URLSearchParams();
      form.append('message', finalMessage);
      form.append('access_token', token);

      const cRes = await fetch(
        `https://graph.facebook.com/${env.fbGraphVersion}/${encodeURIComponent(item.videoId)}/comments`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString()
        }
      );
      const cData = await parseJsonSafe(cRes);

      if (cRes.ok && cData.id) {
        item.commented = true;
        item.commentId = String(cData.id);
        item.commentText = finalMessage;
        item.commentedAt = nowSec;
        item.lastError = '';
        posted++;
        details.push({ videoId: item.videoId, pageName: item.pageName, status: 'posted', commentId: item.commentId });
      } else {
        const fbErrCode = Number(cData?.error?.code || 0);
        const fbErrMsg = String(cData?.error?.message || `HTTP ${cRes.status}`);
        const isDeletedVideo =
          (fbErrCode === 100 || fbErrCode === 803 || fbErrCode === 210) &&
          /does not exist|deleted|unsupported post request|cannot be loaded|object with id/i.test(fbErrMsg) &&
          !/missing permissions/i.test(fbErrMsg);

        item.attempts = (Number(item.attempts) || 0) + 1;
        if (isDeletedVideo) {
          item.failedPermanent = true;
          item.cancelledDeleted = true;
          item.lastError = 'Video đã bị xóa hoặc không còn tồn tại trên Facebook.';
          details.push({ videoId: item.videoId, pageName: item.pageName, status: 'deleted_skipped', error: item.lastError });
        } else {
          item.lastError = fbErrMsg;
          if (item.attempts >= MAX_RETRY_ATTEMPTS) {
            item.failedPermanent = true;
          }
          details.push({ videoId: item.videoId, pageName: item.pageName, status: 'error', error: item.lastError, attempts: item.attempts });
        }
        failed++;
      }
    }

    await saveQueue(env, items);

    return res.status(200).json({
      ok: true,
      checked: items.length,
      due: due.length,
      posted,
      failed,
      details
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Lỗi máy chủ khi chạy auto-comment.' });
  }
}

handler.enqueueComments = enqueueComments;
handler.resolveSpintax = resolveSpintax;
handler.getDeleteVideoBlockReason = getDeleteVideoBlockReason;
module.exports = handler;
