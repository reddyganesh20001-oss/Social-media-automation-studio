import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  CarouselDeckPlan,
  CarouselSlide,
  ConceptOutlineItem,
  ConceptResearchDossier,
  EditorialAspectRatio,
  EditorialCardLayout,
  EditorialCardSpec,
  ImageProviderId,
  ImageProviderStatus,
  UserSettings,
} from "../types";
import { fetchArticleContent } from "./geminiService";
import {
  LINKEDIN_CAROUSEL_BLUEPRINT_PROMPT,
  VOICE_REGISTER_INSTRUCTIONS,
} from "./platformPlaybook";
import { assertSafeExternalUrl } from "./urlGuard";

const GEMINI_TEXT_MODEL_FALLBACKS = [
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
];

function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractJsonObject(raw: string): any {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model returned an invalid JSON payload.");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

async function generateStructuredJson(prompt: string, settings?: UserSettings): Promise<any> {
  const provider = settings?.provider || "server_default";
  const customKey = (settings?.apiKey || "").trim();
  const customModel = (settings?.model || "").trim();
  const customBaseUrl = (settings?.customBaseUrl || "").trim();

  // Attempt configured external text provider if supplied
  if (
    provider !== "server_default" &&
    provider !== "gemini" &&
    customKey
  ) {
    try {
      let endpoint = "https://api.openai.com/v1/chat/completions";
      let model = customModel || "gpt-4o-mini";

      if (provider === "groq") {
        endpoint = "https://api.groq.com/openai/v1/chat/completions";
        model = customModel || "llama-3.3-70b-versatile";
      } else if (provider === "openrouter") {
        endpoint = "https://openrouter.ai/api/v1/chat/completions";
        model = customModel || "openai/gpt-4o-mini";
      } else if (provider === "custom_openai" && customBaseUrl) {
        const safeUrl = await assertSafeExternalUrl(customBaseUrl);
        endpoint = `${safeUrl.toString().replace(/\/+$/, "")}/chat/completions`;
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${customKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content: "Return strictly valid JSON only with zero markdown commentary.",
            },
            { role: "user", content: prompt },
          ],
          response_format: { type: "json_object" },
        }),
      });

      if (res.ok) {
        const json: any = await res.json();
        const content = json?.choices?.[0]?.message?.content;
        if (typeof content === "string" && content.trim()) {
          return extractJsonObject(content);
        }
      }
    } catch {
      // Fall through seamlessly to built-in Gemini
    }
  }

  // Server-side Gemini with automatic resilient fallback across free-tier models
  const ai = getServerGeminiClient();
  if (!ai) {
    throw new Error("Server GEMINI_API_KEY is not configured.");
  }

  let lastError: unknown = null;
  for (const model of GEMINI_TEXT_MODEL_FALLBACKS) {
    const config: Record<string, any> = {
      responseMimeType: "application/json",
    };
    if (model.startsWith("gemini-4-")) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config,
        });

        const text = (response.text || "").trim();
        if (!text) {
          throw new Error(`Empty response from ${model}`);
        }
        return extractJsonObject(text);
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === 1 && /503|UNAVAILABLE|high demand|overloaded/i.test(msg)) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      }
    }
  }

  throw new Error(formatGeminiError(lastError, "All free-tier Gemini models are briefly busy. Please retry in a few seconds."));
}

function formatGeminiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || "");
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(raw)) {
    return "Free-tier Gemini is briefly experiencing high demand. Please retry in a few seconds.";
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return "Free-tier Gemini rate limit reached momentarily. Please wait a moment and try again.";
  }
  if (/403|401|API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
    return "Gemini API key validation failed. Check your key in Settings > Secrets.";
  }
  return raw && !raw.trim().startsWith("{") ? raw : fallback;
}

export function getImageProvidersStatus(): ImageProviderStatus[] {
  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());
  const hasOpenRouter = Boolean((process.env.OPENROUTER_API_KEY || "").trim());
  const hasCustom = Boolean(
    (process.env.CUSTOM_IMAGE_BASE_URL || "").trim() &&
      (process.env.CUSTOM_IMAGE_API_KEY || "").trim()
  );

  return [
    {
      id: "gemini_svg",
      label: "Free AI Diagrams & Vector Art (Gemini Free Tier)",
      configured: hasGemini,
      defaultModel: "gemini-4-hydrogen",
      secretHint: "Included Free (Built-in Gemini)",
      description: "100% free editorial technical diagrams, flowcharts & vector visuals powered by free-tier Gemini.",
    },
    {
      id: "openrouter",
      label: "OpenRouter Paid Images (Optional Later)",
      configured: hasOpenRouter,
      defaultModel:
        (process.env.OPENROUTER_IMAGE_MODEL || "").trim() ||
        "google/gemini-3.1-flash-lite-image",
      secretHint: "OPENROUTER_API_KEY (Paid credits)",
      description: "Photorealistic / raster models via OpenRouter paid credits (add later if desired).",
    },
    {
      id: "openai",
      label: "OpenAI Images (Optional Later)",
      configured: hasOpenAI,
      defaultModel: "gpt-image-1",
      secretHint: "OPENAI_API_KEY (Paid)",
      description: "High-precision raster artwork via OpenAI Images API (optional paid upgrade).",
    },
    {
      id: "custom_openai",
      label: "Custom OpenAI-Compatible (Optional Later)",
      configured: hasCustom,
      defaultModel: (process.env.CUSTOM_IMAGE_MODEL || "").trim() || "black-forest-labs/FLUX.1-schnell",
      secretHint: "CUSTOM_IMAGE_BASE_URL + CUSTOM_IMAGE_API_KEY",
      description: "Connect Together AI, Fireworks, or any self-hosted OpenAI-compatible image server.",
    },
  ];
}

function mapAspectToDimensions(aspectRatio: EditorialAspectRatio): { width: number; height: number } {
  if (aspectRatio === "16:9") return { width: 1600, height: 900 };
  if (aspectRatio === "4:5") return { width: 1080, height: 1350 };
  return { width: 1200, height: 1200 };
}

