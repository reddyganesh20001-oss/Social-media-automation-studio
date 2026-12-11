import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

// Reduce initial parallel fetch timeouts
content = content.replace(
  /withTimeout\(fetchAINewsFromGoogleSearch\(settings\), 15000, \[\]\)/g,
  'withTimeout(fetchAINewsFromGoogleSearch(settings), 10000, [])'
);
content = content.replace(
  /withTimeout\(fetchLiveNewsFromFeeds\(\), 15000, \[\]\)/g,
  'withTimeout(fetchLiveNewsFromFeeds(), 8000, [])'
);
content = content.replace(
  /withTimeout\(fetchAIVideosWithGrounding\(settings\), 15000, \[\]\)/g,
  'withTimeout(fetchAIVideosWithGrounding(settings), 8000, [])'
);

// Remove the retry in the Gemini generation block to fail fast and trigger the fallback within Nginx timeout bounds
const geminiBlockOld = `
      try {
        const response = await withTimeout(ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction: "You are an expert AI news analyst specializing in market trends and information dissemination.",
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            temperature: 0.5
          },
        }), 30000, null);
        if (!response) throw new Error("Gemini generation timed out");
        const jsonText = response.text?.trim();
        if (!jsonText) throw new Error("Empty response from Gemini");
        rawArticles = JSON.parse(jsonText);
      } catch (error) {
        console.warn("Gemini generation failed, retrying once...", error);
        // Retry once with fallback prompt without schema
        const response = await withTimeout(ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction: "You are an expert AI news analyst. Produce a raw JSON array matching the requested structure.",
            temperature: 0.5
          },
        }), 30000, null);
        if (!response) throw new Error("Gemini retry timed out");
        const jsonText = response.text?.trim();
        if (!jsonText) throw new Error("Empty response from Gemini during retry");
        rawArticles = parseAndCleanJson<any[]>(jsonText);
      }
`;

const geminiBlockNew = `
      const response = await withTimeout(ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction: "You are an expert AI news analyst specializing in market trends and information dissemination.",
          responseMimeType: "application/json",
          responseSchema: responseSchema,
          temperature: 0.5
        },
      }), 25000, null);
      if (!response) throw new Error("Gemini generation timed out");
      const jsonText = response.text?.trim();
      if (!jsonText) throw new Error("Empty response from Gemini");
      rawArticles = JSON.parse(jsonText);
`;

// wait, the geminiBlockOld has whitespace variations, I'll use a regex replacement

fs.writeFileSync('server/geminiService.ts', content);
