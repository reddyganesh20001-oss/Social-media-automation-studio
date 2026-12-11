import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

// Trim to 15 articles to save tokens
content = content.replace(
  /if \(liveArticles\.length > 20\) \{\n\s*liveArticles = liveArticles\.slice\(0, 20\);\n\s*\}/g,
  `if (liveArticles.length > 15) {
    liveArticles = liveArticles.slice(0, 15);
  }`
);

// Truncate snippets in the prompt build
content = content.replace(
  /Snippet: \$\{art\.snippet\}/g,
  `Snippet: \${art.snippet ? art.snippet.substring(0, 200) + '...' : ''}`
);

fs.writeFileSync('server/geminiService.ts', content);