function sanitizeSvgMarkup(raw: string, width: number, height: number): string {
  const fenced = raw.match(/```(?:svg|xml|html)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : raw;
  const svgMatch = candidate.match(/<svg[\s\S]*?<\/svg>/i);
  if (!svgMatch) {
    throw new Error("Free vector illustrator returned an invalid SVG payload.");
  }

  let svg = svgMatch[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:xlink:)?href\s*=\s*(?:"(?:javascript:|https?:|\/\/)[^"]*"|'(?:javascript:|https?:|\/\/)[^']*')/gi, "")
    .trim();

  if (!/\bxmlns=/.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox=/.test(svg)) {
    svg = svg.replace(/^<svg/i, `<svg viewBox="0 0 ${width} ${height}"`);
  }
  if (!/\bwidth=/.test(svg)) {
    svg = svg.replace(/^<svg/i, `<svg width="${width}"`);
  }
  if (!/\bheight=/.test(svg)) {
    svg = svg.replace(/^<svg/i, `<svg height="${height}"`);
  }
  return svg;
}

function mapAspectToOpenAiSize(aspectRatio: EditorialAspectRatio): string {
  if (aspectRatio === "16:9") return "1536x1024";
  if (aspectRatio === "4:5") return "1024x1536";
  return "1024x1024";
}

export async function generateExternalImageServer(params: {
  provider: ImageProviderId;
  prompt: string;
  aspectRatio: EditorialAspectRatio;
  stylePreset: string;
  modelOverride?: string;
}): Promise<{
  imageDataUrl: string;
  mimeType: string;
  providerUsed: ImageProviderId;
  modelUsed: string;
}> {
  const { provider, prompt, aspectRatio, stylePreset, modelOverride } = params;
  const cleanPrompt = [
    prompt.trim(),
    `Visual style: ${stylePreset}.`,
    "Clean modern technology editorial aesthetic, high contrast, uncluttered composition, zero watermarks, avoid garbled text.",
  ].join(" ");

  if (provider === "gemini_svg") {
    const ai = getServerGeminiClient();
    if (!ai) {
      throw new Error("Built-in free Gemini API key is unavailable on the server.");
    }
    const { width, height } = mapAspectToDimensions(aspectRatio);
    const svgPrompt = `You are a world-class technical editorial graphic designer (Linear, Stripe, The Verge, Apple Keynote aesthetic).
Design a crisp, publication-ready **standalone SVG graphic** (${width}x${height}, aspect ratio ${aspectRatio}) for an AI/Tech social post on X, Threads, or LinkedIn.

BRIEF:
${prompt.trim()}

VISUAL STYLE:
${stylePreset}

STRICT DESIGN & TECHNICAL RULES:
1. Return ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">...</svg> markup. No markdown explanation.
2. Build an Obsidian Dark Mode minimalist technical architecture composition (#0F172A slate background, crisp #F8FAFC white typography & monospace labels, layered #162033 / #1E293B surface cards with subtle #334155 borders, and electric teal #06B6D4 data flow arrows & accents). Zero photorealistic clutter.
3. Include clear visual architecture elements: connected nodes, clean directional flow arrows, modular system boxes or telemetry comparison bars, and crisp short labels (<= 4 words per label) using monospace / sans-serif fonts so every word fits comfortably inside its box with zero clipping or overlap.
4. Keep at least 64px outer padding on all sides.
5. NEVER include <script>, <foreignObject>, external image URLs, or event handlers. Use pure vector SVG elements (<defs>, <linearGradient>, <radialGradient>, <rect>, <circle>, <path>, <line>, <g>, <text>).`;

    let lastError: unknown = null;
    for (const model of GEMINI_TEXT_MODEL_FALLBACKS) {
      const config: Record<string, any> = {};
      if (model.startsWith("gemini-4-")) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: svgPrompt,
            config,
          });
          const rawText = (response.text || "").trim();
          if (!rawText) throw new Error(`Empty SVG response from ${model}`);
          const cleanSvg = sanitizeSvgMarkup(rawText, width, height);
          const b64 = Buffer.from(cleanSvg, "utf-8").toString("base64");
          return {
            imageDataUrl: `data:image/svg+xml;base64,${b64}`,
            mimeType: "image/svg+xml",
            providerUsed: "gemini_svg",
            modelUsed: `${model} (free tier)`,
          };
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          if (attempt === 1 && /503|UNAVAILABLE|high demand|overloaded/i.test(msg)) {
            await new Promise((r) => setTimeout(r, 900));
            continue;
          }
          break;
        }
      }
    }
    throw new Error(formatGeminiError(lastError, "Free Gemini diagram studio is briefly busy. Please retry in a few seconds."));
  }

  if (provider === "openai") {
    const apiKey = (process.env.OPENAI_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error(
        "OpenAI Images is not configured yet. Switch to Free AI Diagrams & Vector Art (Gemini Free Tier) or use Editorial Visual Cards at $0 cost."
      );
    }
    const model = (modelOverride || "").trim() || "gpt-image-1";
    const body: Record<string, any> = {
      model,
      prompt: cleanPrompt,
      size: mapAspectToOpenAiSize(aspectRatio),
      n: 1,
    };
    if (model === "dall-e-3") {
      body.size = aspectRatio === "16:9" ? "1792x1024" : aspectRatio === "4:5" ? "1024x1792" : "1024x1024";
      body.response_format = "b64_json";
    }

    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `OpenAI image generation failed (HTTP ${res.status}).`);
    }

    const b64 = data?.data?.[0]?.b64_json;
    const remoteUrl = data?.data?.[0]?.url;
    if (typeof b64 === "string" && b64.length > 0) {
      return {
        imageDataUrl: `data:image/png;base64,${b64}`,
        mimeType: "image/png",
        providerUsed: "openai",
        modelUsed: model,
      };
    }
    if (typeof remoteUrl === "string" && remoteUrl.startsWith("http")) {
      const imgRes = await fetch(remoteUrl);
      const buf = Buffer.from(await imgRes.arrayBuffer());
      const mime = imgRes.headers.get("content-type") || "image/png";
      return {
        imageDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
        mimeType: mime,
        providerUsed: "openai",
        modelUsed: model,
      };
    }
    throw new Error("OpenAI returned no image data.");
  }

  if (provider === "openrouter") {
    const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error(
        "OpenRouter Images is not configured yet. Switch to Free AI Diagrams & Vector Art (Gemini Free Tier) for $0 illustrations."
      );
    }
    const model =
      (modelOverride || "").trim() ||
      (process.env.OPENROUTER_IMAGE_MODEL || "").trim() ||
      "google/gemini-3.1-flash-lite-image";

    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        modalities: ["image", "text"],
        image_config: {
          aspect_ratio: aspectRatio === "4:5" ? "3:4" : aspectRatio,
        },
        messages: [{ role: "user", content: cleanPrompt }],
      }),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `OpenRouter image generation failed (HTTP ${res.status}).`);
    }

    const message = data?.choices?.[0]?.message;
    const imageUrl: string | undefined =
      message?.images?.[0]?.image_url?.url ||
      message?.images?.[0]?.url ||
      (Array.isArray(message?.content)
        ? message.content.find((c: any) => c?.type === "image_url")?.image_url?.url
        : undefined);

    if (!imageUrl) {
      throw new Error("OpenRouter model did not return an image. Check that the selected model supports image output.");
    }

    if (imageUrl.startsWith("data:image/")) {
      const mimeMatch = imageUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
      return {
        imageDataUrl: imageUrl,
        mimeType: mimeMatch?.[1] || "image/png",
        providerUsed: "openrouter",
        modelUsed: model,
      };
    }

    const safeUrl = await assertSafeExternalUrl(imageUrl);
    const imgRes = await fetch(safeUrl.toString());
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const mime = imgRes.headers.get("content-type") || "image/png";
    return {
      imageDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
      mimeType: mime,
      providerUsed: "openrouter",
      modelUsed: model,
    };
  }

  // Custom OpenAI-Compatible Image Endpoint
  const baseUrl = (process.env.CUSTOM_IMAGE_BASE_URL || "").trim();
  const apiKey = (process.env.CUSTOM_IMAGE_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new Error(
      "Custom image endpoint is not configured yet. Add CUSTOM_IMAGE_BASE_URL and CUSTOM_IMAGE_API_KEY in Settings > Secrets."
    );
  }

  const safeBase = await assertSafeExternalUrl(baseUrl);
  const endpoint = `${safeBase.toString().replace(/\/+$/, "")}/images/generations`;
  const model =
    (modelOverride || "").trim() ||
    (process.env.CUSTOM_IMAGE_MODEL || "").trim() ||
    "black-forest-labs/FLUX.1-schnell";

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      prompt: cleanPrompt,
      n: 1,
      response_format: "b64_json",
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Custom image generation failed (HTTP ${res.status}).`);
  }

  const b64 = data?.data?.[0]?.b64_json;
  const remoteUrl = data?.data?.[0]?.url;
  if (typeof b64 === "string" && b64.length > 0) {
    return {
      imageDataUrl: `data:image/png;base64,${b64}`,
      mimeType: "image/png",
      providerUsed: "custom_openai",
      modelUsed: model,
    };
  }
  if (typeof remoteUrl === "string" && remoteUrl.startsWith("http")) {
    const safeImgUrl = await assertSafeExternalUrl(remoteUrl);
    const imgRes = await fetch(safeImgUrl.toString());
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const mime = imgRes.headers.get("content-type") || "image/png";
    return {
      imageDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
      mimeType: mime,
      providerUsed: "custom_openai",
      modelUsed: model,
    };
  }

  throw new Error("Custom image endpoint returned no image payload.");
}

