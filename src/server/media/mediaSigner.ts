import crypto from 'node:crypto';

export type MediaAssetKind = 'carousel.pdf' | 'cover.png';

const SEVENTY_TWO_HOURS_SEC = 72 * 3600;
const FOURTEEN_DAYS_SEC = 14 * 86400;

const globalForMediaSigner = globalThis as unknown as {
  __socialEngineMediaSigningFallback?: string;
};

function getMediaSigningSecret(secretOverride?: string): string {
  if (secretOverride && secretOverride.trim().length >= 16) {
    return secretOverride.trim();
  }
  const envSecret = (process.env.MEDIA_SIGNING_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (!globalForMediaSigner.__socialEngineMediaSigningFallback) {
    globalForMediaSigner.__socialEngineMediaSigningFallback = crypto
      .randomBytes(32)
      .toString('hex');
  }
  return globalForMediaSigner.__socialEngineMediaSigningFallback;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function buildPayloadString(
  workspaceId: string,
  carouselId: string,
  assetKind: MediaAssetKind,
  expUnix: number
): string {
  return `${workspaceId}:${carouselId}:${assetKind}:${expUnix}`;
}

/**
 * Computes signed media expiry so Buffer's asynchronous crawler never hits an expired URL:
 * `exp = Math.max(scheduledAtUnix + 72 * 3600, nowUnix + 14 * 86400)`.
 */
export function computeSignedMediaExpiry(
  scheduledAt?: Date | string | number | null,
  nowUnix = Math.floor(Date.now() / 1000)
): number {
  let scheduledAtUnix = nowUnix;
  if (scheduledAt instanceof Date && !Number.isNaN(scheduledAt.getTime())) {
    scheduledAtUnix = Math.floor(scheduledAt.getTime() / 1000);
  } else if (typeof scheduledAt === 'string' && scheduledAt.trim()) {
    const parsed = Date.parse(scheduledAt);
    if (!Number.isNaN(parsed)) {
      scheduledAtUnix = Math.floor(parsed / 1000);
    }
  } else if (typeof scheduledAt === 'number' && Number.isFinite(scheduledAt)) {
    scheduledAtUnix = scheduledAt > 1e12 ? Math.floor(scheduledAt / 1000) : Math.floor(scheduledAt);
  }

  return Math.max(scheduledAtUnix + SEVENTY_TWO_HOURS_SEC, nowUnix + FOURTEEN_DAYS_SEC);
}

/**
 * Signs `${workspaceId}:${carouselId}:${assetKind}:${exp}` using HMAC-SHA256.
 */
export function signMediaToken(params: {
  workspaceId: string;
  carouselId: string;
  assetKind: MediaAssetKind;
  exp: number;
  secretOverride?: string;
}): string {
  const secret = getMediaSigningSecret(params.secretOverride);
  const payload = buildPayloadString(
    params.workspaceId,
    params.carouselId,
    params.assetKind,
    params.exp
  );
  const digest = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest();
  return toBase64Url(digest);
}

export interface MediaSignatureVerification {
  valid: boolean;
  reason?: string;
  expUnix?: number;
}

/**
 * Strictly validates expiry and HMAC-SHA256 signature via `crypto.timingSafeEqual`
 * BEFORE any database connection or transaction is opened.
 */
export function verifyMediaSignature(params: {
  workspaceId: string;
  carouselId: string;
  assetKind: MediaAssetKind;
  exp: string | number;
  sig: string;
  nowUnix?: number;
  secretOverride?: string;
}): MediaSignatureVerification {
  const workspaceId = (params.workspaceId || '').trim();
  const carouselId = (params.carouselId || '').trim();
  const sig = (params.sig || '').trim();

  if (!workspaceId || !carouselId || !sig) {
    return { valid: false, reason: 'Missing required signed media parameters.' };
  }

  // Reject characters that should never appear in CUID/UUID identifiers
  if (
    workspaceId.length > 128 ||
    carouselId.length > 128 ||
    !/^[a-zA-Z0-9_-]+$/.test(workspaceId) ||
    !/^[a-zA-Z0-9_-]+$/.test(carouselId)
  ) {
    return { valid: false, reason: 'Malformed identifier segment.' };
  }

  const expStr = String(params.exp ?? '').trim();
  if (!/^\d{9,12}$/.test(expStr)) {
    return { valid: false, reason: 'Malformed expiry timestamp.' };
  }
  const expUnix = Number.parseInt(expStr, 10);
  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expUnix) || expUnix <= nowUnix) {
    return { valid: false, reason: 'Signed media URL has expired.' };
  }

  const expectedSig = signMediaToken({
    workspaceId,
    carouselId,
    assetKind: params.assetKind,
    exp: expUnix,
    secretOverride: params.secretOverride,
  });

  const providedBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Invalid media signature.' };
  }

  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'Invalid media signature.' };
  }

  return { valid: true, expUnix };
}

