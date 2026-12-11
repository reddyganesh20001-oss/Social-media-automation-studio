import type React from 'react';

const VERIFIED_FALLBACK_IMAGES = [
  'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1639762681485-074b7f938ba0?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=800&q=80',
];

export function getSafeFallbackImage(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  return VERIFIED_FALLBACK_IMAGES[Math.abs(hash) % VERIFIED_FALLBACK_IMAGES.length];
}

export function getDisplayImageUrl(rawUrl: string | undefined, seed: string): string {
  if (!rawUrl || !rawUrl.startsWith('http')) {
    return getSafeFallbackImage(seed);
  }
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === 'images.unsplash.com' ||
      parsed.hostname.endsWith('.ytimg.com') ||
      parsed.hostname === 'i.ytimg.com'
    ) {
      return rawUrl;
    }
    return `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
  } catch {
    return getSafeFallbackImage(seed);
  }
}

export function handleImageFallback(e: React.SyntheticEvent<HTMLImageElement>, seed: string): void {
  const img = e.currentTarget;
  if (img.dataset.fallbackApplied === 'true') return;
  img.dataset.fallbackApplied = 'true';
  img.src = getSafeFallbackImage(seed);
}
