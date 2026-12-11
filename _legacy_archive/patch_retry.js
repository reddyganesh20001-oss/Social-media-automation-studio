import fs from 'fs';

let content = fs.readFileSync('server/geminiService.ts', 'utf8');

// replace the catch block and retry inside Gemini flow
content = content.replace(/try\s*\{\s*const response = await withTimeout\(ai\.models\.generateContent\(\{[\s\S]*?rawArticles = parseAndCleanJson<any\[\]>\(jsonText\);\s*\}/, 
`const response = await withTimeout(ai.models.generateContent({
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
        rawArticles = JSON.parse(jsonText);`);

fs.writeFileSync('server/geminiService.ts', content);