export function buildSignedMediaUrl(params: {
  baseUrl?: string;
  workspaceId: string;
  carouselId: string;
  assetKind: MediaAssetKind;
  scheduledAt?: Date | string | number | null;
  exp?: number;
  secretOverride?: string;
}): { url: string; exp: number; sig: string } {
  const rawBase = (
    params.baseUrl ||
    process.env.APP_URL ||
    'http://127.0.0.1:3000'
  ).trim();
  const cleanBase = rawBase.replace(/\/+$/, '');
  const exp = params.exp ?? computeSignedMediaExpiry(params.scheduledAt);
  const sig = signMediaToken({
    workspaceId: params.workspaceId,
    carouselId: params.carouselId,
    assetKind: params.assetKind,
    exp,
    secretOverride: params.secretOverride,
  });

  const url = `${cleanBase}/api/v1/media/carousel/${encodeURIComponent(
    params.workspaceId
  )}/${encodeURIComponent(params.carouselId)}/${exp}/${sig}/${params.assetKind}`;

  return { url, exp, sig };
}

export function signUploadedAssetToken(params: {
  workspaceId: string;
  assetId: string;
  exp: number;
  secretOverride?: string;
}): string {
  const secret = getMediaSigningSecret(params.secretOverride);
  const payload = `${params.workspaceId}:${params.assetId}:uploaded_asset:${params.exp}`;
  const digest = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest();
  return toBase64Url(digest);
}

export function verifyUploadedAssetSignature(params: {
  workspaceId: string;
  assetId: string;
  exp: string | number;
  sig: string;
  nowUnix?: number;
  secretOverride?: string;
}): MediaSignatureVerification {
  const workspaceId = (params.workspaceId || '').trim();
  const assetId = (params.assetId || '').trim();
  const sig = (params.sig || '').trim();

  if (!workspaceId || !assetId || !sig) {
    return { valid: false, reason: 'Missing required signed asset parameters.' };
  }

  if (
    workspaceId.length > 128 ||
    assetId.length > 128 ||
    !/^[a-zA-Z0-9_-]+$/.test(workspaceId) ||
    !/^[a-zA-Z0-9_-]+$/.test(assetId)
  ) {
    return { valid: false, reason: 'Malformed identifier segment.' };
  }

  const expStr = String(params.exp ?? '').trim();
  if (!/^\d{9,12}$/.test(expStr)) {
    return { valid: false, reason: 'Malformed expiry timestamp.' };
  }
  const expUnix = Number.parseInt(expStr, 10);
  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expUnix) || expUnix <= nowUnix) {
    return { valid: false, reason: 'Signed asset URL has expired.' };
  }

  const expectedSig = signUploadedAssetToken({
    workspaceId,
    assetId,
    exp: expUnix,
    secretOverride: params.secretOverride,
  });

  const providedBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'Invalid asset signature.' };
  }

  return { valid: true, expUnix };
}

export function buildSignedUploadedAssetUrl(params: {
  baseUrl?: string;
  workspaceId: string;
  assetId: string;
  fileName: string;
  exp?: number;
  secretOverride?: string;
}): { url: string; exp: number; sig: string } {
  const rawBase = (params.baseUrl || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const exp = params.exp ?? computeSignedMediaExpiry(null);
  const sig = signUploadedAssetToken({
    workspaceId: params.workspaceId,
    assetId: params.assetId,
    exp,
    secretOverride: params.secretOverride,
  });
  const safeName = (params.fileName || 'image.png').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const path = `/api/v1/media/asset/${encodeURIComponent(
    params.workspaceId
  )}/${encodeURIComponent(params.assetId)}/${exp}/${sig}/${encodeURIComponent(safeName)}`;

  return {
    url: rawBase ? `${rawBase}${path}` : path,
    exp,
    sig,
  };
}

