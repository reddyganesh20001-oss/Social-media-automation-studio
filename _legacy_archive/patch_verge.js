import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

content = content.replace(
  /\{ url: 'https:\/\/www\.theverge\.com\/ai-artificial-intelligence\/rss\/index\.xml', name: 'The Verge' \}/g,
  `{ url: 'https://www.theverge.com/rss/index.xml', name: 'The Verge' }`
);

fs.writeFileSync('server/geminiService.ts', content);
