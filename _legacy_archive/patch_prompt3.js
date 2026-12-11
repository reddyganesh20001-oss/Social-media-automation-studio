import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

content = content.replace(
  /NOTE ON DUPLICATES: \nRemove duplicate news stories\. If multiple articles cover the exact same event, ONLY select the best one\. The final 10 ranked articles must represent 10 distinct news events\./g,
  `Keep all relevant articles, even if they cover similar topics from different sources.`
);

fs.writeFileSync('server/geminiService.ts', content);
