import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

// Replace getDefaultVideos
content = content.replace(
  'function getDefaultVideos(): AIVideo[] {',
  `function getDefaultVideos(): AIVideo[] {
  const today = new Date();
  const dateStr = today.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const ts = today.getTime();
`
);

content = content.replace(/publishedDate: "Jul [0-9]{2}, 2026",/g, "publishedDate: dateStr,");
content = content.replace(/timestamp: new Date\("2026-07-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"\)\.getTime\(\),/g, "timestamp: ts,");

fs.writeFileSync('server/geminiService.ts', content);
