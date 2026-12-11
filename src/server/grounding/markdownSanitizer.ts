export interface SanitizeResult {
  cleanMarkdown: string;
  urlsStrippedCount: number;
  rawCharCount: number;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function sanitizeTechnicalText(
  raw: string,
  isHtml: boolean,
  maxChars = 12000
): SanitizeResult {
  const rawCharCount = raw.length;
  let working = raw;

  if (isHtml) {
    working = working
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');

    const mainScope =
      working.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
      working.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
      working;

    const blocks = Array.from(
      mainScope.matchAll(/<(h1|h2|h3|h4|p|li|pre|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)
    )
      .map((m) => {
        const tag = m[1].toLowerCase();
        const text = decodeHtmlEntities(
          m[2]
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        );
        if (!text) return '';
        if (tag.startsWith('h')) return `## ${text}`;
        if (tag === 'li') return `- ${text}`;
        return text;
      })
      .filter(
        (line) =>
          line.length >= 25 &&
          !/^(subscribe|sign up|cookie|privacy policy|terms of service|advertisement|accept all|skip to content)/i.test(
            line
          )
      );

    working = blocks.join('\n\n');
  }

  let urlsStrippedCount = 0;

  // Strip Markdown badges and inline images (common GitHub README link bombs)
  working = working.replace(/\[!\[[^\]]*\]\([^)]+\)\]\([^)]+\)/g, () => {
    urlsStrippedCount += 2;
    return '';
  });

  working = working.replace(/!\[[^\]]*\]\([^)]+\)/g, () => {
    urlsStrippedCount++;
    return '';
  });

  working = working.replace(/\[\s*\]\([^)]+\)/g, () => {
    urlsStrippedCount++;
    return '';
  });

  // Preserve anchor text while neutralizing embedded URLs
  working = working.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, (_, label: string) => {
    urlsStrippedCount++;
    return label.trim();
  });

  // Reference-style markdown link definitions
  working = working.replace(/^\s*\[[^\]]+\]:\s*https?:\/\/\S+.*$/gim, () => {
    urlsStrippedCount++;
    return '';
  });

  // Bare http(s) URLs
  working = working.replace(/https?:\/\/[^\s)>\]"']+/gi, () => {
    urlsStrippedCount++;
    return '';
  });

  // Clean residual HTML tags and normalize whitespace
  working = decodeHtmlEntities(working.replace(/<[^>]+>/g, ' '))
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);

  return {
    cleanMarkdown: working,
    urlsStrippedCount,
    rawCharCount,
  };
}
