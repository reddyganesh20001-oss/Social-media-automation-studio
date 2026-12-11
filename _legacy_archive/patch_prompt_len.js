import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

content = content.replace(
  /const prompt = buildRankNewsPrompt\(liveArticles\);/g,
  `const prompt = buildRankNewsPrompt(liveArticles);
  console.log("Ranking prompt length:", prompt.length);`
);

fs.writeFileSync('server/geminiService.ts', content);
