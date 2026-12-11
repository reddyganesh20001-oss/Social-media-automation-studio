import fs from 'node:fs';
import path from 'node:path';

export interface BundledFontPaths {
  interRegular: string;
  interBold: string;
  jetbrainsMonoBold: string;
}

const FONT_FILENAMES = {
  interRegular: 'Inter-Regular.ttf',
  interBold: 'Inter-Bold.ttf',
  jetbrainsMonoBold: 'JetBrainsMono-Bold.ttf',
} as const;

let cachedPaths: BundledFontPaths | null = null;

function resolveFontFile(fontsDir: string, filename: string): string {
  const resolved = path.resolve(fontsDir, filename);
  if (!resolved.startsWith(fontsDir + path.sep)) {
    throw new Error(`Invalid font path outside assets/fonts: ${filename}`);
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`Bundled TTF font not found at ${resolved}. Ensure assets/fonts is traced.`);
  }
  return resolved;
}

/**
 * Resolves the bundled open-source `.ttf` font files from `assets/fonts/`.
 * Guarantees zero reliance on built-in PDFKit `.afm` files or OS system fonts.
 */
export function getBundledFontPaths(): BundledFontPaths {
  if (cachedPaths) {
    return cachedPaths;
  }

  const candidateDirs = [
    path.resolve(process.cwd(), 'assets', 'fonts'),
    path.resolve(process.cwd(), '.next', 'standalone', 'assets', 'fonts'),
  ];

  const fontsDir = candidateDirs.find((dir) => fs.existsSync(dir));
  if (!fontsDir) {
    throw new Error(
      `Bundled fonts directory not found. Checked: ${candidateDirs.join(', ')}`
    );
  }

  cachedPaths = {
    interRegular: resolveFontFile(fontsDir, FONT_FILENAMES.interRegular),
    interBold: resolveFontFile(fontsDir, FONT_FILENAMES.interBold),
    jetbrainsMonoBold: resolveFontFile(fontsDir, FONT_FILENAMES.jetbrainsMonoBold),
  };

  return cachedPaths;
}
