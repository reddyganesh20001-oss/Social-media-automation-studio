import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

// limit to 12 articles
content = content.replace(
  /if \(liveArticles\.length > 15\) \{\n\s*liveArticles = liveArticles\.slice\(0, 15\);\n\s*\}/g,
  `if (liveArticles.length > 12) {
    liveArticles = liveArticles.slice(0, 12);
  }`
);

// shorter prompt
content = content.replace(
  /Your task is to analyze these articles and rank the top 10 most important\/impactful ones based on their Growth Potential \(popularity and impact on the AI industry, score 1-10\) and Reach Speed \(how quickly the news is spreading\/virality potential, score 1-10\)\./g,
  `Rank the top 10 articles based on Growth Potential (impact on AI, 1-10) and Reach Speed (virality, 1-10).`
);

content = content.replace(
  /CRITICAL INSTRUCTION ON DUPLICATES: \nYou MUST thoroughly remove duplicate news stories\. If multiple articles cover the exact same event, product launch, or announcement \(even if from different sources\), ONLY select the best and most comprehensive article representing that news event\. The final 10 ranked articles must represent 10 distinct, unique news events\./g,
  `NOTE ON DUPLICATES: 
Remove duplicate news stories. If multiple articles cover the exact same event, ONLY select the best one. The final 10 ranked articles must represent 10 distinct news events.`
);

content = content.replace(
  /For each of the top 10 ranked articles, you must generate a clean JSON object with the following fields:/g,
  `For each top 10 article, generate a JSON object with:`
);

fs.writeFileSync('server/geminiService.ts', content);
