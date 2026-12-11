import dotenv from "dotenv";
dotenv.config();

import express from "express";
import fs from "node:fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import { 
  analyzeAndRankAINewsServer, 
  generateArticleDetailServer, 
  regeneratePostVersionServer,
  refinePostServer,
  generateDetailedSummaryOnlyServer,
  generateSocialPostsOnlyServer,
  getFallbackThemeImage,
  validateCustomRssFeedServer,
  ingestExternalUrlServer,
  synthesizeSelectedStoriesServer,
  generateGhostwriterBundleServer,
  generateDailyGhostwriteServer,
  generateDailyXServer,
  generateDailyThreadsServer,
  generateDailyLinkedInServer,
  fetchArticleContent,
  evaluateHarnessDraftServer,
} from "./server/geminiService";
import { runContentAgentStream } from "./server/contentAgent";
import {
  fetchBufferChannels,
  findMatchingBufferChannel,
  publishToBuffer,
  fetchBufferPostMetrics,
  fetchAggregatedBufferMetrics,
} from "./server/bufferService";
import { assertSafeExternalUrl } from "./server/urlGuard";
import {
  getImageProvidersStatus,
  generateExternalImageServer,
  planCarouselDeckServer,
  planVisualCardServer,
  researchConceptDocumentServer,
  draftSingleCarouselSlideServer,
  draftCarouselCompanionServer,
} from "./server/mediaService";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware to parse JSON
  app.use(express.json({ limit: "2mb" }));

  // Avoid noisy /favicon.ico 404 in browser consoles
  app.get("/favicon.ico", (_req, res) => {
    res.status(204).end();
  });

  // Safe image proxy for publisher hero images & CORS-free image downloads
  app.get("/api/image-proxy", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).end();
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    let passedSafetyCheck = false;

    try {
      let currentUrl = await assertSafeExternalUrl(rawUrl);
      passedSafetyCheck = true;
      let upstream: Response | null = null;

      for (let hop = 0; hop < 4; hop++) {
        const resp = await fetch(currentUrl.toString(), {
          signal: controller.signal,
          redirect: "manual",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Referer": `${currentUrl.origin}/`,
          },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get("location");
          if (!location) break;
          currentUrl = await assertSafeExternalUrl(new URL(location, currentUrl).toString());
          continue;
        }
        upstream = resp;
        break;
      }

      if (!upstream || !upstream.ok) {
        return res.redirect(302, getFallbackThemeImage(rawUrl));
      }

      const contentType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!contentType.startsWith("image/") || contentType === "image/svg+xml") {
        return res.redirect(302, getFallbackThemeImage(rawUrl));
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 5 * 1024 * 1024) {
        return res.redirect(302, getFallbackThemeImage(rawUrl));
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(Buffer.from(arrayBuf));
    } catch {
      if (!passedSafetyCheck) {
        return res.status(404).end();
      }
      return res.redirect(302, getFallbackThemeImage(rawUrl));
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // API Route for news analysis (supports any curated/custom topic beat + custom RSS feeds)
  app.post("/api/analyze", async (req, res) => {
    try {
      const { settings, forceRefresh, topic, customFeeds } = req.body || {};
      const cleanTopic = typeof topic === "string" ? topic.slice(0, 80).trim() : undefined;
      const safeFeeds = Array.isArray(customFeeds)
        ? customFeeds
            .filter((f: any) => f && typeof f.url === "string" && f.url.trim().startsWith("http"))
            .slice(0, 10)
            .map((f: any) => ({
              name: typeof f.name === "string" ? f.name.slice(0, 60).trim() : "",
              url: f.url.trim(),
            }))
        : undefined;
      const results = await analyzeAndRankAINewsServer(settings, Boolean(forceRefresh), cleanTopic, safeFeeds);
      res.json(results);
    } catch (error) {
      console.error("API error during analysis:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "An unexpected error occurred during analysis."
      });
    }
  });

  // Direct URL or YouTube Link Ingestion
  app.post("/api/ingest-url", async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
      if (!rawUrl) {
        return res.status(400).json({ error: "Please enter a valid http:// or https:// article or YouTube URL." });
      }
      const data = await ingestExternalUrlServer(rawUrl);
      res.json(data);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "Unable to read that URL.",
      });
    }
  });

  // Unified URL Content Extractor (returns { content, title, source, article })
  app.post("/api/extract", async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json({ error: "Please enter a valid http:// or https:// URL." });
      }
      const data = await ingestExternalUrlServer(rawUrl);
      const cachedOrFetched = await fetchArticleContent(data.article.url);
      const content = (cachedOrFetched || data.article.analysis?.summary || data.article.title || "").trim();
      res.json({
        content,
        title: data.article.title,
        source: data.article.source,
        article: data.article,
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "Unable to extract content from that URL.",
      });
    }
  });

  // Validate Custom RSS / Atom Feed URL
  app.post("/api/validate-rss", async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
      if (!rawUrl) {
        return res.status(400).json({ error: "Please enter an RSS or Atom feed URL." });
      }
      const data = await validateCustomRssFeedServer(rawUrl);
      res.json(data);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "Unable to validate RSS feed.",
      });
    }
  });

  // Multi-Select Story Synthesis (2-8 stories -> 1 cohesive social post)
  app.post("/api/synthesize-stories", async (req, res) => {
    try {
      const { stories, platform, topic, angleInstruction, settings } = req.body || {};
      if (!Array.isArray(stories) || stories.length < 2) {
        return res.status(400).json({ error: "Select at least 2 stories to synthesize." });
      }
      if (platform !== "x" && platform !== "threads" && platform !== "linkedin") {
        return res.status(400).json({ error: "Platform must be 'x', 'threads', or 'linkedin'." });
      }
      const data = await synthesizeSelectedStoriesServer({
        stories: stories.slice(0, 8),
        platform,
        topic: typeof topic === "string" ? topic.slice(0, 80).trim() : "News",
        angleInstruction: typeof angleInstruction === "string" ? angleInstruction.slice(0, 300).trim() : undefined,
        settings,
      });
      res.json(data);
    } catch (error) {
      console.error("API error during multi-story synthesis:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to synthesize selected stories.",
      });
    }
  });

  // API Route for detailed news analysis and social posts
  app.post("/api/analyze-detail", async (req, res) => {
    try {
      const { title, source, url, summary, settings } = req.body;
      if (!title) {
        return res.status(400).json({ error: "Missing required parameter 'title'." });
      }
      const details = await generateArticleDetailServer(title, source || "", url || "", summary || "", settings);
      res.json(details);
    } catch (error) {
      console.error("API error during detail generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "An unexpected error occurred during detail generation."
      });
    }
  });

  // API Route for detailed summary progressive generation
  app.post("/api/analyze-summary", async (req, res) => {
    try {
      const { title, source, url, summary, settings } = req.body;
      if (!title) {
        return res.status(400).json({ error: "Missing required parameter 'title'." });
      }
      const data = await generateDetailedSummaryOnlyServer(title, source || "", url || "", summary || "", settings);
      res.json(data);
    } catch (error) {
      console.error("API error during summary generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "An unexpected error occurred during summary generation."
      });
    }
  });

  // API Route for platform-specific social posts progressive generation
  app.post("/api/analyze-social", async (req, res) => {
    const { platform, title, source, url, summary, settings } = req.body;
    try {
      if (!platform || !title) {
        return res.status(400).json({ error: "Missing platform or title parameter." });
      }
      if (platform !== 'x' && platform !== 'threads' && platform !== 'linkedin') {
        return res.status(400).json({ error: "Platform must be 'x', 'threads', or 'linkedin'." });
      }
      const data = await generateSocialPostsOnlyServer(platform, title, source || "", url || "", summary || "", settings);
      res.json(data);
    } catch (error) {
      console.error(`API error during social generation for ${platform}:`, error);
      res.status(500).json({
        error: error instanceof Error ? error.message : `An unexpected error occurred during social generation for ${platform}.`
      });
    }
  });

  // Strict JSON Master Ghostwriter Bundle (Channels 1-5: X, Threads, LinkedIn, Image Prompt, 7-Slide Carousel)
  app.post("/api/ghostwrite-bundle", async (req, res) => {
    try {
      const { title, source, url, summary, settings } = req.body || {};
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Missing required parameter 'title'." });
      }
      const bundle = await generateGhostwriterBundleServer({
        title: title.slice(0, 300),
        source: typeof source === "string" ? source.slice(0, 120) : "Source",
        url: typeof url === "string" ? url.slice(0, 800) : "",
        summary: typeof summary === "string" ? summary.slice(0, 4000) : "",
        settings,
      });
      res.json(bundle);
    } catch (error) {
      console.error("API error during ghostwrite bundle generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate Ghostwriter JSON bundle.",
      });
    }
  });

  // Helper to resolve title/source/url/summary for both UI ({ title, source, url, summary }) and harness ({ content, url }) callers
  const resolveDailyGenerateInput = (body: any) => {
    const rawTitle = typeof body?.title === "string" ? body.title.trim() : "";
    const rawContent = typeof body?.content === "string" ? body.content.trim() : "";
    const rawSummary = typeof body?.summary === "string" ? body.summary.trim() : "";
    const rawUrl = typeof body?.url === "string" ? body.url.trim() : "";
    const rawSource = typeof body?.source === "string" ? body.source.trim() : "";

    let derivedTitle = rawTitle;
    if (!derivedTitle && rawContent) {
      const firstLine = rawContent
        .split(/\r?\n/)
        .map((line: string) => line.replace(/^#+\s*/, "").trim())
        .find((line: string) => line.length >= 4);
      derivedTitle = (firstLine || rawContent).slice(0, 140).trim();
    }
    if (!derivedTitle && rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        derivedTitle = `${parsed.hostname}${parsed.pathname}`.slice(0, 140);
      } catch {
        derivedTitle = rawUrl.slice(0, 140);
      }
    }

    let derivedSource = rawSource;
    if (!derivedSource && rawUrl) {
      try {
        derivedSource = new URL(rawUrl).hostname.replace(/^www\./, "");
      } catch {
        derivedSource = "Source";
      }
    }

    return {
      title: derivedTitle.slice(0, 300),
      source: (derivedSource || "Source").slice(0, 120),
      url: rawUrl.slice(0, 800),
      summary: (rawSummary || rawContent).slice(0, 4000),
      settings: body?.settings,
    };
  };

  // Parallel Daily Mode Endpoints: /api/generate/x, /api/generate/threads, /api/generate/linkedin
  app.post("/api/generate/x", async (req, res) => {
    try {
      const input = resolveDailyGenerateInput(req.body);
      if (!input.title) {
        return res.status(400).json({ error: "Missing required parameter 'title' or 'content'." });
      }
      const result = await generateDailyXServer(input);
      res.json(result);
    } catch (error) {
      console.error("API error during X generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate X draft.",
      });
    }
  });

  app.post("/api/generate/threads", async (req, res) => {
    try {
      const input = resolveDailyGenerateInput(req.body);
      if (!input.title) {
        return res.status(400).json({ error: "Missing required parameter 'title' or 'content'." });
      }
      const result = await generateDailyThreadsServer(input);
      res.json(result);
    } catch (error) {
      console.error("API error during Threads generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate Threads draft.",
      });
    }
  });

  app.post("/api/generate/linkedin", async (req, res) => {
    try {
      const input = resolveDailyGenerateInput(req.body);
      if (!input.title) {
        return res.status(400).json({ error: "Missing required parameter 'title' or 'content'." });
      }
      const result = await generateDailyLinkedInServer(input);
      res.json(result);
    } catch (error) {
      console.error("API error during LinkedIn generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate LinkedIn draft.",
      });
    }
  });

  // Part 4 LLM Judge Evaluator for Automated Test Harness qualitative voice audits
  app.post("/api/harness/judge", async (req, res) => {
    try {
      const { url, x, threads, linkedin } = req.body || {};
      if (!x || !threads || !linkedin) {
        return res.status(400).json({ error: "Missing x, threads, or linkedin candidate payloads." });
      }
      const verdict = await evaluateHarnessDraftServer({
        url: typeof url === "string" ? url : "",
        x,
        threads,
        linkedin,
      });
      res.json(verdict);
    } catch (error) {
      console.error("API error during harness judge evaluation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to evaluate candidate drafts.",
      });
    }
  });

  // Downloadable Automated Test Harness Results & Generated Posts (.md or .json)
  app.get("/api/harness/results/download", (req, res) => {
    try {
      const jsonPath = path.join(process.cwd(), "harness_results.json");
      if (!fs.existsSync(jsonPath)) {
        return res.status(404).json({ error: "No harness_results.json found yet. Run node run_harness.js first." });
      }

      const rawJson = fs.readFileSync(jsonPath, "utf-8");
      const format = req.query.format === "json" ? "json" : "md";

      if (format === "json") {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="harness_results.json"');
        return res.send(rawJson);
      }

      const results = JSON.parse(rawJson) as any[];
      const valid = results.filter((r) => r.status !== "SKIPPED");
      const passedCount = valid.filter((r) => r.passed).length;
      const lines: string[] = [
        "# AI Ghostwriter — Automated Test Harness Results & Generated Posts",
        "",
        `- **Final Score:** ${passedCount} / ${valid.length} valid tests passed (${results.length - valid.length} skipped)`,
        `- **Generated:** ${new Date().toISOString()}`,
        "",
        "## Summary Table",
        "",
        "| ID | Topic | Status | Extract | X | Threads | LinkedIn | Total | LLM Judge |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
      ];

      for (const r of results) {
        if (r.status === "SKIPPED") {
          lines.push(`| ${r.id} | ${r.note || "-"} | SKIPPED | - | - | - | - | - | - |`);
          continue;
        }
        const t = r.timings || {};
        const j = r.judge ? `${r.judge.total_score}/100 (${r.judge.verdict})` : "-";
        lines.push(
          `| ${r.id} | ${r.note || "-"} | ${r.status} | ${t.extTime || "-"}s | ${t.xTime || "-"}s | ${t.threadsTime || "-"}s | ${t.liTime || "-"}s | ${t.totalTime || "-"}s | ${j} |`
        );
      }

      lines.push("", "---", "");

      for (const r of results) {
        lines.push(`## [${r.id}] ${r.note || r.url}`);
        lines.push(`- **Source URL:** ${r.url}`);
        lines.push(`- **Status:** ${r.status}`);
        if (r.status === "SKIPPED") {
          lines.push(`- **Reason:** ${r.reason || "Invalid URL"}`, "", "---", "");
          continue;
        }
        if (r.timings) {
          lines.push(
            `- **Timings:** Extract ${r.timings.extTime}s | X ${r.timings.xTime}s | Threads ${r.timings.threadsTime}s | LinkedIn ${r.timings.liTime}s | Total ${r.timings.totalTime}s`
          );
        }
        if (r.judge) {
          lines.push(`- **LLM Judge:** ${r.judge.total_score}/100 (${r.judge.verdict})`);
          if (Array.isArray(r.judge.violations) && r.judge.violations.length > 0) {
            lines.push(`- **Judge Notes:** ${r.judge.violations.join(" | ")}`);
          }
        }
        lines.push("");

        if (Array.isArray(r.assertions)) {
          lines.push("### Deterministic Checks");
          for (const a of r.assertions) {
            lines.push(`- ${a.pass ? "PASS" : "FAIL"} — **${a.rule}**: ${a.actual}`);
          }
          lines.push("");
        }

        const out = r.outputs || {};
        if (out.x) {
          lines.push(
            `### X Post (${(out.x.post || "").length} chars)`,
            "",
            out.x.post || "",
            "",
            `- **Reply Link:** ${out.x.reply_link || r.url}`,
            `- **Suggested Media (${out.x.suggested_media_type || "single_image"}):** ${out.x.media_prompt_or_notes || ""}`,
            ""
          );
        }
        if (out.threads) {
          lines.push(
            `### Threads Post (${(out.threads.post || "").length} chars · Tag: \`${out.threads.topic_tag || ""}\`)`,
            "",
            out.threads.post || "",
            "",
            `- **Topic Tag:** ${out.threads.topic_tag || ""}`,
            `- **Reply Link:** ${out.threads.reply_link || r.url}`,
            `- **Suggested Media (${out.threads.suggested_media_type || "carousel_images"}):** ${out.threads.media_prompt_or_notes || ""}`,
            ""
          );
        }
        if (out.linkedin) {
          const hookLen = String(out.linkedin.post || "").split("\n\n")[0]?.length || 0;
          lines.push(
            `### LinkedIn Post (${(out.linkedin.post || "").length} chars · Hook: ${hookLen} chars)`,
            "",
            out.linkedin.post || "",
            "",
            `- **First Comment Link:** ${out.linkedin.first_comment_link || r.url}`,
            `- **Suggested Media:** ${out.linkedin.suggested_media_type || "pdf_carousel"}`,
            ""
          );
          const pack = out.linkedin.carousel_pack;
          if (pack && Array.isArray(pack.slides)) {
            lines.push(
              `#### 7-Slide PDF Carousel Blueprint: ${pack.document_title || ""} (${pack.aspect_ratio || "4:5"})`,
              ""
            );
            for (const s of pack.slides) {
              lines.push(`- **Slide ${s.slide_num} — ${s.title}:** ${String(s.content || "").replace(/\n+/g, " / ")}`);
            }
            lines.push("");
          }
        }
        lines.push("---", "");
      }

      const md = lines.join("\n");
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="harness-generated-posts.md"');
      return res.send(md);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to prepare downloadable harness report.",
      });
    }
  });

  // Fast Unified Daily Mode Ghostwriter (Principal AI Systems Architect Spec -> { x, threads, linkedin })
  app.post("/api/daily-ghostwrite", async (req, res) => {
    try {
      const { title, source, url, summary, settings } = req.body || {};
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Missing required parameter 'title'." });
      }
      const result = await generateDailyGhostwriteServer({
        title: title.slice(0, 300),
        source: typeof source === "string" ? source.slice(0, 120) : "Source",
        url: typeof url === "string" ? url.slice(0, 800) : "",
        summary: typeof summary === "string" ? summary.slice(0, 4000) : "",
        settings,
      });
      res.json(result);
    } catch (error) {
      console.error("API error during daily ghostwrite generation:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate Daily Ghostwriter drafts.",
      });
    }
  });

  // API Route to regenerate a specific social post version
  app.post("/api/regenerate-version", async (req, res) => {
    try {
      const { title, platform, version, url, summary, settings } = req.body;
      if (!title || !platform || !version) {
        return res.status(400).json({ error: "Missing title, platform, or version parameters." });
      }
      const newPost = await regeneratePostVersionServer(title, platform, version, settings, url, summary);
      res.json(newPost);
    } catch (error) {
      console.error("API error during single post regeneration:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "An unexpected error occurred during single post regeneration."
      });
    }
  });

  // API Route to refine an existing social post draft with a specific instruction
  app.post("/api/refine-post", async (req, res) => {
    try {
      const { title, url, summary, platform, version, currentContent, instruction, settings } = req.body;
      if (!title || !platform || !currentContent || !instruction) {
        return res.status(400).json({ error: "Missing required refinement parameters." });
      }
      const refined = await refinePostServer({
        articleTitle: title,
        articleUrl: url || "",
        articleSummary: summary || "",
        platform,
        version: version || "highestEngagement",
        currentContent,
        instruction,
        settings,
      });
      res.json(refined);
    } catch (error) {
      console.error("API error during post refinement:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "An unexpected error occurred during post refinement."
      });
    }
  });

  // Autonomous Content Agent SSE streaming route
  app.post("/api/agent/run", async (req, res) => {
    const body = req.body || {};
    const rawConfig = body.config || {};
    const allowedPlatforms = new Set(["x", "threads", "linkedin"]);
    const platforms = Array.isArray(rawConfig.platforms)
      ? rawConfig.platforms.filter((p: unknown): p is "x" | "threads" | "linkedin" =>
          typeof p === "string" && allowedPlatforms.has(p)
        )
      : ["x", "linkedin"];

    const goal = typeof rawConfig.goal === "string" ? rawConfig.goal.slice(0, 500).trim() : "";
    const topic = typeof rawConfig.topic === "string" ? rawConfig.topic.slice(0, 80).trim() : undefined;
    const storyCount = Math.max(1, Math.min(10, Number(rawConfig.storyCount) || 3));
    const includeTrendSynthesis = rawConfig.includeTrendSynthesis !== false;
    const autoReviseThreshold = Math.max(70, Math.min(95, Number(rawConfig.autoReviseThreshold) || 85));
    const autoPublishToBuffer = Boolean(rawConfig.autoPublishToBuffer);
    const autoPublishMinScore = Math.max(80, Math.min(98, Number(rawConfig.autoPublishMinScore) || 90));
    const customFeeds = Array.isArray(rawConfig.customFeeds)
      ? rawConfig.customFeeds
          .filter((f: any) => f && typeof f.url === "string" && f.url.trim().startsWith("http"))
          .slice(0, 10)
          .map((f: any) => ({
            name: typeof f.name === "string" ? f.name.slice(0, 60).trim() : "",
            url: f.url.trim(),
          }))
      : undefined;

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const abortController = new AbortController();
    let closed = false;

    // In Node 18+ / Express 5, req emits 'close' as soon as the POST JSON body finishes reading.
    // Listen to res 'close' (when !res.writableEnded) to detect genuine client disconnects only.
    res.on("close", () => {
      if (!res.writableEnded) {
        closed = true;
        abortController.abort();
      }
    });

    const keepAlive = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(`: keepalive\n\n`);
      }
    }, 8000);

    const emit = (eventName: string, payload: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      await runContentAgentStream({
        config: {
          goal: goal || `Identify today's highest-signal ${topic || "AI & Engineering"} news for builders and leaders`,
          topic,
          platforms: platforms.length > 0 ? platforms : ["x", "linkedin"],
          storyCount,
          includeTrendSynthesis,
          autoReviseThreshold,
          autoPublishToBuffer,
          autoPublishMinScore,
          customFeeds,
        },
        settings: body.settings,
        articles: Array.isArray(body.articles) ? body.articles.slice(0, 35) : undefined,
        videos: Array.isArray(body.videos) ? body.videos.slice(0, 20) : undefined,
        existingUrls: Array.isArray(body.existingUrls) ? body.existingUrls.slice(0, 400) : [],
        existingTitles: Array.isArray(body.existingTitles) ? body.existingTitles.slice(0, 400) : [],
        signal: abortController.signal,
        emit,
      });
    } catch (err) {
      if (!closed) {
        emit("error", { error: err instanceof Error ? err.message : "Agent execution failed." });
      }
    } finally {
      clearInterval(keepAlive);
      if (!closed && !res.writableEnded) {
        res.end();
      }
    }
  });

  // Buffer Public GraphQL API Routes
  app.get("/api/buffer/channels", async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
      const result = await fetchBufferChannels(forceRefresh);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        configured: false,
        channels: [],
        error: error instanceof Error ? error.message : "Failed to inspect Buffer channels.",
      });
    }
  });

  app.post("/api/buffer/publish", async (req, res) => {
    try {
      const { channelId, platform, text, mode, dueAt, imageUrl } = req.body || {};
      const requestedChannelId = typeof channelId === "string" ? channelId.trim() : "";

      const chState = await fetchBufferChannels(false);
      if (!chState.configured) {
        return res.status(400).json({
          success: false,
          error: "Buffer API key is not configured yet. Add BUFFER_API_KEY in Settings > Secrets.",
        });
      }

      let matchedChannel = requestedChannelId
        ? chState.channels.find((c) => c.id === requestedChannelId)
        : undefined;

      if (!matchedChannel && !requestedChannelId && (platform === "x" || platform === "threads" || platform === "linkedin")) {
        matchedChannel = findMatchingBufferChannel(chState.channels, platform);
      }

      if (!matchedChannel) {
        return res.status(400).json({
          success: false,
          error: requestedChannelId
            ? "Selected Buffer channel was not found in your connected Buffer account. Refresh channels and try again."
            : `No connected Buffer channel found for ${platform || "this post"}. Connect it in Buffer and refresh channels.`,
        });
      }

      let safeImageUrl: string | undefined;
      if (typeof imageUrl === "string" && imageUrl.trim()) {
        try {
          const validated = await assertSafeExternalUrl(imageUrl.trim());
          safeImageUrl = validated.toString();
        } catch {
          safeImageUrl = undefined;
        }
      }

      const publishResult = await publishToBuffer({
        channelId: matchedChannel.id,
        text: typeof text === "string" ? text : "",
        mode: mode === "shareNow" || mode === "customScheduled" ? mode : "addToQueue",
        dueAt: typeof dueAt === "string" ? dueAt : undefined,
        imageUrl: safeImageUrl,
      });

      if (!publishResult.success) {
        return res.status(400).json(publishResult);
      }

      res.json({
        ...publishResult,
        channelId: matchedChannel.id,
        channelName: matchedChannel.name,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : "Failed to publish post to Buffer.",
      });
    }
  });

  app.post("/api/buffer/publish-batch", async (req, res) => {
    try {
      const { posts } = req.body || {};
      if (!Array.isArray(posts) || posts.length === 0) {
        return res.status(400).json({ error: "Provide at least one post to publish." });
      }

      const chState = await fetchBufferChannels(false);
      if (!chState.configured) {
        return res.status(400).json({
          error: "Buffer API key is not configured yet. Add BUFFER_API_KEY in Settings > Secrets.",
        });
      }

      const results = [];
      for (const item of posts.slice(0, 30)) {
        const platform = item.platform as "x" | "threads" | "linkedin";
        const requestedId = typeof item.channelId === "string" ? item.channelId.trim() : "";
        const matched = requestedId
          ? chState.channels.find((c) => c.id === requestedId)
          : findMatchingBufferChannel(chState.channels, platform);

        if (!matched) {
          results.push({
            id: item.id,
            success: false,
            error: `No connected Buffer channel found for ${platform}.`,
          });
          continue;
        }

        let safeImageUrl: string | undefined;
        if (item.includeImage && typeof item.heroImage === "string" && item.heroImage.trim()) {
          try {
            const validated = await assertSafeExternalUrl(item.heroImage.trim());
            safeImageUrl = validated.toString();
          } catch {
            safeImageUrl = undefined;
          }
        }

        const pub = await publishToBuffer({
          channelId: matched.id,
          text: String(item.content || ""),
          mode: item.mode === "shareNow" || item.mode === "customScheduled" ? item.mode : "addToQueue",
          dueAt: typeof item.dueAt === "string" ? item.dueAt : undefined,
          imageUrl: safeImageUrl,
        });

        results.push({
          id: item.id,
          ...pub,
          channelId: matched.id,
          channelName: matched.name,
        });
      }

      res.json({ results });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Batch publish to Buffer failed.",
      });
    }
  });

  // Sync per-post & aggregated Buffer GraphQL analytics metrics (requires Personal API Key with insightsRead)
  app.post("/api/buffer/sync-metrics", async (req, res) => {
    try {
      const rawIds = Array.isArray(req.body?.postIds) ? req.body.postIds : [];
      const postIds = rawIds
        .filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
        .slice(0, 50);
      const rawWindow = Number(req.body?.windowDays);
      const windowDays: 7 | 30 | 90 = rawWindow === 7 ? 7 : rawWindow === 90 ? 90 : 30;

      const [postResult, aggResult] = await Promise.all([
        fetchBufferPostMetrics(postIds),
        fetchAggregatedBufferMetrics(windowDays),
      ]);

      res.json({
        configured: postResult.configured,
        syncedAt: Date.now(),
        byPostId: postResult.byPostId,
        aggregated: aggResult.aggregated,
        warning: postResult.warning || aggResult.warning,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to sync Buffer metrics.",
      });
    }
  });

  // Multi-provider image capabilities status (never exposes secrets)
  app.get("/api/media/providers", (_req, res) => {
    res.json({ providers: getImageProvidersStatus() });
  });

  // Multi-provider AI Illustration generation (OpenAI, OpenRouter, Custom OpenAI-Compatible)
  app.post("/api/media/generate-image", async (req, res) => {
    try {
      const { provider, prompt, aspectRatio, stylePreset, modelOverride } = req.body || {};
      if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
        return res.status(400).json({ error: "Please provide a visual prompt." });
      }
      const validProvider =
        provider === "gemini_svg" ||
        provider === "openai" ||
        provider === "openrouter" ||
        provider === "custom_openai"
          ? provider
          : "gemini_svg";
      const validAspect =
        aspectRatio === "16:9" || aspectRatio === "1:1" || aspectRatio === "4:5"
          ? aspectRatio
          : "16:9";

      const result = await generateExternalImageServer({
        provider: validProvider,
        prompt: prompt.trim().slice(0, 1200),
        aspectRatio: validAspect,
        stylePreset: typeof stylePreset === "string" ? stylePreset.slice(0, 120) : "Editorial Illustration",
        modelOverride: typeof modelOverride === "string" ? modelOverride.slice(0, 120) : undefined,
      });

      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to generate illustration.",
      });
    }
  });

  // Structured multi-slide LinkedIn PDF Carousel & Motion Video planner (5 to 15 slides)
  app.post("/api/carousel/plan", async (req, res) => {
    try {
      const { title, source, url, summary, draftContent, mode, level, episodeLabel, slideCount, settings } = req.body || {};
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Topic or title is required to plan a carousel deck." });
      }
      const parsedSlideCount =
        typeof slideCount === "number" && Number.isFinite(slideCount)
          ? Math.max(5, Math.min(15, Math.round(slideCount)))
          : undefined;
      const deck = await planCarouselDeckServer({
        title: title.slice(0, 240),
        source: typeof source === "string" && source.trim() ? source.slice(0, 80) : "AI Concept Deep Dive",
        url: typeof url === "string" ? url.slice(0, 600) : undefined,
        summary: typeof summary === "string" ? summary.slice(0, 2000) : undefined,
        draftContent: typeof draftContent === "string" ? draftContent.slice(0, 3000) : undefined,
        mode: mode === "news" ? "news" : "concept",
        level: typeof level === "string" ? level.slice(0, 80) : undefined,
        episodeLabel: typeof episodeLabel === "string" ? episodeLabel.slice(0, 80) : undefined,
        slideCount: parsedSlideCount,
        settings,
      });
      res.json(deck);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to structure carousel deck.",
      });
    }
  });

  // Phase 1: Deep Document & URL Research Dossier + Slide-by-Slide Outline
  app.post("/api/carousel/research", async (req, res) => {
    try {
      const {
        title,
        level,
        episodeLabel,
        focusPrompt,
        slideCount,
        referenceUrls,
        sourceDocumentText,
        settings,
      } = req.body || {};
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Concept topic is required to start research." });
      }
      const dossier = await researchConceptDocumentServer({
        title: title.slice(0, 240),
        level: typeof level === "string" ? level.slice(0, 80) : undefined,
        episodeLabel: typeof episodeLabel === "string" ? episodeLabel.slice(0, 80) : undefined,
        focusPrompt: typeof focusPrompt === "string" ? focusPrompt.slice(0, 2000) : undefined,
        slideCount:
          typeof slideCount === "number" && Number.isFinite(slideCount)
            ? Math.max(5, Math.min(15, Math.round(slideCount)))
            : 10,
        referenceUrls: Array.isArray(referenceUrls) ? referenceUrls.slice(0, 3) : [],
        sourceDocumentText:
          typeof sourceDocumentText === "string" ? sourceDocumentText.slice(0, 18000) : "",
        settings,
      });
      res.json(dossier);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to research concept document.",
      });
    }
  });

  // Phase 2: Draft or Refine a Single Slide One-by-One from the Research Dossier
  app.post("/api/carousel/draft-slide", async (req, res) => {
    try {
      const {
        title,
        level,
        episodeLabel,
        dossier,
        outlineItem,
        totalSlides,
        previousSlides,
        feedbackInstruction,
        settings,
      } = req.body || {};
      if (!title || !dossier || !outlineItem) {
        return res.status(400).json({ error: "Research dossier and slide outline item are required." });
      }
      const slide = await draftSingleCarouselSlideServer({
        title: String(title).slice(0, 240),
        level: typeof level === "string" ? level.slice(0, 80) : undefined,
        episodeLabel: typeof episodeLabel === "string" ? episodeLabel.slice(0, 80) : undefined,
        dossier,
        outlineItem,
        totalSlides: Math.max(3, Math.min(20, Number(totalSlides) || 10)),
        previousSlides: Array.isArray(previousSlides) ? previousSlides.slice(0, 20) : [],
        feedbackInstruction:
          typeof feedbackInstruction === "string" ? feedbackInstruction.slice(0, 800) : undefined,
        settings,
      });
      res.json(slide);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to craft carousel slide.",
      });
    }
  });

  // Phase 3: Draft LinkedIn PDF Companion Caption & First Comment from Finished Slides
  app.post("/api/carousel/companion", async (req, res) => {
    try {
      const { title, episodeLabel, dossier, slides, settings } = req.body || {};
      if (!title || !dossier || !Array.isArray(slides)) {
        return res.status(400).json({ error: "Dossier and drafted slides are required." });
      }
      const companion = await draftCarouselCompanionServer({
        title: String(title).slice(0, 240),
        episodeLabel: typeof episodeLabel === "string" ? episodeLabel.slice(0, 80) : undefined,
        dossier,
        slides,
        settings,
      });
      res.json(companion);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to draft companion LinkedIn post.",
      });
    }
  });

  // Free Editorial Visual Card copy extractor
  app.post("/api/visual-card/plan", async (req, res) => {
    try {
      const { title, source, summary, draftContent, layout, settings } = req.body || {};
      if (!title || typeof title !== "string") {
        return res.status(400).json({ error: "Title is required to plan a visual card." });
      }
      const validLayout =
        layout === "benchmark" || layout === "tradeoff" || layout === "takeaway" || layout === "digest"
          ? layout
          : "benchmark";
      const spec = await planVisualCardServer({
        title: title.slice(0, 240),
        source: typeof source === "string" && source.trim() ? source.slice(0, 80) : "AI News",
        summary: typeof summary === "string" ? summary.slice(0, 2000) : undefined,
        draftContent: typeof draftContent === "string" ? draftContent.slice(0, 3000) : undefined,
        layout: validLayout,
        settings,
      });
      res.json(spec);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Failed to plan editorial visual card.",
      });
    }
  });

  // Vite middleware for development or serving assets in production
  // Never let unmatched /api/* routes fall through to HTML SPA fallback
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Always return JSON for Express errors on /api/* (e.g. malformed JSON body)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api")) {
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        error: err instanceof Error ? err.message : "Unexpected API error.",
      });
    }
    next(err);
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });

    // Prevent Vite dev client from opening blocked HMR WebSockets in preview iframes
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
});

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