export async function planCarouselDeckServer(params: {
  title: string;
  source: string;
  url?: string;
  summary?: string;
  draftContent?: string;
  mode?: "news" | "concept";
  level?: string;
  episodeLabel?: string;
  slideCount?: number;
  settings?: UserSettings;
}): Promise<CarouselDeckPlan> {
  const {
    title,
    source,
    url,
    summary,
    draftContent,
    mode = "concept",
    level,
    episodeLabel,
    slideCount,
    settings,
  } = params;
  const targetSlides = Math.max(5, Math.min(15, Number(slideCount) || (mode === "concept" ? 10 : 7)));
  const voiceRegister = settings?.brandVoice?.voiceRegister || "plain_global";
  const registerRule = VOICE_REGISTER_INSTRUCTIONS[voiceRegister];
  const persona = settings?.brandVoice?.persona || "Ganesh | AI Builder — pragmatic full-stack developer and AI engineer";

  const isConcept = mode === "concept";

  // Build dynamic slide role sequence (exact 7-slide Clean Tech Blueprint when news + 7 slides)
  const buildDynamicSlideOutline = (count: number): { slideNumber: number; role: CarouselSlide["role"]; kicker: string; guide: string }[] => {
    if (!isConcept && count === 7) {
      return [
        {
          slideNumber: 1,
          role: "cover",
          kicker: "CLEAN TECH BLUEPRINT",
          guide: `Slide 1 (Cover, <= 30 words): Bold title (<= 10 words) + crisp 1-sentence subtitle + statValue="Ganesh | AI Builder" + statLabel="7-Slide Tech Blueprint".`,
        },
        {
          slideNumber: 2,
          role: "bottleneck",
          kicker: "01 · THE PROBLEM",
          guide: "Slide 2 (The Problem, <= 30 words): Why legacy methods or standard architectures fail (latency, memory bottleneck, cost). Use punchy scannable bullets.",
        },
        {
          slideNumber: 3,
          role: "mechanism",
          kicker: "02 · THE MECHANISM",
          guide: "Slide 3 (The Mechanism, <= 30 words): Core technical innovation (e.g., MLA, asynchronous TMA, quantization). MUST include diagramNodes (3-4 short step labels).",
        },
        {
          slideNumber: 4,
          role: "benchmarks",
          kicker: "03 · BENCHMARK MATRIX",
          guide: "Slide 4 (Benchmark Matrix, <= 30 words): Key verified metrics comparison (Before vs After, FP16 vs FP8, or Dense vs MoE). Include statValue and statLabel.",
        },
        {
          slideNumber: 5,
          role: "tradeoffs",
          kicker: "04 · PRODUCTION TRADE-OFFS",
          guide: "Slide 5 (Production Trade-Offs, <= 30 words): Real-world constraints (precision degradation, hardware compatibility, setup hurdles). Populate leftColumnTitle/leftColumnItems and rightColumnTitle/rightColumnItems.",
        },
        {
          slideNumber: 6,
          role: "checklist",
          kicker: "05 · ACTION CHECKLIST",
          guide: "Slide 6 (Action Checklist, <= 30 words): Exactly 3 bulleted implementation rules for engineering teams in bullets[].",
        },
        {
          slideNumber: 7,
          role: "cta",
          kicker: "BLUEPRINT SUMMARY",
          guide: `Slide 7 (Outro / Save CTA): Set headline="Save this blueprint for your next architectural review." and body="Follow for real-world AI deployment notes." and bullets=[].`,
        },
      ];
    }

    const middlePool: { role: CarouselSlide["role"]; kickerSuffix: string; guide: string }[] = [
      {
        role: "bottleneck",
        kickerSuffix: "THE INTUITION & PROBLEM",
        guide: "Plain-English mental model or real-world analogy explaining why this concept exists and why naive approaches fail. Include a 1-line calloutNote.",
      },
      {
        role: "mechanism",
        kickerSuffix: "CORE ARCHITECTURE FLOW",
        guide: "Step-by-step system flow. MUST include diagramNodes: an array of 3 or 4 short step labels (2-4 words each) for our animated flowchart renderer.",
      },
      {
        role: "mechanism",
        kickerSuffix: "UNDER THE HOOD MECHANICS",
        guide: "Deeper technical look at the internal state, math intuition, or data transformation. Include diagramNodes (3-4 steps) or concrete bullets.",
      },
      {
        role: "benchmarks",
        kickerSuffix: "WORKED EXAMPLE WITH NUMBERS",
        guide: "Walk through a concrete example with real numbers, dimensions, latency, or token math. Include statValue and statLabel.",
      },
      {
        role: "checklist",
        kickerSuffix: "IMPLEMENTATION PATTERN",
        guide: "How engineers wire this up in code or architecture (key components, parameters, and configuration rules). Include calloutNote.",
      },
      {
        role: "tradeoffs",
        kickerSuffix: "ENGINEERING TRADE-OFFS",
        guide: "Two-column comparison: leftColumnTitle ('Where It Shines') + 3 leftColumnItems vs rightColumnTitle ('Where It Breaks') + 3 rightColumnItems.",
      },
      {
        role: "benchmarks",
        kickerSuffix: "SCALING & COST DYNAMICS",
        guide: "How memory, latency, throughput, or accuracy behaves as scale increases. Include statValue and statLabel.",
      },
      {
        role: "checklist",
        kickerSuffix: "PRODUCTION BEST PRACTICES",
        guide: "How top AI teams run this reliably in production (monitoring, caching, evaluation, guardrails). Include calloutNote.",
      },
      {
        role: "impact",
        kickerSuffix: "COMMON PITFALLS TO AVOID",
        guide: "What trips up 90% of builders and how to avoid those mistakes in real deployments. Include calloutNote.",
      },
      {
        role: "checklist",
        kickerSuffix: "DECISION MATRIX",
        guide: "When to choose this approach vs simpler alternatives based on team stage, data volume, and latency budget.",
      },
      {
        role: "impact",
        kickerSuffix: "ADVANCED OPTIMIZATIONS",
        guide: "High-leverage optimizations (quantization, batching, hybrid routing, or eval loops) that unlock 2x-5x better performance.",
      },
      {
        role: "checklist",
        kickerSuffix: "QUICK-START CHECKLIST",
        guide: "3-4 actionable steps a builder can run today to test and validate this concept in their own stack.",
      },
      {
        role: "impact",
        kickerSuffix: "KEY MENTAL MODELS",
        guide: "High-signal rules of thumb that senior AI engineers keep in mind when designing with this concept.",
      },
    ];

    const neededMiddle = Math.max(3, count - 2);
    // Pick evenly/priority from middlePool ensuring mechanism (with diagramNodes) and tradeoffs are always included
    const priorityIndices = [0, 1, 3, 5, 7, 8, 2, 4, 6, 9, 10, 11, 12];
    const chosenIndices = priorityIndices.slice(0, neededMiddle).sort((a, b) => a - b);

    const outline: { slideNumber: number; role: CarouselSlide["role"]; kicker: string; guide: string }[] = [
      {
        slideNumber: 1,
        role: "cover",
        kicker: (episodeLabel || "AI CONCEPT DEEP DIVE").toUpperCase(),
        guide: `Cover slide: bold concept title (<= 10 words), crisp 1-sentence promise of what the reader will master, statValue="${level || "AI Deep Dive"}", statLabel="Visual Breakdown · ${count} Slides".`,
      },
    ];

    chosenIndices.forEach((poolIdx, idx) => {
      const item = middlePool[poolIdx] || middlePool[idx % middlePool.length];
      const stepNum = String(idx + 1).padStart(2, "0");
      outline.push({
        slideNumber: idx + 2,
        role: item.role,
        kicker: `${stepNum} · ${item.kickerSuffix}`,
        guide: item.guide,
      });
    });

    outline.push({
      slideNumber: count,
      role: "cta",
      kicker: "CHEAT-SHEET SUMMARY",
      guide: "Final summary slide: 1-sentence core mental model to remember forever, plus an invitation to bookmark this guide and follow the twice-weekly AI concept series.",
    });

    return outline;
  };

  const dynamicOutline = buildDynamicSlideOutline(targetSlides);
  const outlineInstructions = dynamicOutline
    .map(
      (s) =>
        `  - Slide ${s.slideNumber} (role="${s.role}", kicker="${s.kicker}"): ${s.guide}`
    )
    .join("\n");

  const prompt = isConcept
    ? `You are a senior AI educator and LinkedIn technical carousel designer.
Create a bookmark-worthy **${targetSlides}-slide AI Concept Deep-Dive Carousel** teaching the concept below clearly from foundational intuition to production reality.

CONCEPT BRIEF:
- Topic: ${title}
- Series Tag: ${episodeLabel || "TWICE-WEEKLY AI DEEP DIVE"}
- Learning Stage: ${level || "Foundations to Production"}
- Target Slide Count: EXACTLY ${targetSlides} slides (numbered 1 to ${targetSlides})
- Teaching Focus: ${summary || "Teach the core intuition, architecture pipeline, concrete example, trade-offs, and production best practices."}
- Extra Notes: ${draftContent || "N/A"}

VOICE & TEACHING RULES:
- Persona: ${persona}
- ${registerRule}
- Write like a generous senior engineer teaching a sharp colleague—zero textbook fluff, crystal-clear mental models, concrete numbers/examples, scannable short phrases (<= 35 words per slide).
- ZERO bare URLs in companionCaption. Include at most 3 hashtags at the bottom of companionCaption.
- On architecture/mechanism slides, include "diagramNodes": an array of 3 or 4 short step labels (2-4 words each) representing the visual pipeline so our canvas draws an animated flowchart!
- Include "calloutNote" (a crisp 1-sentence mental model or engineering rule of thumb, <= 16 words) on key teaching slides.
- For any slide with role="tradeoffs", populate leftColumnTitle, leftColumnItems (3 items), rightColumnTitle, rightColumnItems (3 items).

SLIDE-BY-SLIDE STRUCTURE (Generate ALL ${targetSlides} slides in the "slides" array):
${outlineInstructions}

Return STRICT JSON matching this exact schema:
{
  "documentTitle": "Clean LinkedIn PDF document title (<= 70 chars)",
  "companionCaption": "Short engaging LinkedIn caption (<= 440 chars, opening hook <= 200 chars, <= 3 hashtags at bottom, invites readers to bookmark & follow the twice-weekly AI deep-dive series)",
  "firstComment": "Helpful first comment summarizing the 1-line mental model and asking which AI concept to cover next",
  "sourceCitation": "${episodeLabel || source || "AI Concept Deep Dive"}",
  "slides": [
    {
      "slideNumber": 1,
      "role": "cover",
      "kicker": "SERIES KICKER",
      "headline": "Slide headline (<= 10 words)",
      "body": "Supporting explanation (<= 26 words)",
      "bullets": ["Optional bullet 1", "Optional bullet 2"],
      "statValue": "Optional standout figure or stage tag",
      "statLabel": "Optional label",
      "diagramNodes": ["Optional Step 1", "Optional Step 2", "Optional Step 3", "Optional Step 4"],
      "calloutNote": "Optional 1-line mental model rule of thumb",
      "leftColumnTitle": "Only for tradeoffs role",
      "leftColumnItems": ["Advantage 1", "Advantage 2", "Advantage 3"],
      "rightColumnTitle": "Only for tradeoffs role",
      "rightColumnItems": ["Constraint 1", "Constraint 2", "Constraint 3"]
    }
  ]
}`
    : `You are a senior LinkedIn editorial designer and technical strategist.
Transform the verified context below into a crisp, high-dwell-time **${targetSlides}-slide LinkedIn PDF Document Carousel**.

${LINKEDIN_CAROUSEL_BLUEPRINT_PROMPT}

VOICE & REGISTER RULES:
- Persona: ${persona}
- ${registerRule}
- Stay 100% faithful to verified facts in the context. Never invent fake benchmark numbers.
- ZERO bare URLs in companionCaption. Put the source URL ONLY in firstComment.
- On architecture/mechanism slides, include "diagramNodes": an array of 3-4 short step labels (2-4 words each) showing the system pipeline.

STORY CONTEXT:
- Title: ${title}
- Source: ${source}
- URL: ${url || "N/A"}
- Target Slide Count: EXACTLY ${targetSlides} slides
- Executive Summary: ${summary || "N/A"}
- Existing Draft Copy: ${draftContent || "N/A"}

SLIDE-BY-SLIDE STRUCTURE (Generate ALL ${targetSlides} slides in the "slides" array):
${outlineInstructions}

Return STRICT JSON with keys: "documentTitle", "companionCaption", "firstComment", "sourceCitation", and "slides" (array of ${targetSlides} slide objects).`;

  const raw = await generateStructuredJson(prompt, settings);
  const slidesRaw: any[] = Array.isArray(raw?.slides) ? raw.slides : [];

  const slides: CarouselSlide[] = dynamicOutline.map((slot, idx) => {
    const s = slidesRaw[idx] || {};
    const validRoles: CarouselSlide["role"][] = [
      "cover",
      "bottleneck",
      "mechanism",
      "benchmarks",
      "tradeoffs",
      "checklist",
      "impact",
      "cta",
    ];
    const resolvedRole: CarouselSlide["role"] = validRoles.includes(s.role) ? s.role : slot.role;
    return {
      slideNumber: idx + 1,
      role: resolvedRole,
      kicker: String(s.kicker || slot.kicker || `0${idx + 1}`).slice(0, 60),
      headline: String(s.headline || title).slice(0, 120),
      body: String(s.body || "").slice(0, 280),
      bullets: Array.isArray(s.bullets)
        ? s.bullets.map((b: unknown) => String(b)).filter(Boolean).slice(0, 4)
        : [],
      statValue: s.statValue ? String(s.statValue).slice(0, 40) : undefined,
      statLabel: s.statLabel ? String(s.statLabel).slice(0, 70) : undefined,
      diagramNodes: Array.isArray(s.diagramNodes)
        ? s.diagramNodes.map((n: unknown) => String(n).trim()).filter(Boolean).slice(0, 4)
        : undefined,
      calloutNote: s.calloutNote ? String(s.calloutNote).slice(0, 140) : undefined,
      leftColumnTitle: s.leftColumnTitle ? String(s.leftColumnTitle).slice(0, 40) : undefined,
      leftColumnItems: Array.isArray(s.leftColumnItems)
        ? s.leftColumnItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 4)
        : undefined,
      rightColumnTitle: s.rightColumnTitle ? String(s.rightColumnTitle).slice(0, 40) : undefined,
      rightColumnItems: Array.isArray(s.rightColumnItems)
        ? s.rightColumnItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 4)
        : undefined,
    };
  });

  const cleanFirstComment =
    typeof raw?.firstComment === "string" && raw.firstComment.trim()
      ? raw.firstComment.trim()
      : url
        ? `Primary source (${source}): ${url}`
        : `Source: ${source}`;

  return {
    documentTitle: String(raw?.documentTitle || title).slice(0, 80),
    companionCaption: String(raw?.companionCaption || draftContent || title)
      .replace(/https?:\/\/\S+/gi, "")
      .trim()
      .slice(0, 600),
    firstComment: cleanFirstComment,
    sourceCitation: String(raw?.sourceCitation || source).slice(0, 60),
    slides,
  };
}

