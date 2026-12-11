import React, { useEffect, useRef, useState } from 'react';
import {
  AgentPlatform,
  EditorialAspectRatio,
  EditorialCardLayout,
  EditorialCardSpec,
  EditorialCardTheme,
  ImageProviderId,
  ImageProviderStatus,
  UserSettings,
} from '../types';
import {
  fetchImageProvidersStatus,
  generateAiIllustration,
  planEditorialVisualCard,
} from '../services/geminiService';
import {
  ASPECT_DIMENSIONS,
  CAROUSEL_THEME_OPTIONS,
  exportEditorialCardToMotionVideo,
  renderEditorialCardToCanvas,
} from '../utils/canvasStudio';
import {
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  Check,
  Wand2,
} from 'lucide-react';

interface InlineVisualStudioProps {
  title: string;
  source: string;
  summary?: string;
  draftContent?: string;
  platform: AgentPlatform;
  settings: UserSettings;
  onClose?: () => void;
}

const LAYOUT_OPTIONS: { id: EditorialCardLayout; label: string }[] = [
  { id: 'benchmark', label: 'Benchmark / Stats' },
  { id: 'tradeoff', label: 'Pros vs. Watch-Outs' },
  { id: 'takeaway', label: 'Key Takeaways' },
  { id: 'digest', label: 'Signal Brief' },
];

const THEME_OPTIONS = CAROUSEL_THEME_OPTIONS;

const AI_STYLE_PRESETS = [
  'Minimalist technical dark-mode architecture diagram',
  'Clean benchmark telemetry comparison card',
  'High-contrast geometric blueprint diagram',
  'Vector data-flow system topology',
];

function defaultRatioForPlatform(platform: AgentPlatform): EditorialAspectRatio {
  if (platform === 'x') return '16:9';
  if (platform === 'threads') return '1:1';
  return '4:5';
}

function buildInstantFallbackSpec(
  title: string,
  source: string,
  summary: string | undefined,
  draftContent: string | undefined,
  layout: EditorialCardLayout
): EditorialCardSpec {
  const sentences = (summary || draftContent || title)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-•→\d.)\s]+/, '').trim())
    .filter((s) => s.length > 14 && !/https?:\/\//i.test(s));

  return {
    layout,
    kicker: source.toUpperCase().slice(0, 32) || 'AI BRIEFING',
    headline: title.slice(0, 96),
    subheadline: (sentences[0] || 'Verified engineering breakdown and strategic takeaways.').slice(0, 140),
    metrics: [
      { label: 'Primary Signal', value: source.slice(0, 18) || 'Verified' },
      { label: 'Core Focus', value: 'Production Shift' },
      { label: 'Key Impact', value: 'Cost & Scale' },
    ],
    leftTitle: 'Where It Wins',
    leftItems: sentences.slice(0, 3).length > 0 ? sentences.slice(0, 3) : ['Higher engineering leverage', 'Cleaner deployment path'],
    rightTitle: 'Watch-Outs',
    rightItems: sentences.slice(3, 6).length > 0 ? sentences.slice(3, 6) : ['Verify production latency & costs', 'Test against your own evals'],
    bullets: sentences.slice(0, 3).length > 0 ? sentences.slice(0, 3) : [title],
    sourceCitation: `Source: ${source}`,
  };
}

