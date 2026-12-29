const crypto = require('crypto');
const scheduleReelHandler = require('./schedule-reel.js');

function getEnv() {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
    uploadPreset: (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim(),
    rootFolder: (process.env.CLOUDINARY_ROOT_FOLDER || 'video-upload').trim().replace(/^\/+|\/+$/g, ''),
    tiktokApiUrl: (process.env.TIKTOK_API_URL || 'https://www.tikwm.com/api/').trim()
  };
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}

function isValidTikTokUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return ['http:', 'https:'].includes(u.protocol) && /(?:^|\.)tiktok\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

async function resolveViaThirdParty(url, noWatermark, env) {
  // 3rd-party TikWM API
  const apiBase = env.tiktokApiUrl || 'https://www.tikwm.com/api/';
  const sep = apiBase.includes('?') ? '&' : '?';
  const endpoint = `${apiBase}${sep}url=${encodeURIComponent(url)}&hd=1`;
  const resp = await fetch(endpoint, {
    headers: { 'User-Agent': 'Mozilla/5.0 CloudVideoSync/1.0' },
  });
  const json = await resp.json().catch(() => ({}));
  const d = json?.data;
  if (!d || (!d.play && !d.wmplay)) {
    throw new Error(json?.msg || 'Không lấy được dữ liệu video từ API bên thứ 3');
  }
  const chosenUrl = noWatermark ? (d.hdplay || d.play || d.wmplay) : (d.wmplay || d.play);
  const resolvedVideoUrl = new URL(String(chosenUrl), apiBase).href;
  return {
    id: String(d.id || Date.now()),
    author: d.author?.unique_id ? `@${d.author.unique_id}` : (d.author?.nickname || '@tiktok'),
    title: String(d.title || 'Video TikTok').trim(),
    duration: Number(d.duration || 0),
    cover: String(d.cover || d.origin_cover || ''),
    videoUrl: resolvedVideoUrl,
    watermarkRemoved: Boolean(noWatermark && !resolvedVideoUrl.includes('wm')),
    provider: 'tikwm',
  };
}

async function uploadRemoteVideoToCloudinary(videoUrl, folderSlug, title, env) {
  if (!env.cloudName || !env.apiKey || !env.apiSecret) {
    throw new Error('Thiếu cấu hình CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET');
  }
  const cleanFolder = [env.rootFolder, folderSlug || 'tiktok-imported'].filter(Boolean).join('/');
  const publicId = `tk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const contextStr = `caption=${String(title || '').replace(/[|=]/g, ' ').slice(0, 240)}`;

  const paramsToSign = {
    asset_folder: cleanFolder,
    context: contextStr,
    public_id: publicId,
    timestamp,
  };
  const signBase = Object.keys(paramsToSign)
    .sort()
    .map(k => `${k}=${paramsToSign[k]}`)
    .join('&') + env.apiSecret;
  const signature = crypto.createHash('sha1').update(signBase).digest('hex');

  const form = new URLSearchParams();
  form.set('file', videoUrl);
  form.set('api_key', env.apiKey);
  form.set('timestamp', String(timestamp));
  form.set('signature', signature);
  form.set('public_id', publicId);
  form.set('asset_folder', cleanFolder);
  form.set('context', contextStr);

  const upRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}/video/upload`, {
    method: 'POST',
    body: form,
  });
  const data = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !data.secure_url) {
    throw new Error(data?.error?.message || 'Upload video TikTok lên Cloudinary thất bại');
  }
  return {
    publicId: data.public_id,
    secureUrl: data.secure_url,
    folder: cleanFolder,
    duration: data.duration || 0,
  };
}

function toScheduleReelPayload(job) {
  const srcUrl = String(job.cloudinaryUrl || job.videoUrl || '').trim();
  const desc = String(job.description || job.title || '').trim();
  const unix = Math.floor(Number(job.scheduledUnixTime || job.scheduledAt));
  const pageIds = Array.isArray(job.pageIds)
    ? job.pageIds
    : (job.pageId ? [job.pageId] : []);
  const isCld = srcUrl.startsWith('https://res.cloudinary.com/') && srcUrl.includes('/video/upload/');
  return {
    pageIds,
    publicId: String(job.publicId || '').trim(),
    cloudinaryUrl: srcUrl,
    description: desc,
    title: desc,
    scheduledUnixTime: unix,
    ratio: isCld ? (job.ratio || '9:16') : 'original',
    firstComment: String(job.firstComment || '').trim(),
    fileName: String(job.fileName || '').trim(),
    thumbUrl: String(job.thumbUrl || '').trim(),
    ...(job.cta ? { cta: job.cta } : {}),
  };
}

