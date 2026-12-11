import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

content = content.replace(
  /Keep all relevant articles, even if they cover similar topics from different sources\./g,
  `CRITICAL INSTRUCTION ON DUPLICATES:
You MUST thoroughly remove duplicate news stories. If multiple articles cover the exact same event, product launch, or announcement (even if from different sources), ONLY select the best and most comprehensive article representing that news event. The final 10 ranked articles must represent 10 distinct, unique news events.`
);

fs.writeFileSync('server/geminiService.ts', content);
