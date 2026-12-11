import { decodeHtmlEntities, sanitizeTechnicalText } from './markdownSanitizer';

export function extractPostHogHandbookArticle(html: string): {
  title: string;
  cleanMarkdown: string;
  urlsStrippedCount: number;
} {
  const ogTitle = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  )?.[1];
  const h1Title = html
    .match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
    ?.replace(/<[^>]+>/g, '')
    .trim();
  const title = decodeHtmlEntities(
    (h1Title || ogTitle || 'Engineering Article - PostHog').trim()
  ).slice(0, 180);

  const articleBody =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
    html;

  const withoutChrome = articleBody
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(
      /<div[^>]+class="[^"]*(?:toc|table-of-contents|sidebar|breadcrumbs|contributors|community-questions)[^"]*"[\s\S]*?<\/div>/gi,
      ' '
    )
    .replace(/Edit this page on GitHub/gi, '');

  const { cleanMarkdown, urlsStrippedCount } = sanitizeTechnicalText(withoutChrome, true, 12000);
  if (cleanMarkdown.length < 120) {
    throw new Error(
      `PostHog handbook extraction yielded insufficient body (${cleanMarkdown.length} chars).`
    );
  }

  return { title, cleanMarkdown, urlsStrippedCount };
}

export function extractArxivPayload(html: string): {
  title?: string;
  bodyHtml: string;
} {
  const metaTitle = html.match(
    /<meta[^>]+name=["']citation_title["'][^>]+content=["']([^"']+)["']/i
  )?.[1];
  const h1Title = html
    .match(/<h1[^>]+class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
    ?.replace(/<span[^>]*>Title:<\/span>/i, '')
    .replace(/<[^>]+>/g, '')
    .trim();
  const abstractBlock = html.match(
    /<blockquote[^>]+class="[^"]*abstract[^"]*"[^>]*>([\s\S]*?)<\/blockquote>/i
  )?.[1];
  const commentsBlock = html.match(
    /<td[^>]+class="[^"]*tablecell comments[^"]*"[^>]*>([\s\S]*?)<\/td>/i
  )?.[1];

  const cleanTitle = decodeHtmlEntities((metaTitle || h1Title || '').replace(/\s+/g, ' ').trim());

  if (abstractBlock) {
    const cleanedAbstract = abstractBlock.replace(/<span[^>]*>Abstract:<\/span>/i, '').trim();
    const extraNotes = commentsBlock ? `<p>Paper notes: ${commentsBlock}</p>` : '';
    return {
      title: cleanTitle || undefined,
      bodyHtml: `<article><h1>${cleanTitle}</h1><p>${cleanedAbstract}</p>${extraNotes}</article>`,
    };
  }

  return { title: cleanTitle || undefined, bodyHtml: html };
}

export function extractGitHubRawReadme(
  rawMarkdown: string,
  fallbackPath: string
): {
  title: string;
  cleanMarkdown: string;
  urlsStrippedCount: number;
} {
  const withoutHtmlBanners = rawMarkdown
    .replace(/<p[^>]+align=["']center["'][^>]*>[\s\S]*?<\/p>/gi, ' ')
    .replace(/<div[^>]+align=["']center["'][^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<picture[\s\S]*?<\/picture>/gi, ' ')
    .replace(/<img[^>]*>/gi, ' ');

  const headingMatch =
    rawMarkdown.match(/^#\s+(.+)$/m)?.[1] ??
    rawMarkdown.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const derivedTitle = headingMatch
    ? decodeHtmlEntities(
        headingMatch
          .replace(/<[^>]+>/g, '')
          .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/\s+/g, ' ')
          .trim()
      )
    : fallbackPath.replace(/^\/+/, '');

  const { cleanMarkdown, urlsStrippedCount } = sanitizeTechnicalText(
    withoutHtmlBanners,
    false,
    12000
  );

  return {
    title: (derivedTitle || 'GitHub Repository README').slice(0, 180),
    cleanMarkdown,
    urlsStrippedCount,
  };
}

