import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

content = content.replace(
  'export async function analyzeAndRankAINewsServer(settings?: UserSettings): Promise<{ articles: RankedArticle[]; videos: AIVideo[] }> {',
  `export async function analyzeAndRankAINewsServer(settings?: UserSettings): Promise<{ articles: RankedArticle[]; videos: AIVideo[] }> {
  const today = new Date();
  const dateStr = today.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const ts = today.getTime();`
);

fs.writeFileSync('server/geminiService.ts', content);