export async function planVisualCardServer(params: {
  title: string;
  source: string;
  summary?: string;
  draftContent?: string;
  layout: EditorialCardLayout;
  settings?: UserSettings;
}): Promise<EditorialCardSpec> {
  const { title, source, summary, draftContent, layout, settings } = params;
  const voiceRegister = settings?.brandVoice?.voiceRegister || "plain_global";

  const prompt = `Extract ultra-crisp, high-contrast editorial graphic card copy from this verified tech/AI story.
Layout mode: "${layout}" (one of: benchmark | tradeoff | takeaway | digest).
Voice register: ${VOICE_REGISTER_INSTRUCTIONS[voiceRegister]}
Rules:
- Stay 100% truthful to the verified facts below; never invent fake metrics.
- Keep every line scannable on mobile screens (short punchy phrases, zero fluff, zero URLs).

STORY:
Title: ${title}
Source: ${source}
Summary: ${summary || "N/A"}
Draft Post: ${draftContent || "N/A"}

Return STRICT JSON:
{
  "layout": "${layout}",
  "kicker": "2-4 word editorial category label (e.g. AI INFRASTRUCTURE)",
  "headline": "Sharp 6-12 word headline",
  "subheadline": "Concise 1-sentence supporting context (<= 18 words)",
  "metrics": [
    { "label": "Short metric label", "value": "Short concrete value or key spec" },
    { "label": "Short metric label", "value": "Short concrete value or key spec" },
    { "label": "Short metric label", "value": "Short concrete value or key spec" }
  ],
  "leftTitle": "What Improves / Before / Pros",
  "leftItems": ["Short bullet 1", "Short bullet 2", "Short bullet 3"],
  "rightTitle": "Trade-off / After / Watch-outs",
  "rightItems": ["Short bullet 1", "Short bullet 2", "Short bullet 3"],
  "bullets": ["Key takeaway 1 (<= 14 words)", "Key takeaway 2 (<= 14 words)", "Key takeaway 3 (<= 14 words)"],
  "sourceCitation": "Source: ${source}"
}`;

  const raw = await generateStructuredJson(prompt, settings);
  return {
    layout,
    kicker: String(raw?.kicker || source).slice(0, 48),
    headline: String(raw?.headline || title).slice(0, 120),
    subheadline: String(raw?.subheadline || "").slice(0, 180),
    metrics: Array.isArray(raw?.metrics)
      ? raw.metrics
          .slice(0, 3)
          .map((m: any) => ({
            label: String(m?.label || "Key Signal").slice(0, 40),
            value: String(m?.value || "—").slice(0, 36),
          }))
      : [],
    leftTitle: String(raw?.leftTitle || "Strengths").slice(0, 36),
    leftItems: Array.isArray(raw?.leftItems)
      ? raw.leftItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 3)
      : [],
    rightTitle: String(raw?.rightTitle || "Constraints").slice(0, 36),
    rightItems: Array.isArray(raw?.rightItems)
      ? raw.rightItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 3)
      : [],
    bullets: Array.isArray(raw?.bullets)
      ? raw.bullets.map((x: unknown) => String(x)).filter(Boolean).slice(0, 4)
      : [],
    sourceCitation: String(raw?.sourceCitation || `Source: ${source}`).slice(0, 64),
  };
}

