import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

const replacement = `const feeds = [
    { url: 'https://news.google.com/rss/search?q=Artificial+Intelligence+when:1d&hl=en-US&gl=US&ceid=US:en', name: 'Google News' },
    { url: 'https://techcrunch.com/category/artificial-intelligence/feed/', name: 'TechCrunch' },
    { url: 'https://venturebeat.com/category/ai/feed/', name: 'VentureBeat' },
    { url: 'https://www.artificialintelligence-news.com/feed/', name: 'AI News' },
    { url: 'https://www.wired.com/feed/category/science/latest/rss', name: 'Wired' },
    { url: 'https://www.theverge.com/ai-artificial-intelligence/rss/index.xml', name: 'The Verge' }
  ];`;

content = content.replace(/const feeds = \[\s*\{ url: 'https:\/\/news\.google\.com[^\]]+\];/m, replacement);

fs.writeFileSync('server/geminiService.ts', content);