const InlineVisualStudio: React.FC<InlineVisualStudioProps> = ({
  title,
  source,
  summary,
  draftContent,
  platform,
  settings,
}) => {
  const [studioTab, setStudioTab] = useState<'card' | 'ai'>('card');
  const [aspectRatio, setAspectRatio] = useState<EditorialAspectRatio>(() => defaultRatioForPlatform(platform));
  const [theme, setTheme] = useState<EditorialCardTheme>('obsidian');
  const [layout, setLayout] = useState<EditorialCardLayout>('benchmark');

  // Free Editorial Card state
  const [cardSpec, setCardSpec] = useState<EditorialCardSpec>(() =>
    buildInstantFallbackSpec(title, source, summary, draftContent, 'benchmark')
  );
  const [planningCard, setPlanningCard] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [downloadedPng, setDownloadedPng] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Multi-Provider AI Illustration state (defaults to 100% Free Built-in Gemini Vector & Diagrams)
  const [providers, setProviders] = useState<ImageProviderStatus[]>([]);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<ImageProviderId>(
    settings.imageProvider || 'gemini_svg'
  );
  const [stylePreset, setStylePreset] = useState<string>(AI_STYLE_PRESETS[0]);
  const [aiPrompt, setAiPrompt] = useState<string>(
    `Minimalist technical dark-mode (#0F172A slate) architecture diagram or benchmark telemetry comparison card illustrating: ${title}. High-contrast white monospace labels (#F8FAFC), clean electric teal (#06B6D4) data flow arrows, pure vector aesthetic, zero photorealistic clutter.`
  );
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiImage, setAiImage] = useState<{
    dataUrl: string;
    mimeType: string;
    providerUsed: string;
    modelUsed: string;
  } | null>(null);

  useEffect(() => {
    setAspectRatio(defaultRatioForPlatform(platform));
  }, [platform]);

  useEffect(() => {
    if (!canvasRef.current) return;
    renderEditorialCardToCanvas(canvasRef.current, cardSpec, {
      theme,
      aspectRatio,
      creatorName: settings.creatorName,
      creatorHandle: settings.creatorHandle,
      animProgress: 1,
    });
  }, [cardSpec, theme, aspectRatio, settings.creatorName, settings.creatorHandle, studioTab]);

  useEffect(() => {
    if (studioTab !== 'ai' || providersLoaded) return;
    fetchImageProvidersStatus()
      .then((res) => {
        const list = res.providers || [];
        setProviders(list);
        const preferred = list.find((p) => p.id === (settings.imageProvider || 'gemini_svg') && p.configured);
        const firstConfigured = preferred || list.find((p) => p.configured);
        if (firstConfigured) {
          setSelectedProvider(firstConfigured.id);
        }
      })
      .catch(() => {
        setProviders([]);
      })
      .finally(() => setProvidersLoaded(true));
  }, [studioTab, providersLoaded, settings.imageProvider]);

  const handleSmartFillCard = async (targetLayout: EditorialCardLayout = layout) => {
    setPlanningCard(true);
    setCardError(null);
    try {
      const planned = await planEditorialVisualCard({
        title,
        source,
        summary,
        draftContent,
        layout: targetLayout,
        settings,
      });
      setCardSpec(planned);
    } catch (err) {
      setCardError(err instanceof Error ? err.message : 'Unable to extract card copy.');
    } finally {
      setPlanningCard(false);
    }
  };

  const handleDownloadCardPng = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png', 1.0);
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'editorial-card'}-${aspectRatio.replace(':', 'x')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setDownloadedPng(true);
    setTimeout(() => setDownloadedPng(false), 1800);
  };

  const handleExportMotionCard = async () => {
    setRecordingVideo(true);
    setVideoProgress(0);
    setCardError(null);
    try {
      await exportEditorialCardToMotionVideo(cardSpec, {
        theme,
        aspectRatio,
        creatorName: settings.creatorName,
        creatorHandle: settings.creatorHandle,
        onProgress: setVideoProgress,
      });
    } catch (err) {
      setCardError(err instanceof Error ? err.message : 'Motion video export failed.');
    } finally {
      setRecordingVideo(false);
    }
  };

  const handleGenerateAi = async () => {
    if (!aiPrompt.trim()) return;
    setAiGenerating(true);
    setAiError(null);
    try {
      const res = await generateAiIllustration({
        provider: selectedProvider,
        prompt: aiPrompt.trim(),
        aspectRatio,
        stylePreset,
        modelOverride: settings.imageModel,
      });
      setAiImage({
        dataUrl: res.imageDataUrl,
        mimeType: res.mimeType || 'image/png',
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI illustration.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDownloadAiPng = () => {
    if (!aiImage) return;
    const filename = `ai-visual-${aspectRatio.replace(':', 'x')}.png`;
    if (aiImage.mimeType === 'image/svg+xml' || aiImage.dataUrl.startsWith('data:image/svg+xml')) {
      const dims = ASPECT_DIMENSIONS[aspectRatio];
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = dims.width;
        off.height = dims.height;
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, dims.width, dims.height);
        ctx.drawImage(img, 0, 0, dims.width, dims.height);
        const pngUrl = off.toDataURL('image/png', 1.0);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      };
      img.src = aiImage.dataUrl;
      return;
    }
    const a = document.createElement('a');
    a.href = aiImage.dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadAiSvg = () => {
    if (!aiImage) return;
    const a = document.createElement('a');
    a.href = aiImage.dataUrl;
    a.download = `ai-diagram-${aspectRatio.replace(':', 'x')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const configuredProviders = providers.filter((p) => p.configured);
  const activeProviderMeta = providers.find((p) => p.id === selectedProvider);

  return (
    <div className="p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.09] space-y-4 animate-fadeIn">
      {/* Studio Mode & Aspect Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-0.5 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setStudioTab('card')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              studioTab === 'card'
                ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Editorial Visual Card (Free)
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('ai')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              studioTab === 'ai'
                ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Diagrams & Visuals (Free Tier)
          </button>
        </div>

        {/* Platform Aspect Ratio Selector */}
        <div className="inline-flex items-center gap-1">
          {(['16:9', '1:1', '4:5'] as EditorialAspectRatio[]).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => setAspectRatio(ratio)}
              className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                aspectRatio === ratio
                  ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white'
                  : 'bg-white dark:bg-[#16181D] text-[#6E6E73] dark:text-[#98989D] border border-black/[0.07] dark:border-white/[0.08]'
              }`}
              title={ASPECT_DIMENSIONS[ratio].label}
            >
              {ratio}
            </button>
          ))}
        </div>
      </div>

      {studioTab === 'card' ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          {/* Live High-DPI Canvas Preview */}
          <div className="md:col-span-7 space-y-2">
            <div className="rounded-xl overflow-hidden border border-black/[0.09] dark:border-white/[0.1] bg-[#0B0D12]">
              <canvas
                ref={canvasRef}
                className="w-full h-auto block"
                aria-label="Live editorial visual card preview"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              <span>
                {ASPECT_DIMENSIONS[aspectRatio].width}×{ASPECT_DIMENSIONS[aspectRatio].height}px · {ASPECT_DIMENSIONS[aspectRatio].label}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadCardPng}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white font-sans text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {downloadedPng ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  {downloadedPng ? 'Downloaded PNG' : 'Download PNG'}
                </button>
                <button
                  type="button"
                  onClick={handleExportMotionCard}
                  disabled={recordingVideo}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#16181D] text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] font-sans text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {recordingVideo ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Rendering {videoProgress}%
                    </>
                  ) : (
                    <>
                      <Film className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                      Motion Video
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Inline Card Copy & Layout Controls */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                Card Layout & Theme
              </span>
              <button
                type="button"
                onClick={() => handleSmartFillCard(layout)}
                disabled={planningCard}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer disabled:opacity-50"
              >
                {planningCard ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wand2 className="w-3 h-3" />
                )}
                {planningCard ? 'Extracting facts...' : 'AI Auto-Fill Copy'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLayout(opt.id);
                    setCardSpec((prev) => ({ ...prev, layout: opt.id }));
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                    layout === opt.id
                      ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                      : 'bg-white dark:bg-[#16181D] text-[#424245] dark:text-[#AEAEB2] border-black/[0.08] dark:border-white/[0.1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {THEME_OPTIONS.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setTheme(th.id)}
                  className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    theme === th.id
                      ? 'border-[#0071E3] dark:border-[#0A84FF] text-[#0071E3] dark:text-[#0A84FF] bg-[#0071E3]/10'
                      : 'bg-white dark:bg-[#16181D] text-[#6E6E73] dark:text-[#98989D] border-black/[0.08] dark:border-white/[0.1]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/20"
                    style={{
                      background: `linear-gradient(135deg, ${th.swatchBg} 50%, ${th.swatchAccent} 50%)`,
                    }}
                  />
                  <span className="truncate">{th.label}</span>
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={cardSpec.kicker}
                onChange={(e) => setCardSpec((prev) => ({ ...prev, kicker: e.target.value }))}
                placeholder="Category kicker"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
              />
              <input
                type="text"
                value={cardSpec.headline}
                onChange={(e) => setCardSpec((prev) => ({ ...prev, headline: e.target.value }))}
                placeholder="Card headline"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
              />
              <textarea
                value={cardSpec.subheadline}
                onChange={(e) => setCardSpec((prev) => ({ ...prev, subheadline: e.target.value }))}
                rows={2}
                placeholder="Supporting context line"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-none"
              />
            </div>

            {cardError && (
              <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {cardError}
              </p>
            )}
          </div>
        </div>
      ) : (
        /* Multi-Provider AI Illustration Tab */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value as ImageProviderId)}
              aria-label="Image generation provider"
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              {(providers.length > 0
                ? providers
                : [
                    { id: 'gemini_svg' as const, label: 'Free AI Diagrams & Vector Art (Gemini Free Tier)', configured: true, defaultModel: 'gemini-4-hydrogen', secretHint: 'Included Free', description: '' },
                    { id: 'openrouter' as const, label: 'OpenRouter Paid Images (Optional Later)', configured: false, defaultModel: 'google/gemini-3.1-flash-lite-image', secretHint: 'OPENROUTER_API_KEY', description: '' },
                    { id: 'openai' as const, label: 'OpenAI Images (Optional Later)', configured: false, defaultModel: 'gpt-image-1', secretHint: 'OPENAI_API_KEY', description: '' },
                    { id: 'custom_openai' as const, label: 'Custom Image Endpoint (Optional Later)', configured: false, defaultModel: 'FLUX.1-schnell', secretHint: 'CUSTOM_IMAGE_BASE_URL + CUSTOM_IMAGE_API_KEY', description: '' },
                  ]
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} {p.configured ? '· Ready' : '· Add Key Later'}
                </option>
              ))}
            </select>

            <select
              value={stylePreset}
              onChange={(e) => setStylePreset(e.target.value)}
              aria-label="Visual style preset"
              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              {AI_STYLE_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {providersLoaded && configuredProviders.length === 0 && (
            <div className="p-3 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
              Add{' '}
              <code className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">
                {activeProviderMeta?.secretHint || 'OPENAI_API_KEY'}
              </code>{' '}
              in <strong>Settings → Secrets</strong> whenever you want paid raster models—or switch to{' '}
              <button
                type="button"
                onClick={() => setStudioTab('card')}
                className="font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
              >
                Editorial Visual Card (Free)
              </button>{' '}
              for crisp instant PNG & Motion Video graphics at $0 cost.
            </div>
          )}

          <textarea
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            rows={2}
            placeholder="Describe the technical diagram or editorial illustration..."
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D]">
              Model: {selectedProvider === 'gemini_svg' ? 'gemini-4-hydrogen (Free Tier)' : (settings.imageModel || activeProviderMeta?.defaultModel || 'gpt-image-1')}
            </span>
            <button
              type="button"
              onClick={handleGenerateAi}
              disabled={aiGenerating || !aiPrompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {aiGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <ImageIcon className="w-3.5 h-3.5" />
                  {aiImage ? 'Regenerate Illustration' : 'Generate Illustration'}
                </>
              )}
            </button>
          </div>

          {aiError && (
            <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {aiError}
            </p>
          )}

          {aiImage && (
            <div className="space-y-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.07]">
              <img
                src={aiImage.dataUrl}
                alt={title}
                referrerPolicy="no-referrer"
                className="w-full max-h-[360px] object-contain rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-black/5"
              />
              <div className="flex items-center justify-between text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D]">
                <span>
                  {aiImage.providerUsed} · {aiImage.modelUsed}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateAi}
                    disabled={aiGenerating}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-sans font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Retry
                  </button>
                  {aiImage.mimeType === 'image/svg+xml' && (
                    <button
                      type="button"
                      onClick={handleDownloadAiSvg}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-sans font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      SVG
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadAiPng}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-sans font-semibold cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Download PNG
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default InlineVisualStudio;