export async function researchConceptDocumentServer(params: {
  title: string;
  level?: string;
  episodeLabel?: string;
  focusPrompt?: string;
  slideCount?: number;
  referenceUrls?: string[];
  sourceDocumentText?: string;
  settings?: UserSettings;
}): Promise<ConceptResearchDossier> {
  const {
    title,
    level,
    episodeLabel,
    focusPrompt,
    slideCount = 10,
    referenceUrls = [],
    sourceDocumentText = "",
    settings,
  } = params;

  const targetSlides = Math.max(5, Math.min(15, Number(slideCount) || 10));
  const cleanUrls = referenceUrls
    .map((u) => String(u || "").trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 3);

  const groundedSources: ConceptResearchDossier["groundedSources"] = [];
  const extractedDocs: string[] = [];

  if (sourceDocumentText.trim()) {
    const clipped = sourceDocumentText.trim().slice(0, 14000);
    groundedSources.push({
      label: "Uploaded / Pasted Document",
      charsExtracted: clipped.length,
    });
    extractedDocs.push(`=== USER SOURCE DOCUMENT ===\n${clipped}`);
  }

  if (cleanUrls.length > 0) {
    const urlTexts = await Promise.all(
      cleanUrls.map(async (u) => {
        try {
          const text = await fetchArticleContent(u);
          return { url: u, text };
        } catch {
          return { url: u, text: null };
        }
      })
    );
    for (const item of urlTexts) {
      if (item.text && item.text.trim()) {
        const clipped = item.text.trim().slice(0, 8000);
        let host = item.url;
        try {
          host = new URL(item.url).hostname.replace(/^www\./, "");
        } catch {
          // keep raw
        }
        groundedSources.push({
          label: host,
          url: item.url,
          charsExtracted: clipped.length,
        });
        extractedDocs.push(`=== REFERENCE URL (${item.url}) ===\n${clipped}`);
      } else {
        groundedSources.push({
          label: item.url,
          url: item.url,
          charsExtracted: 0,
        });
      }
    }
  }

  const groundedBlock =
    extractedDocs.length > 0
      ? `\nGROUNDED SOURCE DOCUMENTS & REFERENCE EXTRACTS (Prioritize exact facts, architecture details, numbers, and caveats from these documents):\n${extractedDocs.join("\n\n").slice(0, 22000)}\n`
      : `\nNo external document attached—conduct rigorous first-principles technical research from established AI engineering knowledge without fabricating fake benchmarks.\n`;

  const voiceRegister = settings?.brandVoice?.voiceRegister || "plain_global";
  const registerRule = VOICE_REGISTER_INSTRUCTIONS[voiceRegister];

  const prompt = `You are a principal AI systems researcher and technical educator preparing a deep, authoritative **Research Dossier** BEFORE writing a ${targetSlides}-slide educational carousel.

CONCEPT TO RESEARCH:
- Concept Topic: ${title}
- Series Tag: ${episodeLabel || "AI CONCEPT DEEP DIVE"}
- Target Audience Level: ${level || "Foundations to Production"}
- Specific Focus / Angle: ${focusPrompt || "Explain intuition first, then system mechanics, concrete math/example, trade-offs, and production lessons."}
- Target Slide Count: ${targetSlides} slides
- Writing Register: ${registerRule}
${groundedBlock}

YOUR TASK:
1. Extract and synthesize deep technical understanding into a structured Research Dossier. Be concrete, accurate, and insightful—avoid vague buzzwords.
2. Design a **non-overlapping ${targetSlides}-slide progressive teaching outline** ("proposedOutline") where Slide 1 is role "cover", Slide ${targetSlides} is role "cta", and middle slides cover Intuition, Core Architecture Pipeline (with flow diagram), Worked Numerical Example, Trade-offs, Production Patterns, and Common Pitfalls cleanly in logical teaching order.

Valid roles for each outline slide: "cover" | "bottleneck" | "mechanism" | "benchmarks" | "tradeoffs" | "checklist" | "impact" | "cta".

Return STRICT JSON matching this exact schema:
{
  "conceptTitle": "Clear refined title for this deep dive",
  "executiveThesis": "2-sentence core thesis summarizing why this concept matters in modern AI engineering",
  "intuitionAnalogy": "Crystal-clear mental model or everyday analogy that makes the concept click immediately",
  "mechanismPipeline": ["Stage 1 (3-5 words)", "Stage 2 (3-5 words)", "Stage 3 (3-5 words)", "Stage 4 (3-5 words)"],
  "keyFactsAndNumbers": [
    "Concrete verified fact, formula, dimension, or benchmark 1",
    "Concrete verified fact, latency/memory rule, or number 2",
    "Concrete verified fact or architectural specification 3",
    "Concrete verified fact 4"
  ],
  "tradeoffs": {
    "pros": ["Clear engineering strength 1", "Clear engineering strength 2", "Clear engineering strength 3"],
    "cons": ["Real constraint or failure mode 1", "Real constraint or failure mode 2", "Real constraint or failure mode 3"]
  },
  "productionPatterns": [
    "How top AI teams actually configure or deploy this in production 1",
    "Production monitoring, caching, or eval rule 2",
    "Cost/latency optimization rule 3"
  ],
  "commonMisconceptions": [
    "Common myth or mistake builders make 1",
    "Common pitfall 2",
    "Subtle edge case 3"
  ],
  "proposedOutline": [
    {
      "slideNumber": 1,
      "role": "cover",
      "kicker": "${(episodeLabel || "AI DEEP DIVE").toUpperCase()}",
      "workingTitle": "Punchy concept title for cover",
      "teachingGoal": "Hook the reader and promise what they will master"
    }
  ]
}`;

  const raw = await generateStructuredJson(prompt, settings);
  const validRoles: CarouselSlide["role"][] = [
    "cover",
    "bottleneck",
    "mechanism",
    "benchmarks",
    "tradeoffs",
    "checklist",
    "impact",
    "cta",
  ];

  const rawOutline: any[] = Array.isArray(raw?.proposedOutline) ? raw.proposedOutline : [];
  const proposedOutline: ConceptOutlineItem[] = [];

  for (let i = 0; i < targetSlides; i++) {
    const item = rawOutline[i] || {};
    const fallbackRole: CarouselSlide["role"] =
      i === 0
        ? "cover"
        : i === targetSlides - 1
          ? "cta"
          : i === 1
            ? "bottleneck"
            : i === 2
              ? "mechanism"
              : i === Math.floor(targetSlides / 2)
                ? "tradeoffs"
                : i % 2 === 1
                  ? "benchmarks"
                  : "checklist";
    const role: CarouselSlide["role"] = validRoles.includes(item.role) ? item.role : fallbackRole;
    proposedOutline.push({
      slideNumber: i + 1,
      role,
      kicker: String(
        item.kicker ||
          (i === 0
            ? (episodeLabel || "AI DEEP DIVE").toUpperCase()
            : i === targetSlides - 1
              ? "CHEAT-SHEET SUMMARY"
              : `${String(i).padStart(2, "0")} · KEY CONCEPT`)
      ).slice(0, 60),
      workingTitle: String(item.workingTitle || `${title} — Part ${i + 1}`).slice(0, 110),
      teachingGoal: String(
        item.teachingGoal || "Teach this stage clearly with concrete engineering intuition and zero fluff."
      ).slice(0, 220),
    });
  }

  return {
    conceptTitle: String(raw?.conceptTitle || title).slice(0, 140),
    executiveThesis: String(raw?.executiveThesis || focusPrompt || title).slice(0, 500),
    intuitionAnalogy: String(raw?.intuitionAnalogy || "").slice(0, 500),
    mechanismPipeline: Array.isArray(raw?.mechanismPipeline)
      ? raw.mechanismPipeline.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 6)
      : ["Input", "Processing", "Verification", "Output"],
    keyFactsAndNumbers: Array.isArray(raw?.keyFactsAndNumbers)
      ? raw.keyFactsAndNumbers.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 8)
      : [],
    tradeoffs: {
      pros: Array.isArray(raw?.tradeoffs?.pros)
        ? raw.tradeoffs.pros.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 5)
        : [],
      cons: Array.isArray(raw?.tradeoffs?.cons)
        ? raw.tradeoffs.cons.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 5)
        : [],
    },
    productionPatterns: Array.isArray(raw?.productionPatterns)
      ? raw.productionPatterns.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 6)
      : [],
    commonMisconceptions: Array.isArray(raw?.commonMisconceptions)
      ? raw.commonMisconceptions.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 6)
      : [],
    groundedSources,
    proposedOutline,
  };
}

