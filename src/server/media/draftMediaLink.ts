import type { UploadedImageAsset } from '@/shared/contracts';

const MARKER_PREFIX = '\n[[EDITORIAL_IMAGE_ASSET:';
const DISCLOSURE_MARKER_PREFIX = '\n[[SYNTHETIC_DISCLOSURE:';
const MARKER_SUFFIX = ']]';

export interface EncodedDraftExtras {
  imageAsset?: UploadedImageAsset | null;
  syntheticMediaDisclosure?: boolean;
  disclosureLabel?: string;
}

export function encodeDraftMediaPrompt(
  mediaPrompt: string,
  imageAsset?: UploadedImageAsset | null,
  extras?: Omit<EncodedDraftExtras, 'imageAsset'>
): string {
  const parts: string[] = [];
  const cleanPrompt = (mediaPrompt || '').trim();
  if (cleanPrompt) {
    parts.push(cleanPrompt);
  }
  if (imageAsset && imageAsset.id && imageAsset.url) {
    const safeAsset: UploadedImageAsset = {
      id: String(imageAsset.id),
      url: String(imageAsset.url),
      fileName: String(imageAsset.fileName || 'image.png'),
      mimeType: String(imageAsset.mimeType || 'image/png'),
      sizeBytes: Number(imageAsset.sizeBytes || 0),
    };
    parts.push(`${MARKER_PREFIX.trimStart()}${JSON.stringify(safeAsset)}${MARKER_SUFFIX}`);
  }
  if (extras?.syntheticMediaDisclosure) {
    const payload = {
      enabled: true,
      ...(extras.disclosureLabel?.trim()
        ? { label: extras.disclosureLabel.trim().slice(0, 180) }
        : {}),
    };
    parts.push(`${DISCLOSURE_MARKER_PREFIX.trimStart()}${JSON.stringify(payload)}${MARKER_SUFFIX}`);
  }
  return parts.join('\n').trim();
}

export function decodeDraftMediaPrompt(raw: string | null | undefined): {
  mediaPrompt: string;
  imageAsset: UploadedImageAsset | null;
  syntheticMediaDisclosure?: boolean;
  disclosureLabel?: string;
} {
  let working = typeof raw === 'string' ? raw : '';
  let imageAsset: UploadedImageAsset | null = null;
  let syntheticMediaDisclosure = false;
  let disclosureLabel: string | undefined;

  const discToken = '[[SYNTHETIC_DISCLOSURE:';
  const discStart = working.indexOf(discToken);
  if (discStart !== -1) {
    const discEnd = working.indexOf(MARKER_SUFFIX, discStart);
    if (discEnd > discStart) {
      const jsonPart = working.slice(discStart + discToken.length, discEnd);
      working = `${working.slice(0, discStart)} ${working.slice(discEnd + MARKER_SUFFIX.length)}`.trim();
      try {
        const parsed = JSON.parse(jsonPart) as { enabled?: unknown; label?: unknown };
        syntheticMediaDisclosure = Boolean(parsed.enabled);
        if (typeof parsed.label === 'string' && parsed.label.trim()) {
          disclosureLabel = parsed.label.trim();
        }
      } catch {
        // Ignore malformed marker
      }
    }
  }

  const markerToken = '[[EDITORIAL_IMAGE_ASSET:';
  const startIdx = working.indexOf(markerToken);
  if (startIdx !== -1) {
    const endIdx = working.indexOf(MARKER_SUFFIX, startIdx);
    if (endIdx > startIdx) {
      const jsonPart = working.slice(startIdx + markerToken.length, endIdx);
      working = `${working.slice(0, startIdx)} ${working.slice(endIdx + MARKER_SUFFIX.length)}`.trim();
      try {
        const parsed = JSON.parse(jsonPart) as Partial<UploadedImageAsset>;
        if (typeof parsed.id === 'string' && typeof parsed.url === 'string') {
          imageAsset = {
            id: parsed.id,
            url: parsed.url,
            fileName: typeof parsed.fileName === 'string' ? parsed.fileName : 'image.png',
            mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : 'image/png',
            sizeBytes: typeof parsed.sizeBytes === 'number' ? parsed.sizeBytes : 0,
          };
        }
      } catch {
        // Ignore corrupted marker
      }
    }
  }

  return {
    mediaPrompt: working.trim(),
    imageAsset,
    ...(syntheticMediaDisclosure ? { syntheticMediaDisclosure: true } : {}),
    ...(disclosureLabel ? { disclosureLabel } : {}),
  };
}
