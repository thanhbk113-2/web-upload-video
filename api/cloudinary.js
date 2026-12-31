const crypto = require('crypto');

// Vercel Serverless Function — Đồng bộ thư mục & video trực tiếp với Cloudinary
// Không cần database ngoài, dùng các biến môi trường trên Vercel:
//   CLOUDINARY_CLOUD_NAME      (bắt buộc)
//   CLOUDINARY_API_KEY         (bắt buộc)
//   CLOUDINARY_API_SECRET      (bắt buộc)
//   CLOUDINARY_UPLOAD_PRESET   (bắt buộc - loại Unsigned, để trống ô Folder)
//   CLOUDINARY_ROOT_FOLDER     (tùy chọn - mặc định: "video-upload")

function getEnv() {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
    uploadPreset: (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim(),
    rootFolder: (process.env.CLOUDINARY_ROOT_FOLDER || 'video-upload').trim().replace(/^\/+|\/+$/g, '')
  };
}

function authHeader(apiKey, apiSecret) {
  return 'Basic ' + Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
}

function encodePathSegments(p) {
  return String(p || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function stripNonBmpChars(val) {
  // Cloudinary context rejects 4-byte UTF-8 emojis (e.g. 😂) with "Invalid encoding in context"
  return String(val || '').replace(/[\u{10000}-\u{10FFFF}]/gu, '').trim();
}

function sanitizeContextValue(val) {
  // Cloudinary context syntax separates keys with '|' and key=value with '='
  return stripNonBmpChars(val).replace(/\\/g, '').replace(/[|=]/g, ' ').replace(/\s+/g, ' ').trim();
}

function encodeB64(val) {
  return Buffer.from(String(val || ''), 'utf8').toString('base64').replace(/=+$/g, '');
}

function decodeB64(val) {
  try {
    if (!val) return '';
    return Buffer.from(String(val), 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function slugify(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'thu-muc';
}

function prettyFolderName(slug) {
  if (slug === 'video-hai') return 'Video hài';
  if (slug === 'video-nhac') return 'Video nhạc';
  if (slug === 'video-tu-tien') return 'Video tu tiên';
  return slug
    .split('-')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function normalizeRatio(val) {
  const r = String(val || 'original').trim();
  if (r === '1:1' || r === '9:16') return r;
  return 'original';
}

function makeThumbUrl(secureUrl) {
  if (!secureUrl) return '';
  // b_blurred trên Cloudinary chỉ dùng cho video (.mp4), không dùng trực tiếp cho ảnh bìa .jpg
  return secureUrl
    .replace('/video/upload/', '/video/upload/so_0,w_640,q_auto/')
    .replace(/\.[^/.]+$/, '.jpg');
}

async function cldFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, data: json };
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const env = getEnv();
  const isConfigured = Boolean(env.cloudName && env.apiKey && env.apiSecret && env.uploadPreset);
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const action = (req.query?.action || '').toString();

  // Public config endpoint (KHÔNG bao giờ trả apiSecret về trình duyệt)
  if (req.method === 'GET' && action === 'config') {
    return res.status(200).json({
      configured: isConfigured,
      cloudName: env.cloudName,
      uploadPreset: env.uploadPreset,
      rootFolder: env.rootFolder,
      missing: [
        !env.cloudName && 'CLOUDINARY_CLOUD_NAME',
        !env.apiKey && 'CLOUDINARY_API_KEY',
        !env.apiSecret && 'CLOUDINARY_API_SECRET',
        !env.uploadPreset && 'CLOUDINARY_UPLOAD_PRESET'
      ].filter(Boolean)
    });
  }

  if (!isConfigured) {
    return res.status(400).json({
      error: 'Chưa cấu hình đủ biến môi trường Cloudinary trên Vercel.',
      missing: [
        !env.cloudName && 'CLOUDINARY_CLOUD_NAME',
        !env.apiKey && 'CLOUDINARY_API_KEY',
        !env.apiSecret && 'CLOUDINARY_API_SECRET',
        !env.uploadPreset && 'CLOUDINARY_UPLOAD_PRESET'
      ].filter(Boolean)
    });
  }

  const headers = {
    Authorization: authHeader(env.apiKey, env.apiSecret)
  };

  try {
    // 1. ĐỒNG BỘ TOÀN BỘ THƯ MỤC & VIDEO TỪ CLOUDINARY
    if (req.method === 'GET' && action === 'sync') {
      const folderMap = new Map();

      // Lấy danh sách thư mục con từ Cloudinary
      const foldersUrl = env.rootFolder
        ? `${baseUrl}/folders/${encodePathSegments(env.rootFolder)}`
        : `${baseUrl}/folders`;

      const fRes = await cldFetch(foldersUrl, { headers });
      if (fRes.ok && Array.isArray(fRes.data.folders)) {
        for (const f of fRes.data.folders) {
          const slug = f.name;
          if (!slug || slug === 'samples') continue;
          folderMap.set(slug, {
            id: slug,
            name: prettyFolderName(slug),
            slug,
            path: f.path || (env.rootFolder ? `${env.rootFolder}/${slug}` : slug)
          });
        }
      }

      // Tìm tất cả video trong rootFolder (hoặc toàn bộ account nếu rootFolder trống)
      const searchExpr = env.rootFolder
        ? `resource_type:video AND (folder:"${env.rootFolder}/*" OR folder:"${env.rootFolder}" OR asset_folder:"${env.rootFolder}/*" OR asset_folder:"${env.rootFolder}")`
        : 'resource_type:video';

      const sRes = await cldFetch(`${baseUrl}/resources/search`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expression: searchExpr,
          with_field: ['context', 'tags'],
          max_results: 200,
          sort_by: [{ created_at: 'desc' }]
        })
      });

      if (!sRes.ok) {
        return res.status(sRes.status).json({
          error: sRes.data?.error?.message || 'Không thể lấy danh sách video từ Cloudinary.'
        });
      }

      const resources = Array.isArray(sRes.data.resources) ? sRes.data.resources : [];
      const videos = [];

      for (const r of resources) {
        const rawFolder = (r.asset_folder || r.folder || '').replace(/^\/+|\/+$/g, '');
        let folderSlug = 'chung';

        if (env.rootFolder) {
          if (rawFolder.startsWith(env.rootFolder + '/')) {
            folderSlug = rawFolder.slice(env.rootFolder.length + 1).split('/')[0] || 'chung';
          } else if (rawFolder === env.rootFolder || !rawFolder) {
            folderSlug = 'chung';
          } else {
            folderSlug = rawFolder.split('/')[0] || 'chung';
          }
        } else {
          folderSlug = rawFolder ? rawFolder.split('/')[0] : 'chung';
        }

        if (!folderMap.has(folderSlug)) {
          folderMap.set(folderSlug, {
            id: folderSlug,
            name: folderSlug === 'chung' ? 'Chưa phân loại' : prettyFolderName(folderSlug),
            slug: folderSlug,
            path: env.rootFolder && folderSlug !== 'chung'
              ? `${env.rootFolder}/${folderSlug}`
              : (env.rootFolder || folderSlug)
          });
        }

        const capB64 = r.context?.caption_b64 || r.context?.custom?.caption_b64 || '';
        const fileB64 = r.context?.filename_b64 || r.context?.custom?.filename_b64 || '';
        const customCaption = decodeB64(capB64) || r.context?.caption || r.context?.custom?.caption || '';
        const customFileName = decodeB64(fileB64) || r.context?.filename || r.context?.custom?.filename || '';
        const fallbackName = r.display_name || (r.public_id ? r.public_id.split('/').pop() : 'video');
        const ext = r.format ? `.${r.format}` : '.mp4';
        const fileName = customFileName || (fallbackName.endsWith(ext) ? fallbackName : `${fallbackName}${ext}`);
        const title = customCaption || fallbackName.replace(/\.[^/.]+$/, '');

        const postedVal = r.context?.posted || r.context?.custom?.posted || 'false';
        const fbReelId = r.context?.fb_reel_id || r.context?.custom?.fb_reel_id || '';
        const fbPagesB64 = r.context?.fb_pages_b64 || r.context?.custom?.fb_pages_b64 || '';
        const fbPages = decodeB64(fbPagesB64) || r.context?.fb_pages || r.context?.custom?.fb_pages || '';
        const schedRaw = Number(r.context?.scheduled_at || r.context?.custom?.scheduled_at || 0);
        const scheduledAt = Number.isFinite(schedRaw) && schedRaw > 0 ? Math.floor(schedRaw) : null;
        const ratio = normalizeRatio(r.context?.aspect_ratio || r.context?.custom?.aspect_ratio || 'original');
        videos.push({
          id: r.asset_id || r.public_id,
          publicId: r.public_id,
          folderId: folderSlug,
          title,
          fileName,
          posted: postedVal === 'true',
          ratio,
          width: r.width || 0,
          height: r.height || 0,
          fbReelId,
          fbPages,
          scheduledAt,
          sizeBytes: r.bytes || 0,
          url: r.secure_url || r.url || '',
          thumbnailUrl: makeThumbUrl(r.secure_url || r.url || '', ratio),
          source: 'cloudinary',
          createdAt: r.created_at ? Date.parse(r.created_at) : Date.now()
        });
      }

      // Luôn giữ tối thiểu thứ tự dễ nhìn
      const folders = Array.from(folderMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

      return res.status(200).json({
        rootFolder: env.rootFolder,
        folders,
        videos,
        syncedAt: new Date().toISOString()
      });
    }

    // Parse JSON body cho POST
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    // 2. TẠO THƯ MỤC TRỰC TIẾP TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'create_folder') {
      const name = String(body.name || '').trim();
      const slug = slugify(body.slug || name);
      if (!name) return res.status(400).json({ error: 'Thiếu tên thư mục.' });

      const fullPath = env.rootFolder ? `${env.rootFolder}/${slug}` : slug;
      const cRes = await cldFetch(`${baseUrl}/folders/${encodePathSegments(fullPath)}`, {
        method: 'POST',
        headers
      });

      if (!cRes.ok) {
        return res.status(cRes.status).json({
          error: cRes.data?.error?.message || 'Không thể tạo thư mục trên Cloudinary.'
        });
      }

      return res.status(200).json({
        folder: { id: slug, name, slug, path: fullPath }
      });
    }

    // Helper gộp context giữ nguyên mọi trường caption / filename / posted
    async function saveVideoContext(publicId, ctxObj) {
      const parts = [];
      if (ctxObj.caption) {
        const cleanCap = sanitizeContextValue(ctxObj.caption);
        if (cleanCap) parts.push(`caption=${cleanCap}`);
        parts.push(`caption_b64=${encodeB64(ctxObj.caption)}`);
      }
      if (ctxObj.filename) {
        const cleanFile = sanitizeContextValue(ctxObj.filename);
        if (cleanFile) parts.push(`filename=${cleanFile}`);
        parts.push(`filename_b64=${encodeB64(ctxObj.filename)}`);
      }
      if (typeof ctxObj.posted === 'boolean') parts.push(`posted=${ctxObj.posted ? 'true' : 'false'}`);
      if (ctxObj.ratio) parts.push(`aspect_ratio=${normalizeRatio(ctxObj.ratio)}`);
      if (ctxObj.fbReelId) parts.push(`fb_reel_id=${sanitizeContextValue(ctxObj.fbReelId)}`);
      if (ctxObj.fbPages) {
        const cleanPages = sanitizeContextValue(ctxObj.fbPages);
        if (cleanPages) parts.push(`fb_pages=${cleanPages}`);
        parts.push(`fb_pages_b64=${encodeB64(ctxObj.fbPages)}`);
      }
      if (Number.isFinite(Number(ctxObj.scheduledAt)) && Number(ctxObj.scheduledAt) > 0) {
        parts.push(`scheduled_at=${Math.floor(Number(ctxObj.scheduledAt))}`);
      }
      const form = new URLSearchParams();
      form.append('context', parts.join('|'));
      return cldFetch(`${baseUrl}/resources/video/upload/${encodePathSegments(publicId)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString()
      });
    }

    // 3. CẬP NHẬT TIÊU ĐỀ (CONTEXT CAPTION) TRỰC TIẾP TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'update_title') {
      const publicId = String(body.publicId || '').trim();
      const title = String(body.title || '').trim();
      if (!publicId || !title) {
        return res.status(400).json({ error: 'Thiếu publicId hoặc tiêu đề.' });
      }

      const uRes = await saveVideoContext(publicId, {
        caption: title,
        filename: body.fileName || '',
        posted: typeof body.posted === 'boolean' ? body.posted : false,
        ratio: normalizeRatio(body.ratio),
        fbReelId: body.fbReelId || '',
        fbPages: body.fbPages || '',
        scheduledAt: body.scheduledAt || null
      });

      if (!uRes.ok) {
        return res.status(uRes.status).json({
          error: uRes.data?.error?.message || 'Không thể cập nhật tiêu đề trên Cloudinary.'
        });
      }

      return res.status(200).json({ ok: true, title });
    }

    // 3b. ĐÁNH DẤU ĐÃ ĐĂNG / CHƯA ĐĂNG TRỰC TIẾP TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'toggle_posted') {
      const publicId = String(body.publicId || '').trim();
      const posted = Boolean(body.posted);
      if (!publicId) {
        return res.status(400).json({ error: 'Thiếu publicId.' });
      }

      const uRes = await saveVideoContext(publicId, {
        caption: body.title || '',
        filename: body.fileName || '',
        posted,
        ratio: normalizeRatio(body.ratio),
        fbReelId: body.fbReelId || '',
        fbPages: body.fbPages || '',
        scheduledAt: body.scheduledAt || null
      });

      if (!uRes.ok) {
        return res.status(uRes.status).json({
          error: uRes.data?.error?.message || 'Không thể cập nhật trạng thái đã đăng.'
        });
      }

      return res.status(200).json({ ok: true, posted });
    }

    // 3c. CẬP NHẬT TỈ LỆ HIỂN THỊ / TẢI (1:1, 9:16, Gốc) TRỰC TIẾP TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'update_ratio') {
      const publicId = String(body.publicId || '').trim();
      const ratio = normalizeRatio(body.ratio);
      if (!publicId) {
        return res.status(400).json({ error: 'Thiếu publicId.' });
      }

      const uRes = await saveVideoContext(publicId, {
        caption: body.title || '',
        filename: body.fileName || '',
        posted: typeof body.posted === 'boolean' ? body.posted : false,
        ratio,
        fbReelId: body.fbReelId || '',
        fbPages: body.fbPages || '',
        scheduledAt: body.scheduledAt || null
      });

      if (!uRes.ok) {
        return res.status(uRes.status).json({
          error: uRes.data?.error?.message || 'Không thể cập nhật tỉ lệ video trên Cloudinary.'
        });
      }

      return res.status(200).json({ ok: true, ratio });
    }

    // 4. XÓA VIDEO TRỰC TIẾP TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'delete_video') {
      const publicId = String(body.publicId || '').trim();
      if (!publicId) return res.status(400).json({ error: 'Thiếu publicId.' });

      const dRes = await cldFetch(
        `${baseUrl}/resources/video/upload?public_ids[]=${encodeURIComponent(publicId)}&invalidate=true`,
        { method: 'DELETE', headers }
      );

      if (!dRes.ok) {
        return res.status(dRes.status).json({
          error: dRes.data?.error?.message || 'Không thể xóa video trên Cloudinary.'
        });
      }

      return res.status(200).json({ ok: true });
    }

    // 5. XÓA THƯ MỤC RỖNG TRÊN CLOUDINARY
    if (req.method === 'POST' && action === 'delete_folder') {
      const slug = slugify(body.slug || '');
      const fullPath = env.rootFolder ? `${env.rootFolder}/${slug}` : slug;
      const dRes = await cldFetch(`${baseUrl}/folders/${encodePathSegments(fullPath)}`, {
        method: 'DELETE',
        headers
      });

      if (!dRes.ok) {
        return res.status(dRes.status).json({
          error: dRes.data?.error?.message || 'Không thể xóa thư mục (hãy xóa hết video bên trong trước).'
        });
      }

      return res.status(200).json({ ok: true });
    }

    // Helper đọc / ghi file JSON raw trên Cloudinary (dùng chung cho ghi chú & Banner CTA)
    async function loadRawJson(publicId) {
      const metaRes = await cldFetch(
        `${baseUrl}/resources/raw/upload/${encodePathSegments(publicId)}`,
        { headers }
      );
      if (metaRes.status === 404 || !metaRes.ok) return null;
      const rawUrl = metaRes.data?.secure_url || metaRes.data?.url;
      if (!rawUrl) return null;
      const fileRes = await fetch(`${rawUrl}?t=${Date.now()}`, { cache: 'no-store' });
      if (!fileRes.ok) return null;
      return fileRes.json().catch(() => null);
    }

    async function saveRawJson(publicId, payload) {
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

      return cldFetch(`${baseUrl}/raw/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString()
      });
    }

    function sanitizeCtaEntry(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const posY = Number.isFinite(Number(raw.posY)) ? Math.round(Number(raw.posY)) : 315;
      const handX = Number.isFinite(Number(raw.handX)) ? Math.round(Number(raw.handX)) : 165;
      const handOffsetY = Number.isFinite(Number(raw.handOffsetY))
        ? Math.round(Number(raw.handOffsetY))
        : (Number.isFinite(Number(raw.handY)) ? Math.round(Number(raw.handY)) - posY : 60);
      const rawColor = String(raw.bgColor || 'ea580c').replace(/^#/, '').toLowerCase();
      const preset = ['edge', 'low', 'mid', 'custom'].includes(raw.preset) ? raw.preset : 'edge';
      return {
        enabled: Boolean(raw.enabled),
        text: String(raw.text || '').replace(/\s+/g, ' ').trim().slice(0, 300),
        bgColor: /^[0-9a-f]{6}$/.test(rawColor) ? rawColor : 'ea580c',
        showHand: raw.showHand !== false,
        handPublicId: String(raw.handPublicId || '').trim().slice(0, 120),
        preset,
        posY,
        handX,
        handOffsetY,
        handY: posY + handOffsetY,
        handWidth: Math.max(50, Math.min(240, Math.round(Number(raw.handWidth) || 105))),
        handAngle: Number.isFinite(Number(raw.handAngle)) ? Math.max(-180, Math.min(180, Math.round(Number(raw.handAngle)))) : 0,
        handFlipX: Boolean(raw.handFlipX)
      };
    }

    // 6. ĐỒNG BỘ GHI CHÚ / LINK LƯU SẴN (lưu thành 1 file JSON raw trên Cloudinary)
    const notesPublicId = env.rootFolder
      ? `${env.rootFolder}/_cloudvideo_notes.json`
      : '_cloudvideo_notes.json';

    if (req.method === 'GET' && action === 'get_notes') {
      const parsed = await loadRawJson(notesPublicId);
      return res.status(200).json({
        notes: Array.isArray(parsed?.notes) ? parsed.notes : [],
        updatedAt: parsed?.updatedAt || null
      });
    }

    if (req.method === 'POST' && action === 'save_notes') {
      const notes = Array.isArray(body.notes) ? body.notes : [];
      const payload = {
        notes: notes
          .map(n => ({
            id: String(n.id || ('note-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))),
            text: String(n.text || ''),
            updatedAt: Number(n.updatedAt) || Date.now()
          }))
          .filter(n => n.text.length > 0),
        updatedAt: new Date().toISOString()
      };

      const upRes = await saveRawJson(notesPublicId, payload);
      if (!upRes.ok) {
        return res.status(upRes.status).json({
          error: upRes.data?.error?.message || 'Không thể lưu ghi chú lên Cloudinary.'
        });
      }

      return res.status(200).json({ ok: true, notes: payload.notes, updatedAt: payload.updatedAt });
    }

    // 7. ĐỒNG BỘ CẤU HÌNH BANNER CTA, SPINTAX & LINK RIÊNG THEO TỪNG THƯ MỤC (_cloudvideo_cta.json)
    function sanitizeStringMap(raw, maxValLen = 1000) {
      const out = {};
      if (!raw || typeof raw !== 'object') return out;
      for (const [k, v] of Object.entries(raw).slice(0, 100)) {
        const key = String(k || '').trim();
        const val = String(v || '').trim().slice(0, maxValLen);
        if (!key || key === 'all' || !val) continue;
        out[key] = val;
      }
      return out;
    }

    const ctaPublicId = env.rootFolder
      ? `${env.rootFolder}/_cloudvideo_cta.json`
      : '_cloudvideo_cta.json';

    if (req.method === 'GET' && action === 'get_cta') {
      const parsed = await loadRawJson(ctaPublicId);
      const rawByFolder = parsed?.byFolder && typeof parsed.byFolder === 'object' ? parsed.byFolder : {};
      const byFolder = {};
      for (const [fid, val] of Object.entries(rawByFolder)) {
        const clean = sanitizeCtaEntry(val);
        if (clean) byFolder[String(fid).trim()] = clean;
      }
      return res.status(200).json({
        default: sanitizeCtaEntry(parsed?.default),
        byFolder,
        spintaxByFolder: sanitizeStringMap(parsed?.spintaxByFolder, 1500),
        linkByFolder: sanitizeStringMap(parsed?.linkByFolder, 500),
        hasFolderPrefs: Boolean(parsed?.hasFolderPrefs),
        updatedAt: parsed?.updatedAt || null
      });
    }

    if (req.method === 'POST' && action === 'save_cta') {
      const rawByFolder = body.byFolder && typeof body.byFolder === 'object' ? body.byFolder : {};
      const byFolder = {};
      for (const [fid, val] of Object.entries(rawByFolder).slice(0, 100)) {
        const key = String(fid || '').trim();
        if (!key || key === 'all') continue;
        const clean = sanitizeCtaEntry(val);
        if (clean) byFolder[key] = clean;
      }
      const hasFolderPrefs = Boolean(
        body.spintaxByFolder && typeof body.spintaxByFolder === 'object' ||
        body.linkByFolder && typeof body.linkByFolder === 'object'
      );
      const payload = {
        default: sanitizeCtaEntry(body.default),
        byFolder,
        spintaxByFolder: sanitizeStringMap(body.spintaxByFolder, 1500),
        linkByFolder: sanitizeStringMap(body.linkByFolder, 500),
        hasFolderPrefs,
        updatedAt: new Date().toISOString()
      };

      const upRes = await saveRawJson(ctaPublicId, payload);
      if (!upRes.ok) {
        return res.status(upRes.status).json({
          error: upRes.data?.error?.message || 'Không thể lưu cấu hình theo thư mục lên Cloudinary.'
        });
      }

      return res.status(200).json({ ok: true, ...payload });
    }

    return res.status(404).json({ error: 'Action không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({
      error: 'Lỗi máy chủ đồng bộ Cloudinary: ' + (err?.message || 'Không xác định')
    });
  }
};