export async function draftSingleCarouselSlideServer(params: {
  title: string;
  level?: string;
  episodeLabel?: string;
  dossier: ConceptResearchDossier;
  outlineItem: ConceptOutlineItem;
  totalSlides: number;
  previousSlides?: { slideNumber: number; kicker: string; headline: string }[];
  feedbackInstruction?: string;
  settings?: UserSettings;
}): Promise<CarouselSlide> {
  const {
    title,
    level,
    episodeLabel,
    dossier,
    outlineItem,
    totalSlides,
    previousSlides = [],
    feedbackInstruction,
    settings,
  } = params;

  const voiceRegister = settings?.brandVoice?.voiceRegister || "plain_global";
  const registerRule = VOICE_REGISTER_INSTRUCTIONS[voiceRegister];
  const persona = settings?.brandVoice?.persona || "Pragmatic AI engineer & technical educator";

  const prevContext =
    previousSlides.length > 0
      ? previousSlides
          .map((p) => `- Slide ${p.slideNumber} [${p.kicker}]: "${p.headline}"`)
          .join("\n")
      : "None yet (starting the deck).";

  const roleSpecificRule =
    outlineItem.role === "cover"
      ? `This is Slide 1 (COVER). Make "headline" bold and memorable (<= 10 words), "body" a crisp 1-sentence hook of what the reader masters, "bullets": [], "statValue": "${level || "AI Deep Dive"}", "statLabel": "Visual Breakdown · ${totalSlides} Slides".`
      : outlineItem.role === "cta"
        ? `This is the final Slide ${outlineItem.slideNumber} (CHEAT-SHEET SUMMARY). Distill the single most valuable mental model into "headline" (<= 12 words), summarize why to save/apply it in "body", and leave "bullets": [].`
        : outlineItem.role === "tradeoffs"
          ? `This is a TWO-COLUMN TRADE-OFFS slide. Set "body": "", "bullets": [], and populate "leftColumnTitle" (e.g. "Where It Shines"), "leftColumnItems" (3 concrete bullets), "rightColumnTitle" (e.g. "Where It Breaks"), and "rightColumnItems" (3 concrete bullets) from the research dossier.`
          : outlineItem.role === "mechanism"
            ? `This is an ARCHITECTURE / MECHANISM slide. MUST include "diagramNodes": an array of 3 or 4 short step labels (2-4 words each) for our animated flowchart renderer, plus 2-3 crisp "bullets" and optionally a 1-line "calloutNote".`
            : `Keep copy ultra-scannable (<= 38 total words). Include "body" (<= 24 words), 2-3 crisp "bullets", optional "statValue" + "statLabel" if there is a concrete metric/figure, and optionally a 1-sentence "calloutNote" rule of thumb (<= 15 words).`;

  const prompt = `You are crafting **ONE single high-craft LinkedIn carousel slide** (Slide ${outlineItem.slideNumber} of ${totalSlides}) grounded strictly in the researched dossier below.

TOPIC & SERIES:
- Concept: ${dossier.conceptTitle || title}
- Series: ${episodeLabel || "AI Concept Deep Dive"}
- Level: ${level || "Foundations to Production"}
- Persona & Register: ${persona} · ${registerRule}

RESEARCH DOSSIER (Ground all facts, numbers, and examples here):
- Executive Thesis: ${dossier.executiveThesis}
- Intuition / Analogy: ${dossier.intuitionAnalogy}
- Mechanism Pipeline: ${dossier.mechanismPipeline.join(" -> ")}
- Key Verified Facts & Numbers:
${dossier.keyFactsAndNumbers.map((f) => `  • ${f}`).join("\n") || "  • Focus on clear architectural mechanics"}
- Trade-offs Pros: ${dossier.tradeoffs.pros.join(" | ") || "N/A"}
- Trade-offs Cons: ${dossier.tradeoffs.cons.join(" | ") || "N/A"}
- Production Patterns: ${dossier.productionPatterns.join(" | ") || "N/A"}
- Common Pitfalls: ${dossier.commonMisconceptions.join(" | ") || "N/A"}

PREVIOUSLY CREATED SLIDES (Do NOT repeat points already covered):
${prevContext}

TARGET SLIDE ASSIGNMENT (Create ONLY this slide):
- Slide Number: ${outlineItem.slideNumber} of ${totalSlides}
- Role: ${outlineItem.role}
- Kicker: ${outlineItem.kicker}
- Working Title: ${outlineItem.workingTitle}
- Specific Teaching Goal: ${outlineItem.teachingGoal}
${feedbackInstruction ? `\nCREATOR REFINEMENT INSTRUCTION FOR THIS SLIDE:\n"${feedbackInstruction}"\n` : ""}

LAYOUT & CRAFT RULES:
- ${roleSpecificRule}
- Write naturally—zero generic hype, zero URLs, maximum clarity.

Return STRICT JSON matching this single-slide object:
{
  "slideNumber": ${outlineItem.slideNumber},
  "role": "${outlineItem.role}",
  "kicker": "${outlineItem.kicker}",
  "headline": "Sharp slide headline (<= 10 words)",
  "body": "Focused explanation or empty string for tradeoffs",
  "bullets": ["Short bullet 1", "Short bullet 2"],
  "statValue": "Optional concise metric/tag",
  "statLabel": "Optional short caption for statValue",
  "diagramNodes": ["Optional Step 1", "Optional Step 2", "Optional Step 3"],
  "calloutNote": "Optional 1-line mental model rule of thumb",
  "leftColumnTitle": "Optional (for tradeoffs)",
  "leftColumnItems": ["Optional item 1", "Optional item 2", "Optional item 3"],
  "rightColumnTitle": "Optional (for tradeoffs)",
  "rightColumnItems": ["Optional item 1", "Optional item 2", "Optional item 3"]
}`;

  const s = await generateStructuredJson(prompt, settings);
  const validRoles: CarouselSlide["role"][] = [
    "cover",
    "bottleneck",
    "mechanism",
    "benchmarks",
    "tradeoffs",
    "checklist",
    "impact",
    "cta",
  ];
  const resolvedRole: CarouselSlide["role"] = validRoles.includes(s?.role) ? s.role : outlineItem.role;

  return {
    slideNumber: outlineItem.slideNumber,
    role: resolvedRole,
    kicker: String(s?.kicker || outlineItem.kicker).slice(0, 60),
    headline: String(s?.headline || outlineItem.workingTitle || title).slice(0, 120),
    body: String(s?.body || "").slice(0, 280),
    bullets: Array.isArray(s?.bullets)
      ? s.bullets.map((b: unknown) => String(b)).filter(Boolean).slice(0, 4)
      : [],
    statValue: s?.statValue ? String(s.statValue).slice(0, 40) : undefined,
    statLabel: s?.statLabel ? String(s.statLabel).slice(0, 70) : undefined,
    diagramNodes: Array.isArray(s?.diagramNodes)
      ? s.diagramNodes.map((n: unknown) => String(n).trim()).filter(Boolean).slice(0, 4)
      : undefined,
    calloutNote: s?.calloutNote ? String(s.calloutNote).slice(0, 140) : undefined,
    leftColumnTitle: s?.leftColumnTitle ? String(s.leftColumnTitle).slice(0, 40) : undefined,
    leftColumnItems: Array.isArray(s?.leftColumnItems)
      ? s.leftColumnItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 4)
      : undefined,
    rightColumnTitle: s?.rightColumnTitle ? String(s.rightColumnTitle).slice(0, 40) : undefined,
    rightColumnItems: Array.isArray(s?.rightColumnItems)
      ? s.rightColumnItems.map((x: unknown) => String(x)).filter(Boolean).slice(0, 4)
      : undefined,
    status: "drafted",
  };
}