function invokeScheduleReel(payload) {
  return new Promise((resolve, reject) => {
    const mockReq = {
      method: 'POST',
      query: { action: 'schedule' },
      body: JSON.stringify(toScheduleReelPayload(payload)),
    };
    const mockRes = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(obj) {
        if (this.statusCode >= 400) {
          reject(new Error(obj?.error || obj?.message || `Schedule error ${this.statusCode}`));
        } else {
          resolve(obj);
        }
      },
    };
    Promise.resolve(scheduleReelHandler(mockReq, mockRes)).catch(reject);
  });
}

const MAX_HISTORY = 200;
const KEEP_HISTORY_DAYS = 30;

function getStatePublicId(env) {
  return env.rootFolder ? `${env.rootFolder}/_cloudvideo_tiktok.json` : '_cloudvideo_tiktok.json';
}

function encodePathSegments(p) {
  return String(p || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function sanitizeConfig(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const hours = Array.from(
    new Set(
      (Array.isArray(c.selectedHours) ? c.selectedHours : [])
        .map(Number)
        .filter(h => Number.isFinite(h) && h >= 0 && h <= 23)
    )
  ).sort((a, b) => a - b);
  return {
    hashtagMode: c.hashtagMode === 'custom' ? 'custom' : 'keep',
    customHashtags: String(c.customHashtags || '').slice(0, 500),
    mode: c.mode === 'same' ? 'same' : 'spread',
    selectedHours: hours.length ? hours : [6],
    intervalMinutes: Math.max(10, Math.min(1440, Math.round(Number(c.intervalMinutes) || 120))),
    noWatermark: c.noWatermark !== false,
    autoComment: c.autoComment !== false,
    selectedPageIds: Array.from(new Set((Array.isArray(c.selectedPageIds) ? c.selectedPageIds : []).map(x => String(x || '').trim()).filter(Boolean))),
    tiktokApiUrl: String(c.tiktokApiUrl || '').trim().slice(0, 300),
    firstCommentTemplate: String(c.firstCommentTemplate || '').slice(0, 1000),
    affiliateLink: String(c.affiliateLink || '').trim().slice(0, 500),
  };
}

function sanitizeHistory(items) {
  const nowSec = Math.floor(Date.now() / 1000);
  const minKeepSec = nowSec - KEEP_HISTORY_DAYS * 86400;
  const list = Array.isArray(items) ? items : [];
  return list
    .filter(h => h && typeof h === 'object')
    .map(h => ({
      ok: Boolean(h.ok),
      pageId: String(h.pageId || '').trim(),
      pageName: String(h.pageName || '').trim(),
      title: String(h.title || '').slice(0, 500),
      sourceUrl: String(h.sourceUrl || '').trim().slice(0, 500),
      tiktokVideoId: String(h.tiktokVideoId || '').trim().slice(0, 100),
      fbVideoId: String(h.fbVideoId || '').trim().slice(0, 100),
      scheduledAt: Math.floor(Number(h.scheduledAt) || 0),
      createdAt: Math.floor(Number(h.createdAt) || nowSec),
      ...(h.error ? { error: String(h.error).slice(0, 500) } : {}),
    }))
    .filter(h => (h.createdAt || h.scheduledAt || nowSec) >= minKeepSec)
    .slice(0, MAX_HISTORY);
}

async function loadStateFromCloud(env) {
  if (!env.cloudName || !env.apiKey || !env.apiSecret) {
    return { config: null, history: [], updatedAt: null, configured: false };
  }
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const auth = 'Basic ' + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64');
  const publicId = getStatePublicId(env);
  const metaRes = await fetch(`${baseUrl}/resources/raw/upload/${encodePathSegments(publicId)}`, {
    headers: { Authorization: auth },
  });
  if (metaRes.status === 404 || !metaRes.ok) {
    return { config: null, history: [], updatedAt: null, configured: true };
  }
  const meta = await metaRes.json().catch(() => ({}));
  const rawUrl = meta?.secure_url || meta?.url;
  if (!rawUrl) return { config: null, history: [], updatedAt: null, configured: true };
  const fileRes = await fetch(`${rawUrl}?t=${Date.now()}`, { cache: 'no-store' });
  if (!fileRes.ok) return { config: null, history: [], updatedAt: null, configured: true };
  const parsed = await fileRes.json().catch(() => ({}));
  return {
    config: parsed.config ? sanitizeConfig(parsed.config) : null,
    history: sanitizeHistory(parsed.history),
    updatedAt: parsed.updatedAt || null,
    configured: true,
  };
}

async function saveStateToCloud(env, rawBody) {
  if (!env.cloudName || !env.apiKey || !env.apiSecret) {
    throw new Error('Thiếu cấu hình Cloudinary.');
  }
  const baseUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}`;
  const publicId = getStatePublicId(env);
  const payload = {
    config: sanitizeConfig(rawBody.config),
    history: sanitizeHistory(rawBody.history),
    updatedAt: new Date().toISOString(),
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
    body: form.toString(),
  });
  const data = await upRes.json().catch(() => ({}));
  if (!upRes.ok) {
    throw new Error(data?.error?.message || `HTTP ${upRes.status}`);
  }
  return payload;
}

module.exports = async function handler(req, res) {
  const env = getEnv();
  const action = String(req.query?.action || '').trim();

  if (req.method === 'GET' && action === 'status') {
    return res.status(200).json({
      ok: true,
      tiktokApiUrl: env.tiktokApiUrl,
      cloudinaryConfigured: Boolean(env.cloudName && env.apiKey && env.apiSecret),
    });
  }

  if (req.method === 'GET' && action === 'get_state') {
    try {
      const data = await loadStateFromCloud(env);
      return res.status(200).json({ ok: true, ...data });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Không tải được trạng thái TikTok.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = readJsonBody(req);

  try {
    if (action === 'resolve') {
      const urls = Array.isArray(body.urls) ? body.urls : [];
      const noWatermark = body.noWatermark !== false;
      const cleanUrls = urls.map(u => String(u || '').trim()).filter(Boolean);
      if (!cleanUrls.length) {
        return res.status(400).json({ error: 'Vui lòng nhập ít nhất 1 link TikTok' });
      }

      const results = [];
      for (const url of cleanUrls.slice(0, 30)) {
        if (!isValidTikTokUrl(url)) {
          results.push({ sourceUrl: url, ok: false, error: 'Link TikTok không hợp lệ' });
          continue;
        }
        try {
          const info = await resolveViaThirdParty(url, noWatermark, env);
          results.push({ sourceUrl: url, ok: true, ...info });
        } catch (err) {
          results.push({ sourceUrl: url, ok: false, error: err.message });
        }
      }
      return res.status(200).json({ ok: true, items: results });
    }

    if (action === 'upload_cloudinary') {
      const videoUrl = String(body.videoUrl || '').trim();
      if (!videoUrl) return res.status(400).json({ error: 'Thiếu videoUrl' });
      const uploaded = await uploadRemoteVideoToCloudinary(
        videoUrl,
        body.folderSlug || 'tiktok-imported',
        body.title || '',
        env
      );
      return res.status(200).json({ ok: true, ...uploaded });
    }

    if (action === 'save_state') {
      const saved = await saveStateToCloud(env, body);
      return res.status(200).json({ ok: true, ...saved });
    }

    if (action === 'schedule_bulk') {
      const jobs = Array.isArray(body.jobs) ? body.jobs : [];
      if (!jobs.length) return res.status(400).json({ error: 'Không có job nào để lên lịch' });

      const results = [];
      const nowSec = Math.floor(Date.now() / 1000);
      for (const job of jobs) {
        const baseMeta = {
          pageId: job.pageId,
          pageName: job.pageName || '',
          title: job.title,
          sourceUrl: String(job.sourceUrl || '').trim(),
          tiktokVideoId: String(job.tiktokVideoId || '').trim(),
          scheduledAt: job.scheduledUnixTime || job.scheduledAt,
          createdAt: nowSec,
        };
        try {
          const out = await invokeScheduleReel(job);
          const fbVideoId = String(out?.video_id || out?.results?.[0]?.video_id || '');
          results.push({ ok: true, ...baseMeta, fbVideoId, data: out });
        } catch (err) {
          results.push({ ok: false, ...baseMeta, error: err.message });
        }
      }
      return res.status(200).json({
        ok: true,
        total: results.length,
        successCount: results.filter(r => r.ok).length,
        results,
      });
    }

    return res.status(400).json({ error: 'Action không hợp lệ' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Lỗi xử lý TikTok Bulk' });
  }
};
