import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

const replacement = `const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    const todayShortStr = today.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: \`Search Google for recent major artificial intelligence news articles, product launches, research papers, and startup funding stories published recently, ideally around \${dateStr}. 
Please search broadly across reputable tech and general news sites like TechCrunch, Wired, The Verge, VentureBeat, Reuters, Bloomberg, and specialized sites like artificialintelligence-news.com.

Find at least 15 distinct, real news articles.
For each article, compile:
1. title: The headline/title of the article
2. url: A real URL link to the original article
3. source: The reputable name of the source (e.g. Google Blog, TechCrunch, Wired, OpenAI Blog, VentureBeat, Reuters, Bloomberg, etc.)
4. publishedDate: The publication date, formatted as "\${todayShortStr}" or "\${yesterdayStr}"
5. publishedTime: The publication time, formatted as "HH:MM AM/PM" (e.g. "09:30 AM")
6. snippet: A short description/snippet of the article (2-3 sentences)

Return a JSON object containing an array of 'articles'.\`,
      config: {`;

content = content.replace(/const response = await ai\.models\.generateContent\(\{\n      model: "gemini-3\.5-flash",\n      contents: `Search Google for recent major artificial intelligence news articles, product launches, research papers, and startup funding stories published recently, ideally around \$\{dateStr\}\. \nPlease ensure to search and retrieve news from these specific sites as well:\n- artificialintelligence-news\.com\n- therundown\.ai\n- aimagazine\.com\n- thesummary\.ai\n\nFind at least 15 distinct, real news articles\.\nFor each article, compile:\n1\. title: The headline\/title of the article\n2\. url: A real URL link to the original article\n3\. source: The reputable name of the source \(e\.g\. Google Blog, TechCrunch, Wired, OpenAI Blog, VentureBeat, Reuters, Bloomberg, etc\.\)\n4\. publishedDate: The publication date, formatted as "Jul 10, 2026" or "Jul 09, 2026"\n5\. publishedTime: The publication time, formatted as "HH:MM AM\/PM" \(e\.g\. "09:30 AM"\)\n6\. snippet: A short description\/snippet of the article \(2-3 sentences\)\n\nReturn a JSON object containing an array of 'articles'\.`,\n      config: \{/g, replacement);

fs.writeFileSync('server/geminiService.ts', content);