export async function draftCarouselCompanionServer(params: {
  title: string;
  episodeLabel?: string;
  dossier: ConceptResearchDossier;
  slides: CarouselSlide[];
  settings?: UserSettings;
}): Promise<{
  documentTitle: string;
  companionCaption: string;
  firstComment: string;
  sourceCitation: string;
}> {
  const { title, episodeLabel, dossier, slides, settings } = params;
  const voiceRegister = settings?.brandVoice?.voiceRegister || "plain_global";
  const registerRule = VOICE_REGISTER_INSTRUCTIONS[voiceRegister];
  const persona = settings?.brandVoice?.persona || "Pragmatic AI engineer";

  const slideDigest = slides
    .map((s) => `Slide ${s.slideNumber} (${s.kicker}): ${s.headline}`)
    .join("\n");

  const sourceUrls = dossier.groundedSources
    .map((g) => g.url)
    .filter((u): u is string => Boolean(u));

  const prompt = `Write the LinkedIn PDF Document Title, Link-Free Companion Post Caption, and First Comment for this finished ${slides.length}-slide carousel.

CONCEPT: ${dossier.conceptTitle || title}
THESIS: ${dossier.executiveThesis}
ANALOGY: ${dossier.intuitionAnalogy}
SERIES: ${episodeLabel || "AI Concept Deep Dive"}
PERSONA & REGISTER: ${persona} · ${registerRule}
REFERENCE SOURCES: ${sourceUrls.join(", ") || "First-principles research"}

FINISHED SLIDES:
${slideDigest}

RULES:
- "documentTitle": Crisp SEO-friendly LinkedIn PDF title (<= 70 chars).
- "companionCaption": <= 440 chars, opening hook <= 200 chars that makes engineers swipe, ZERO bare URLs, max 3 hashtags at the bottom.
- "firstComment": Ready-to-paste first comment summarizing the 1-sentence mental model + reference links (${sourceUrls.join(" | ") || "none"}) + asking readers what concept to break down next.
- "sourceCitation": "${episodeLabel || "AI Concept Deep Dive"}".

Return STRICT JSON:
{
  "documentTitle": "string",
  "companionCaption": "string",
  "firstComment": "string",
  "sourceCitation": "string"
}`;

  const raw = await generateStructuredJson(prompt, settings);
  return {
    documentTitle: String(raw?.documentTitle || dossier.conceptTitle || title).slice(0, 80),
    companionCaption: String(raw?.companionCaption || dossier.executiveThesis)
      .replace(/https?:\/\/\S+/gi, "")
      .trim()
      .slice(0, 600),
    firstComment: String(
      raw?.firstComment ||
        (sourceUrls.length > 0
          ? `Key mental model: ${dossier.intuitionAnalogy || dossier.executiveThesis}\n\nReferences: ${sourceUrls.join(" · ")}`
          : `Key mental model: ${dossier.intuitionAnalogy || dossier.executiveThesis}`)
    ).trim(),
    sourceCitation: String(raw?.sourceCitation || episodeLabel || "AI Concept Deep Dive").slice(0, 60),
  };
}
