import React, { useMemo, useState } from 'react';
import {
  CarouselTemplateId,
  ConceptLesson,
  ConceptTrackLevel,
  EditorialCardTheme,
} from '../types';
import { CONCEPT_TRACK_META, WEEKLY_AI_CURRICULUM } from '../utils/conceptCurriculum';
import { CAROUSEL_TEMPLATE_OPTIONS, CAROUSEL_THEME_OPTIONS } from '../utils/canvasStudio';
import { CarouselStudioSeed } from './CarouselPdfStudioModal';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Layers,
  Sparkles,
  ArrowRight,
  FileText,
  Link2,
  Upload,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';

interface ConceptLabViewProps {
  completedLessonIds: string[];
  onToggleLessonComplete: (lessonId: string) => void;
  onOpenCarouselStudio: (seed: CarouselStudioSeed) => void;
}

const TRACK_FILTERS: { id: 'all' | ConceptTrackLevel; label: string }[] = [
  { id: 'all', label: 'All 16 Weeks' },
  { id: 'foundations', label: '1 · Foundations' },
  { id: 'core_llm', label: '2 · Core LLM' },
  { id: 'rag_agents', label: '3 · RAG & Agents' },
  { id: 'production', label: '4 · Production' },
];

const ConceptLabView: React.FC<ConceptLabViewProps> = ({
  completedLessonIds,
  onToggleLessonComplete,
  onOpenCarouselStudio,
}) => {
  const [activeTrack, setActiveTrack] = useState<'all' | ConceptTrackLevel>('all');
  const [customTopic, setCustomTopic] = useState('');
  const [customFocus, setCustomFocus] = useState('');
  const [customLevel, setCustomLevel] = useState<ConceptTrackLevel>('foundations');
  const [customDay, setCustomDay] = useState<string>('Friday');
  const [customSlideCount, setCustomSlideCount] = useState<number>(7);
  const [customTemplate, setCustomTemplate] = useState<CarouselTemplateId>('blueprint_diagram');
  const [customTheme, setCustomTheme] = useState<EditorialCardTheme>('obsidian');
  const [showAdvancedBuilder, setShowAdvancedBuilder] = useState<boolean>(false);

  // Optional Research Sources (Document paste/upload + up to 3 reference URLs)
  const [showSourcesPanel, setShowSourcesPanel] = useState(false);
  const [sourceDocumentText, setSourceDocumentText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [referenceUrlsText, setReferenceUrlsText] = useState('');

  const completedSet = useMemo(() => new Set(completedLessonIds), [completedLessonIds]);
  const completedCount = WEEKLY_AI_CURRICULUM.filter((l) => completedSet.has(l.id)).length;
  const completionPct = Math.round((completedCount / WEEKLY_AI_CURRICULUM.length) * 100);

  const visibleLessons = useMemo(() => {
    if (activeTrack === 'all') return WEEKLY_AI_CURRICULUM;
    return WEEKLY_AI_CURRICULUM.filter((l) => l.level === activeTrack);
  }, [activeTrack]);

  const parsedReferenceUrls = useMemo(
    () =>
      referenceUrlsText
        .split(/[\n,]+/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u))
        .slice(0, 3),
    [referenceUrlsText]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (content.trim()) {
        setSourceDocumentText(content.slice(0, 40000));
        setUploadedFileName(file.name);
        setShowSourcesPanel(true);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLaunchLesson = (lesson: ConceptLesson) => {
    const ep = `EP ${String(lesson.weekNumber).padStart(2, '0')} · ${lesson.dayLabel.toUpperCase()} DEEP DIVE`;
    onOpenCarouselStudio({
      title: lesson.title,
      source: ep,
      summary: `${lesson.subtitle} ${lesson.focusPrompt}`,
      mode: 'concept',
      workflowMode: 'step_by_step',
      level: CONCEPT_TRACK_META[lesson.level].label,
      episodeLabel: ep,
      slideCount: customSlideCount,
      initialTemplate: lesson.recommendedTemplate,
      initialTheme: lesson.recommendedTheme,
      topic: 'Weekend AI Deep Dive',
      lessonId: lesson.id,
      referenceUrls: parsedReferenceUrls.length > 0 ? parsedReferenceUrls : undefined,
      sourceDocumentText: sourceDocumentText.trim() || undefined,
    });
  };

  const handleLaunchCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTopic.trim()) return;
    const nextEpNum = completedCount + 1;
    const ep = `EP ${String(nextEpNum).padStart(2, '0')} · ${customDay.toUpperCase()} DEEP DIVE`;
    onOpenCarouselStudio({
      title: customTopic.trim(),
      source: ep,
      summary:
        customFocus.trim() ||
        `Explain ${customTopic.trim()} clearly from intuitive mental model to architecture pipeline, concrete example, trade-offs, and production lessons.`,
      mode: 'concept',
      workflowMode: 'step_by_step',
      level: CONCEPT_TRACK_META[customLevel].label,
      episodeLabel: ep,
      slideCount: customSlideCount,
      initialTemplate: customTemplate,
      initialTheme: customTheme,
      topic: 'Weekend AI Deep Dive',
      referenceUrls: parsedReferenceUrls.length > 0 ? parsedReferenceUrls : undefined,
      sourceDocumentText: sourceDocumentText.trim() || undefined,
    });
  };

  const nextRecommendedLesson = useMemo(
    () => WEEKLY_AI_CURRICULUM.find((l) => !completedSet.has(l.id)) || WEEKLY_AI_CURRICULUM[0],
    [completedSet]
  );

  const handleLaunchCleanTechBlueprint = () => {
    const topicTitle = customTopic.trim() || nextRecommendedLesson.title;
    const ep = customTopic.trim()
      ? `EP ${String(completedCount + 1).padStart(2, '0')} · BLUEPRINT`
      : `EP ${String(nextRecommendedLesson.weekNumber).padStart(2, '0')} · BLUEPRINT`;
    onOpenCarouselStudio({
      title: topicTitle,
      source: ep,
      summary:
        customFocus.trim() ||
        (!customTopic.trim()
          ? `${nextRecommendedLesson.subtitle} Structure strictly as 7 Authority Blueprint slides: Cover, The Problem, The Mechanism, Benchmark Matrix, Trade-Offs, Action Checklist, and Save CTA.`
          : `7-Slide Authority Blueprint on ${topicTitle}: Cover -> The Problem -> The Mechanism -> Benchmark Matrix -> Trade-Offs -> Action Checklist -> Save CTA.`),
      mode: 'concept',
      workflowMode: 'quick',
      level: CONCEPT_TRACK_META[customTopic.trim() ? customLevel : nextRecommendedLesson.level].label,
      episodeLabel: ep,
      slideCount: 7,
      initialTemplate: 'blueprint_diagram',
      initialTheme: 'obsidian',
      topic: 'Weekend AI Deep Dive',
      lessonId: !customTopic.trim() ? nextRecommendedLesson.id : undefined,
      referenceUrls: parsedReferenceUrls.length > 0 ? parsedReferenceUrls : undefined,
      sourceDocumentText: sourceDocumentText.trim() || undefined,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Weekly Cadence Progress */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#0071E3] dark:text-[#0A84FF] font-semibold mb-1">
            2X / WEEK AI DEEP-DIVE SERIES · FOUNDATIONS TO PRODUCTION
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
            AI Concept Carousel Lab
          </h2>
          <p className="text-sm text-[#6E6E73] dark:text-[#98989D] mt-1 max-w-2xl">
            Regular daily news stays uncluttered. Pick 2 AI topics each week to publish in-depth 6 to 15-slide PDF carousels and kinetic motion videos—with 5 layout templates, 6 color themes, and animated flow diagrams.
          </p>
        </div>

        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl px-4 py-3 min-w-[230px]">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Series Roadmap</span>
            <span className="font-mono font-bold text-[#0071E3] dark:text-[#0A84FF] tabular-nums">
              {completedCount} / {WEEKLY_AI_CURRICULUM.length}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
            <div
              className="h-full bg-[#0071E3] dark:bg-[#0A84FF] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-1.5">
            {completedCount === 0
              ? 'Start with Week 01: Tokens & Embeddings'
              : `${WEEKLY_AI_CURRICULUM.length - completedCount} weekly lessons remaining`}
          </p>
        </div>
      </div>

      {/* Beginner 1-Click Clean Tech Blueprint + Collapsible Custom Options */}
      <form
        onSubmit={handleLaunchCustom}
        className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
            <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
              7-Slide Clean Tech Blueprint (Obsidian Dark)
            </h3>
          </div>
          <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
            Cover · Problem · Mechanism · Benchmarks · Trade-Offs · Checklist · Save CTA
          </span>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder={`Optional topic (defaults to "${nextRecommendedLesson.title}")`}
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
          />

          <button
            type="button"
            onClick={handleLaunchCleanTechBlueprint}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            Generate 7-Slide Obsidian Blueprint
          </button>

          <button
            type="button"
            onClick={() => setShowAdvancedBuilder((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-black/[0.1] dark:border-white/[0.12] text-xs font-semibold text-[#515154] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {showAdvancedBuilder ? 'Hide Advanced Options' : 'Advanced Style & Slide Options'}
            {showAdvancedBuilder ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showAdvancedBuilder && (
          <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.07] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Slide Depth
                </label>
                <select
                  value={customSlideCount}
                  onChange={(e) => setCustomSlideCount(Number(e.target.value))}
                  aria-label="Slide count"
                  className="w-full px-2.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF]"
                >
                  <option value={6}>6 Slides (Quick)</option>
                  <option value={7}>7 Slides (Clean Blueprint)</option>
                  <option value={8}>8 Slides (Standard)</option>
                  <option value={10}>10 Slides (Deep Dive)</option>
                  <option value={12}>12 Slides (Masterclass)</option>
                  <option value={15}>15 Slides (Full Guide)</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Learning Stage
                </label>
                <select
                  value={customLevel}
                  onChange={(e) => setCustomLevel(e.target.value as ConceptTrackLevel)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                >
                  <option value="foundations">1 · Foundations</option>
                  <option value="core_llm">2 · Core LLM</option>
                  <option value="rag_agents">3 · RAG &amp; Agents</option>
                  <option value="production">4 · Production</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Presentation Template
                </label>
                <select
                  value={customTemplate}
                  onChange={(e) => setCustomTemplate(e.target.value as CarouselTemplateId)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                >
                  {CAROUSEL_TEMPLATE_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                  Theme &amp; Slot (2x/Wk)
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={customTheme}
                    onChange={(e) => setCustomTheme(e.target.value as EditorialCardTheme)}
                    aria-label="Color theme"
                    className="flex-1 min-w-0 px-2 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    {CAROUSEL_THEME_OPTIONS.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={customDay}
                    onChange={(e) => setCustomDay(e.target.value)}
                    aria-label="Posting day"
                    className="px-2 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    <option value="Tuesday">Tue</option>
                    <option value="Wednesday">Wed</option>
                    <option value="Thursday">Thu</option>
                    <option value="Friday">Fri</option>
                    <option value="Saturday">Sat</option>
                    <option value="Sunday">Sun</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input
                type="text"
                value={customFocus}
                onChange={(e) => setCustomFocus(e.target.value)}
                placeholder="Optional teaching angle (e.g., focus on latency math, intuitive analogy, architecture flow, or production pitfalls)..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
              />
              <button
                type="button"
                onClick={() => setShowSourcesPanel((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showSourcesPanel || sourceDocumentText.trim() || parsedReferenceUrls.length > 0
                    ? 'border-[#0071E3] dark:border-[#0A84FF] text-[#0071E3] dark:text-[#0A84FF] bg-[#0071E3]/5'
                    : 'border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Research Sources
                {(sourceDocumentText.trim() || parsedReferenceUrls.length > 0) && (
                  <span className="font-mono text-[11px] tabular-nums">
                    ({(sourceDocumentText.trim() ? 1 : 0) + parsedReferenceUrls.length})
                  </span>
                )}
                {showSourcesPanel ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="submit"
                disabled={!customTopic.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                Custom Step-by-Step Build
              </button>
            </div>
          </div>
        )}

        {/* Expandable Source Document & Reference URLs Panel */}
        {showSourcesPanel && (
          <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.07] grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <FileText className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                  Source Document / Paper / Notes (Optional)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer">
                    <Upload className="w-3 h-3" />
                    Upload .txt / .md
                    <input
                      type="file"
                      accept=".txt,.md,.markdown,.json,.csv"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                  {sourceDocumentText && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceDocumentText('');
                        setUploadedFileName(null);
                      }}
                      className="inline-flex items-center gap-0.5 text-[11px] text-[#6E6E73] hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <textarea
                value={sourceDocumentText}
                onChange={(e) => setSourceDocumentText(e.target.value)}
                rows={4}
                placeholder="Paste a research paper excerpt, engineering doc, blog post, or raw notes. The research pass will extract verified facts, numbers, architecture steps, and misconceptions..."
                className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
              />
              <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                {uploadedFileName ? `${uploadedFileName} · ` : ''}
                {sourceDocumentText.trim().length.toLocaleString()} chars attached
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <Link2 className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                  Reference URLs (Up to 3 · one per line)
                </label>
                {referenceUrlsText && (
                  <button
                    type="button"
                    onClick={() => setReferenceUrlsText('')}
                    className="inline-flex items-center gap-0.5 text-[11px] text-[#6E6E73] hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
              <textarea
                value={referenceUrlsText}
                onChange={(e) => setReferenceUrlsText(e.target.value)}
                rows={4}
                placeholder={`https://arxiv.org/abs/...\nhttps://anthropic.com/research/...\nhttps://platform.openai.com/docs/...`}
                className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
              />
              <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                {parsedReferenceUrls.length} / 3 valid URLs ready · applied to both custom topics and curriculum lessons below
              </p>
            </div>
          </div>
        )}
      </form>

      {/* Curriculum Stage Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] gap-0.5">
          {TRACK_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTrack(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTrack === tab.id
                  ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-[#6E6E73] dark:text-[#98989D] flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
          Post 2 deep-dive topics per week · Research dossier first, then craft {customSlideCount} slides one by one
        </span>
      </div>

      {/* 16-Week Progressive Curriculum Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleLessons.map((lesson) => {
          const isDone = completedSet.has(lesson.id);
          const tplMeta = CAROUSEL_TEMPLATE_OPTIONS.find((t) => t.id === lesson.recommendedTemplate);
          const thMeta = CAROUSEL_THEME_OPTIONS.find((t) => t.id === lesson.recommendedTheme);
          return (
            <article
              key={lesson.id}
              className={`bg-white dark:bg-[#16181D] border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                isDone
                  ? 'border-emerald-500/35 dark:border-emerald-500/30'
                  : 'border-black/[0.07] dark:border-white/[0.08] hover:border-black/[0.16] dark:hover:border-white/[0.18]'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#0071E3] dark:text-[#0A84FF] font-semibold tabular-nums">
                    WEEK {String(lesson.weekNumber).padStart(2, '0')} · {lesson.dayLabel.toUpperCase()} ·{' '}
                    {CONCEPT_TRACK_META[lesson.level].shortLabel.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleLessonComplete(lesson.id)}
                    className={`inline-flex items-center gap-1 font-sans text-[11px] font-semibold transition-colors cursor-pointer ${
                      isDone
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    {isDone ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Published
                      </>
                    ) : (
                      <>
                        <Circle className="w-3.5 h-3.5" />
                        Mark Done
                      </>
                    )}
                  </button>
                </div>

                <h3 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] leading-snug">
                  {lesson.title}
                </h3>

                <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                  {lesson.subtitle}
                </p>
              </div>

              <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate">
                  {thMeta && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                      style={{
                        background: `linear-gradient(135deg, ${thMeta.swatchBg} 50%, ${thMeta.swatchAccent} 50%)`,
                      }}
                    />
                  )}
                  <BookOpen className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">
                    {tplMeta?.label || 'Blueprint'} · {thMeta?.label || 'Obsidian'}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => handleLaunchLesson(lesson)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer whitespace-nowrap shrink-0"
                >
                  Research &amp; Build ({customSlideCount} Slides)
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default ConceptLabView;
