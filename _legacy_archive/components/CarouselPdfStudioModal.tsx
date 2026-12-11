import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CarouselDeckPlan,
  CarouselSlide,
  CarouselTemplateId,
  ConceptOutlineItem,
  ConceptResearchDossier,
  EditorialCardTheme,
  QueuedPost,
  UserSettings,
} from '../types';
import {
  draftCarouselCompanion,
  draftSingleCarouselSlide,
  planLinkedInCarousel,
  researchConceptDocument,
} from '../services/geminiService';
import {
  CAROUSEL_TEMPLATE_OPTIONS,
  CAROUSEL_THEME_OPTIONS,
  exportCarouselToMotionVideo,
  exportCarouselToPdf,
  renderCarouselSlideToCanvas,
} from '../utils/canvasStudio';
import {
  X,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Play,
  Square,
  Copy,
  Check,
  AlertTriangle,
  RefreshCw,
  Send,
  Plus,
  Trash2,
  FileText,
  Link2,
  Upload,
  Sparkles,
  ArrowRight,
  BookOpen,
  Wand2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export interface CarouselStudioSeed {
  title: string;
  source: string;
  url?: string;
  summary?: string;
  draftContent?: string;
  topic?: string;
  heroImage?: string;
  mode?: 'news' | 'concept';
  level?: string;
  episodeLabel?: string;
  slideCount?: number;
  initialTemplate?: CarouselTemplateId;
  initialTheme?: EditorialCardTheme;
  lessonId?: string;
  referenceUrls?: string[];
  sourceDocumentText?: string;
  workflowMode?: 'step_by_step' | 'quick';
}

interface CarouselPdfStudioModalProps {
  seed: CarouselStudioSeed | null;
  settings: UserSettings;
  onClose: () => void;
  onSaveCompanionToQueue: (post: QueuedPost, lessonId?: string) => void;
}

function countWords(text: string): number {
  return (text || '').trim().split(/\s+/).filter(Boolean).length;
}

function buildPendingSlideFromOutline(item: ConceptOutlineItem): CarouselSlide {
  return {
    slideNumber: item.slideNumber,
    role: item.role,
    kicker: item.kicker,
    headline: item.workingTitle,
    body: item.teachingGoal,
    bullets: [],
    status: 'pending',
  };
}

function buildPendingPreviewSlide(slide: CarouselSlide, outlineItem?: ConceptOutlineItem): CarouselSlide {
  return {
    slideNumber: slide.slideNumber,
    role: outlineItem?.role || slide.role,
    kicker: `${outlineItem?.kicker || slide.kicker} · BLUEPRINT`,
    headline: outlineItem?.workingTitle || slide.headline,
    body: outlineItem?.teachingGoal || slide.body || 'Blueprint ready. Click Craft Slide to write grounded copy.',
    bullets: ['Pending draft — inspect blueprint & click Craft Slide on the right'],
    status: 'pending',
  };
}

const ROLE_OPTIONS: { value: CarouselSlide['role']; label: string }[] = [
  { value: 'cover', label: 'Cover Slide' },
  { value: 'bottleneck', label: 'Intuition / Problem' },
  { value: 'mechanism', label: 'Architecture & Flow' },
  { value: 'benchmarks', label: 'Example & Metrics' },
  { value: 'tradeoffs', label: '2-Col Trade-Offs' },
  { value: 'checklist', label: 'Production Checklist' },
  { value: 'impact', label: 'Pitfalls & Impact' },
  { value: 'cta', label: 'Summary / CTA' },
];

const CarouselPdfStudioModal: React.FC<CarouselPdfStudioModalProps> = ({
  seed,
  settings,
  onClose,
  onSaveCompanionToQueue,
}) => {
  const isStepByStep = seed
    ? (seed.workflowMode ?? ((seed.mode || 'concept') === 'concept' ? 'step_by_step' : 'quick')) ===
      'step_by_step'
    : false;

  // Stepper & workflow state
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [targetSlideCount, setTargetSlideCount] = useState<number>(10);
  const [template, setTemplate] = useState<CarouselTemplateId>('blueprint_diagram');
  const [theme, setTheme] = useState<EditorialCardTheme>('obsidian');
  const [creatorName, setCreatorName] = useState(settings.creatorName || '');
  const [creatorHandle, setCreatorHandle] = useState(settings.creatorHandle || '');

  // Step 1: Sources & Research Dossier
  const [showResearchSources, setShowResearchSources] = useState(false);
  const [sourceDocumentText, setSourceDocumentText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [referenceUrlsText, setReferenceUrlsText] = useState('');
  const [dossier, setDossier] = useState<ConceptResearchDossier | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);

  // Step 2 & Quick Mode Deck State
  const [deck, setDeck] = useState<CarouselDeckPlan | null>(null);
  const [quickLoading, setQuickLoading] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const [slideInstruction, setSlideInstruction] = useState('');
  const [draftingSlideIdx, setDraftingSlideIdx] = useState<number | null>(null);
  const [isAutoBuilding, setIsAutoBuilding] = useState(false);
  const [autoBuildProgress, setAutoBuildProgress] = useState<{ current: number; total: number } | null>(null);

  // Step 3: Companion copy & Export
  const [companionLoading, setCompanionLoading] = useState(false);
  const [companionGeneratedOnce, setCompanionGeneratedOnce] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRafRef = useRef<number | null>(null);
  const autoBuildAbortRef = useRef(false);
  const sessionTokenRef = useRef(0);

  const parsedReferenceUrls = useMemo(
    () =>
      referenceUrlsText
        .split(/[\n,]+/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u))
        .slice(0, 3),
    [referenceUrlsText]
  );

  // Run Deep Research for Step 1
  const runResearch = async (
    targetSeed: CarouselStudioSeed,
    slideCountVal: number,
    urlsOverride?: string[],
    docOverride?: string
  ) => {
    const token = sessionTokenRef.current;
    setResearchLoading(true);
    setError(null);
    try {
      const result = await researchConceptDocument({
        title: targetSeed.title,
        level: targetSeed.level,
        episodeLabel: targetSeed.episodeLabel,
        focusPrompt: targetSeed.summary,
        slideCount: slideCountVal,
        referenceUrls: urlsOverride ?? parsedReferenceUrls,
        sourceDocumentText: (docOverride ?? sourceDocumentText).trim() || undefined,
        settings,
      });
      if (sessionTokenRef.current !== token) return;
      setDossier(result);
    } catch (err) {
      if (sessionTokenRef.current !== token) return;
      setError(err instanceof Error ? err.message : 'Unable to complete concept research.');
      setShowResearchSources(true);
    } finally {
      if (sessionTokenRef.current === token) {
        setResearchLoading(false);
      }
    }
  };

  // Quick single-shot loader (preserved for news mode / quick mode)
  const loadQuickDeck = async (target: CarouselStudioSeed, countOverride?: number) => {
    const token = sessionTokenRef.current;
    const desiredCount = countOverride ?? target.slideCount ?? (target.mode === 'news' ? 7 : 10);
    setQuickLoading(true);
    setError(null);
    setSlideIdx(0);
    setSavedNotice(false);
    try {
      const planned = await planLinkedInCarousel({
        title: target.title,
        source: target.source,
        url: target.url,
        summary: target.summary,
        draftContent: target.draftContent,
        mode: target.mode || 'news',
        level: target.level,
        episodeLabel: target.episodeLabel,
        slideCount: desiredCount,
        settings,
      });
      if (sessionTokenRef.current !== token) return;
      setDeck({
        ...planned,
        slides: planned.slides.map((s) => ({ ...s, status: 'drafted' })),
      });
    } catch (err) {
      if (sessionTokenRef.current !== token) return;
      setError(err instanceof Error ? err.message : 'Unable to generate carousel deck.');
    } finally {
      if (sessionTokenRef.current === token) {
        setQuickLoading(false);
      }
    }
  };

  // Initialize when seed opens or changes
  useEffect(() => {
    autoBuildAbortRef.current = true;
    sessionTokenRef.current += 1;

    if (!seed) {
      setDeck(null);
      setDossier(null);
      setIsAutoBuilding(false);
      setAutoBuildProgress(null);
      return;
    }

    autoBuildAbortRef.current = false;
    const initialCount = seed.slideCount ?? (seed.mode === 'news' ? 7 : 10);
    const useStepMode =
      (seed.workflowMode ?? ((seed.mode || 'concept') === 'concept' ? 'step_by_step' : 'quick')) ===
      'step_by_step';

    setTargetSlideCount(initialCount);
    setCreatorName(settings.creatorName || '');
    setCreatorHandle(settings.creatorHandle || '');
    if (seed.initialTemplate) setTemplate(seed.initialTemplate);
    if (seed.initialTheme) setTheme(seed.initialTheme);

    setError(null);
    setSavedNotice(false);
    setCopiedCaption(false);
    setSlideIdx(0);
    setSlideInstruction('');
    setDraftingSlideIdx(null);
    setIsAutoBuilding(false);
    setAutoBuildProgress(null);
    setCompanionGeneratedOnce(false);
    setIsPreviewPlaying(false);

    if (useStepMode) {
      const initialDoc = seed.sourceDocumentText || '';
      const initialUrls = seed.referenceUrls || (seed.url ? [seed.url] : []);
      setSourceDocumentText(initialDoc);
      setUploadedFileName(null);
      setReferenceUrlsText(initialUrls.join('\n'));
      setShowResearchSources(Boolean(initialDoc.trim() || initialUrls.length > 0));
      setStep(1);
      setDossier(null);
      setDeck(null);
      runResearch(seed, initialCount, initialUrls, initialDoc);
    } else {
      setStep(2);
      setDossier(null);
      loadQuickDeck(seed, initialCount);
    }

    return () => {
      autoBuildAbortRef.current = true;
    };
  }, [seed]);

  // Derived slide stats
  const draftedSlides = useMemo(
    () => (deck ? deck.slides.filter((s) => s.status !== 'pending') : []),
    [deck]
  );
  const pendingCount = deck ? deck.slides.length - draftedSlides.length : 0;

  const draftedDeckPlan: CarouselDeckPlan | null = useMemo(() => {
    if (!deck) return null;
    const readySlides = deck.slides
      .filter((s) => s.status !== 'pending')
      .map((s, i) => ({ ...s, slideNumber: i + 1 }));
    return {
      ...deck,
      slides: readySlides,
    };
  }, [deck]);

  // Render active slide on 4:5 canvas (when in Step 2 or Quick mode and not playing animation)
  useEffect(() => {
    if (!deck || !canvasRef.current || isPreviewPlaying) return;
    if (isStepByStep && step !== 2) return;
    const rawSlide = deck.slides[slideIdx];
    if (!rawSlide) return;

    const outlineMatch = dossier?.proposedOutline[slideIdx];
    const renderableSlide =
      rawSlide.status === 'pending'
        ? buildPendingPreviewSlide(rawSlide, outlineMatch)
        : rawSlide;

    renderCarouselSlideToCanvas(canvasRef.current, renderableSlide, {
      totalSlides: deck.slides.length,
      theme,
      template,
      sourceCitation: deck.sourceCitation,
      creatorName,
      creatorHandle,
      animProgress: 1,
    });
  }, [deck, dossier, slideIdx, step, isStepByStep, theme, template, creatorName, creatorHandle, isPreviewPlaying]);

  // Live kinetic motion preview loop across drafted slides
  useEffect(() => {
    if (!isPreviewPlaying || !draftedDeckPlan || !draftedDeckPlan.slides.length || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const slides = draftedDeckPlan.slides;
    const msPerSlide = 2400;
    let startTs: number | null = null;
    let lastRenderedNum = -1;

    const tick = (now: number) => {
      if (startTs === null) startTs = now;
      const elapsed = Math.max(0, now - startTs);
      const totalDuration = msPerSlide * slides.length;
      if (elapsed >= totalDuration) {
        setIsPreviewPlaying(false);
        return;
      }
      const currentIdx = Math.max(0, Math.min(slides.length - 1, Math.floor(elapsed / msPerSlide)));
      const slide = slides[currentIdx];
      if (!slide) {
        setIsPreviewPlaying(false);
        return;
      }
      const slideElapsed = Math.max(0, elapsed - currentIdx * msPerSlide);
      const progress = Math.max(0, Math.min(1, slideElapsed / (msPerSlide * 0.45)));

      if (currentIdx !== lastRenderedNum && deck) {
        lastRenderedNum = currentIdx;
        // Map back to deck slide index if possible
        const matchingIdx = deck.slides.findIndex((s) => s.headline === slide.headline && s.kicker === slide.kicker);
        if (matchingIdx >= 0) setSlideIdx(matchingIdx);
      }

      renderCarouselSlideToCanvas(canvas, slide, {
        totalSlides: slides.length,
        theme,
        template,
        sourceCitation: draftedDeckPlan.sourceCitation,
        creatorName,
        creatorHandle,
        animProgress: progress,
      });

      animRafRef.current = requestAnimationFrame(tick);
    };

    animRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
    };
  }, [isPreviewPlaying, draftedDeckPlan, deck, theme, template, creatorName, creatorHandle]);

  useEffect(() => {
    if (!seed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        autoBuildAbortRef.current = true;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seed, onClose]);

  if (!seed) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (content.trim()) {
        setSourceDocumentText(content.slice(0, 40000));
        setUploadedFileName(file.name);
        setShowResearchSources(true);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClose = () => {
    autoBuildAbortRef.current = true;
    onClose();
  };

  // Initialize pending slide slots from dossier outline
  const buildDeckSlotsFromDossier = (sourceDossier: ConceptResearchDossier): CarouselDeckPlan => {
    const sourceUrls = sourceDossier.groundedSources
      .map((g) => g.url)
      .filter((u): u is string => Boolean(u));
    const slides = sourceDossier.proposedOutline.map((item, idx) =>
      buildPendingSlideFromOutline({ ...item, slideNumber: idx + 1 })
    );
    return {
      documentTitle: sourceDossier.conceptTitle || seed.title,
      companionCaption: '',
      firstComment: sourceUrls.length > 0 ? `References: ${sourceUrls.join(' · ')}` : '',
      sourceCitation: seed.episodeLabel || seed.source || 'AI Concept Deep Dive',
      slides,
    };
  };

  // Craft or Refine ONE single slide at targetIndex
  const craftOneSlide = async (
    targetIndex: number,
    options?: {
      deckOverride?: CarouselDeckPlan;
      dossierOverride?: ConceptResearchDossier;
      instructionOverride?: string;
    }
  ): Promise<CarouselDeckPlan | null> => {
    const activeDossier = options?.dossierOverride || dossier;
    const activeDeck = options?.deckOverride || deck;
    if (!activeDossier || !activeDeck || !seed) return null;

    const outlineItem: ConceptOutlineItem = activeDossier.proposedOutline[targetIndex] || {
      slideNumber: targetIndex + 1,
      role: activeDeck.slides[targetIndex]?.role || 'mechanism',
      kicker: activeDeck.slides[targetIndex]?.kicker || `${String(targetIndex + 1).padStart(2, '0')} · DEEP DIVE`,
      workingTitle: activeDeck.slides[targetIndex]?.headline || `${seed.title} — Part ${targetIndex + 1}`,
      teachingGoal: activeDeck.slides[targetIndex]?.body || 'Explain this technical stage clearly.',
    };

    const previousSlides = activeDeck.slides
      .slice(0, targetIndex)
      .filter((s) => s.status !== 'pending')
      .map((s) => ({
        slideNumber: s.slideNumber,
        kicker: s.kicker,
        headline: s.headline,
      }));

    const token = sessionTokenRef.current;
    setDraftingSlideIdx(targetIndex);
    setError(null);

    try {
      const crafted = await draftSingleCarouselSlide({
        title: seed.title,
        level: seed.level,
        episodeLabel: seed.episodeLabel,
        dossier: activeDossier,
        outlineItem: { ...outlineItem, slideNumber: targetIndex + 1 },
        totalSlides: activeDeck.slides.length,
        previousSlides,
        feedbackInstruction:
          (options?.instructionOverride ?? slideInstruction).trim() || undefined,
        settings,
      });

      if (sessionTokenRef.current !== token) return null;

      let updatedDeck: CarouselDeckPlan | null = null;
      setDeck((prev) => {
        const base = prev || activeDeck;
        const nextSlides = base.slides.map((s, idx) =>
          idx === targetIndex ? { ...crafted, slideNumber: idx + 1, status: 'drafted' as const } : s
        );
        updatedDeck = { ...base, slides: nextSlides };
        return updatedDeck;
      });
      setSlideInstruction('');
      return updatedDeck || {
        ...activeDeck,
        slides: activeDeck.slides.map((s, idx) =>
          idx === targetIndex ? { ...crafted, slideNumber: idx + 1, status: 'drafted' as const } : s
        ),
      };
    } catch (err) {
      if (sessionTokenRef.current === token) {
        setError(err instanceof Error ? err.message : `Unable to craft Slide ${targetIndex + 1}.`);
      }
      return null;
    } finally {
      if (sessionTokenRef.current === token) {
        setDraftingSlideIdx(null);
      }
    }
  };

  // Start Step 2 One-by-One (creates pending slots and crafts Slide 1 immediately)
  const handleStartOneByOne = async () => {
    if (!dossier) return;
    const initialDeck = buildDeckSlotsFromDossier(dossier);
    setDeck(initialDeck);
    setSlideIdx(0);
    setStep(2);
    setSavedNotice(false);
    setCompanionGeneratedOnce(false);
    await craftOneSlide(0, { deckOverride: initialDeck, dossierOverride: dossier, instructionOverride: '' });
  };

  // Sequential Auto-Build across pending slides (still crafts one by one with continuity)
  const runSequentialAutoBuild = async (startingDeck?: CarouselDeckPlan, startFromZero = false) => {
    if (!dossier) return;
    const baseDeck = startingDeck || deck || buildDeckSlotsFromDossier(dossier);
    if (!startingDeck && !deck) {
      setDeck(baseDeck);
    }

    autoBuildAbortRef.current = false;
    setIsAutoBuilding(true);
    setStep(2);
    setError(null);

    const indicesToBuild = baseDeck.slides
      .map((s, idx) => (startFromZero || s.status === 'pending' ? idx : -1))
      .filter((idx) => idx >= 0);

    let rollingDeck = baseDeck;
    for (let k = 0; k < indicesToBuild.length; k++) {
      if (autoBuildAbortRef.current) break;
      const targetIdx = indicesToBuild[k];
      setSlideIdx(targetIdx);
      setAutoBuildProgress({ current: k + 1, total: indicesToBuild.length });
      const nextDeck = await craftOneSlide(targetIdx, {
        deckOverride: rollingDeck,
        dossierOverride: dossier,
        instructionOverride: '',
      });
      if (!nextDeck) break;
      rollingDeck = nextDeck;
    }

    setIsAutoBuilding(false);
    setAutoBuildProgress(null);
  };

  // Generate Step 3 Companion Post & First Comment from finished slides + dossier
  const handleDraftCompanion = async (deckOverride?: CarouselDeckPlan) => {
    const activeDeck = deckOverride || deck;
    if (!dossier || !activeDeck) return;
    const readySlides = activeDeck.slides
      .filter((s) => s.status !== 'pending')
      .map((s, i) => ({ ...s, slideNumber: i + 1 }));
    if (readySlides.length === 0) return;

    const token = sessionTokenRef.current;
    setCompanionLoading(true);
    setError(null);
    try {
      const comp = await draftCarouselCompanion({
        title: seed.title,
        episodeLabel: seed.episodeLabel,
        dossier,
        slides: readySlides,
        settings,
      });
      if (sessionTokenRef.current !== token) return;
      setDeck((prev) =>
        prev
          ? {
              ...prev,
              documentTitle: comp.documentTitle,
              companionCaption: comp.companionCaption,
              firstComment: comp.firstComment,
              sourceCitation: comp.sourceCitation,
            }
          : prev
      );
      setCompanionGeneratedOnce(true);
    } catch (err) {
      if (sessionTokenRef.current === token) {
        setError(err instanceof Error ? err.message : 'Unable to generate companion LinkedIn caption.');
      }
    } finally {
      if (sessionTokenRef.current === token) {
        setCompanionLoading(false);
      }
    }
  };

  const handleGoToStep3 = async () => {
    setIsPreviewPlaying(false);
    setStep(3);
    if (isStepByStep && !companionGeneratedOnce && draftedSlides.length > 0) {
      await handleDraftCompanion();
    }
  };

  // Outline editors (Step 1)
  const updateDossierField = <K extends keyof ConceptResearchDossier>(
    key: K,
    value: ConceptResearchDossier[K]
  ) => {
    setDossier((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateOutlineItem = (idx: number, patch: Partial<ConceptOutlineItem>) => {
    setDossier((prev) => {
      if (!prev) return prev;
      const nextOutline = prev.proposedOutline.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      );
      return { ...prev, proposedOutline: nextOutline };
    });
  };

  const handleAddOutlineSlide = () => {
    setDossier((prev) => {
      if (!prev || prev.proposedOutline.length >= 20) return prev;
      const insertAt = Math.max(1, prev.proposedOutline.length - 1);
      const newItem: ConceptOutlineItem = {
        slideNumber: insertAt + 1,
        role: 'mechanism',
        kicker: `${String(insertAt).padStart(2, '0')} · DEEP-DIVE LAYER`,
        workingTitle: 'Additional Architecture Breakdown',
        teachingGoal: 'Walk through the exact mechanics, step flow, or production constraint.',
      };
      const nextOutline = [
        ...prev.proposedOutline.slice(0, insertAt),
        newItem,
        ...prev.proposedOutline.slice(insertAt),
      ].map((item, i) => ({ ...item, slideNumber: i + 1 }));
      setTargetSlideCount(nextOutline.length);
      return { ...prev, proposedOutline: nextOutline };
    });
  };

  const handleRemoveOutlineSlide = (idx: number) => {
    setDossier((prev) => {
      if (!prev || prev.proposedOutline.length <= 5) return prev;
      const nextOutline = prev.proposedOutline
        .filter((_, i) => i !== idx)
        .map((item, i) => ({ ...item, slideNumber: i + 1 }));
      setTargetSlideCount(nextOutline.length);
      return { ...prev, proposedOutline: nextOutline };
    });
  };

  // Active slide helpers (Step 2)
  const activeSlide: CarouselSlide | undefined = deck?.slides[slideIdx];
  const activeOutlineItem: ConceptOutlineItem | undefined = dossier?.proposedOutline[slideIdx];
  const isActivePending = activeSlide?.status === 'pending';

  const renumberSlides = (slides: CarouselSlide[]): CarouselSlide[] =>
    slides.map((s, i) => ({ ...s, slideNumber: i + 1 }));

  const updateActiveSlide = (patch: Partial<CarouselSlide>) => {
    if (!deck) return;
    setDeck({
      ...deck,
      slides: deck.slides.map((s, idx) => (idx === slideIdx ? { ...s, ...patch } : s)),
    });
  };

  const handleAddSlideAfterCurrent = () => {
    if (!deck || deck.slides.length >= 20) return;
    setIsPreviewPlaying(false);
    const insertAt = Math.min(deck.slides.length, slideIdx + 1);
    const newOutline: ConceptOutlineItem = {
      slideNumber: insertAt + 1,
      role: 'mechanism',
      kicker: `${String(insertAt).padStart(2, '0')} · DEEP-DIVE INSIGHT`,
      workingTitle: 'Additional Architectural Detail',
      teachingGoal: 'Explain the concrete mechanism, step-by-step data flow, or production rule of thumb.',
    };
    const newSlide: CarouselSlide = isStepByStep
      ? buildPendingSlideFromOutline(newOutline)
      : {
          slideNumber: insertAt + 1,
          role: 'mechanism',
          kicker: newOutline.kicker,
          headline: newOutline.workingTitle,
          body: newOutline.teachingGoal,
          bullets: ['Key technical point 1', 'Key technical point 2'],
          diagramNodes: ['Input', 'Transform', 'Output'],
          status: 'drafted',
        };

    const nextSlides = renumberSlides([
      ...deck.slides.slice(0, insertAt),
      newSlide,
      ...deck.slides.slice(insertAt),
    ]);
    setDeck({ ...deck, slides: nextSlides });

    if (dossier) {
      const nextOutline = [
        ...dossier.proposedOutline.slice(0, insertAt),
        newOutline,
        ...dossier.proposedOutline.slice(insertAt),
      ].map((o, i) => ({ ...o, slideNumber: i + 1 }));
      setDossier({ ...dossier, proposedOutline: nextOutline });
    }
    setSlideIdx(insertAt);
  };

  const handleDuplicateCurrentSlide = () => {
    if (!deck || !activeSlide || deck.slides.length >= 20) return;
    setIsPreviewPlaying(false);
    const insertAt = slideIdx + 1;
    const copy: CarouselSlide = {
      ...activeSlide,
      headline: `${activeSlide.headline} (Part 2)`.slice(0, 120),
    };
    const nextSlides = renumberSlides([
      ...deck.slides.slice(0, insertAt),
      copy,
      ...deck.slides.slice(insertAt),
    ]);
    setDeck({ ...deck, slides: nextSlides });
    if (dossier) {
      const refOutline = dossier.proposedOutline[slideIdx] || {
        slideNumber: insertAt + 1,
        role: activeSlide.role,
        kicker: activeSlide.kicker,
        workingTitle: copy.headline,
        teachingGoal: activeSlide.body,
      };
      const nextOutline = [
        ...dossier.proposedOutline.slice(0, insertAt),
        { ...refOutline, workingTitle: copy.headline },
        ...dossier.proposedOutline.slice(insertAt),
      ].map((o, i) => ({ ...o, slideNumber: i + 1 }));
      setDossier({ ...dossier, proposedOutline: nextOutline });
    }
    setSlideIdx(insertAt);
  };

  const handleDeleteCurrentSlide = () => {
    if (!deck || deck.slides.length <= 3) return;
    setIsPreviewPlaying(false);
    const nextSlides = renumberSlides(deck.slides.filter((_, idx) => idx !== slideIdx));
    setDeck({ ...deck, slides: nextSlides });
    if (dossier) {
      const nextOutline = dossier.proposedOutline
        .filter((_, idx) => idx !== slideIdx)
        .map((o, i) => ({ ...o, slideNumber: i + 1 }));
      setDossier({ ...dossier, proposedOutline: nextOutline });
    }
    setSlideIdx((prev) => Math.max(0, Math.min(nextSlides.length - 1, prev)));
  };

  // Exports (use only drafted slides)
  const handleDownloadPdf = () => {
    if (!draftedDeckPlan || draftedDeckPlan.slides.length === 0) return;
    exportCarouselToPdf(draftedDeckPlan, {
      theme,
      template,
      creatorName,
      creatorHandle,
    });
  };

  const handleExportMotionVideo = async () => {
    if (!draftedDeckPlan || draftedDeckPlan.slides.length === 0) return;
    setIsPreviewPlaying(false);
    setExportingVideo(true);
    setVideoProgress(0);
    setError(null);
    try {
      await exportCarouselToMotionVideo(draftedDeckPlan, {
        theme,
        template,
        creatorName,
        creatorHandle,
        secondsPerSlide: 2.5,
        onProgress: setVideoProgress,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to render motion video.');
    } finally {
      setExportingVideo(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!deck) return;
    try {
      await navigator.clipboard.writeText(deck.companionCaption);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveToQueue = () => {
    if (!draftedDeckPlan || draftedDeckPlan.slides.length === 0 || !seed) return;
    const now = Date.now();
    onSaveCompanionToQueue(
      {
        id: `carousel_${now}_${Math.random().toString(36).slice(2, 7)}`,
        articleTitle: seed.title,
        articleUrl: seed.url || '',
        source: seed.episodeLabel || seed.source,
        contentType: 'article',
        platform: 'linkedin',
        version:
          seed.mode === 'concept'
            ? `AI Deep-Dive Carousel (${draftedDeckPlan.slides.length} Slides)`
            : `${draftedDeckPlan.slides.length}-Slide PDF Carousel`,
        content: draftedDeckPlan.companionCaption,
        firstComment: draftedDeckPlan.firstComment,
        carouselDocumentTitle: draftedDeckPlan.documentTitle,
        status: 'approved',
        createdAt: now,
        updatedAt: now,
        engagementScore: 95,
        readabilityScore: 96,
        optimizationScore: 97,
        heroImage: seed.heroImage,
        topic: seed.topic || (seed.mode === 'concept' ? 'Weekend Concept Lab' : undefined),
      },
      seed.lessonId
    );
    setSavedNotice(true);
  };

  const activeWordCount = activeSlide
    ? countWords(
        [
          activeSlide.headline,
          activeSlide.body,
          ...(activeSlide.bullets || []),
          ...(activeSlide.leftColumnItems || []),
          ...(activeSlide.rightColumnItems || []),
        ].join(' ')
      )
    : 0;

  const canEnterStep2 = Boolean(dossier);
  const canEnterStep3 = draftedSlides.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="LinkedIn Carousel PDF and Motion Video Studio"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-6xl max-h-[92vh] bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar with 3-Step Stepper */}
        <header className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
              {seed.title}
            </h2>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] truncate">
              {isStepByStep
                ? 'Research-First Studio · 1080×1350px (4:5) · 5 Templates · 6 Themes'
                : 'Quick Carousel Studio · 1080×1350px (4:5) · Native PDF + Motion Video'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isStepByStep ? (
              <div className="inline-flex items-center p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.09] gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPreviewPlaying(false);
                    setStep(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    step === 1
                      ? 'bg-white dark:bg-[#1C1F26] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  1. Research &amp; Outline
                </button>
                <button
                  type="button"
                  disabled={!canEnterStep2}
                  onClick={() => {
                    if (!dossier) return;
                    if (!deck) setDeck(buildDeckSlotsFromDossier(dossier));
                    setStep(2);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    step === 2
                      ? 'bg-white dark:bg-[#1C1F26] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  2. Build Slides{deck ? ` (${draftedSlides.length}/${deck.slides.length})` : ''}
                </button>
                <button
                  type="button"
                  disabled={!canEnterStep3}
                  onClick={handleGoToStep3}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    step === 3
                      ? 'bg-white dark:bg-[#1C1F26] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  3. Companion &amp; Export
                </button>
              </div>
            ) : (
              <>
                <div className="inline-flex items-center gap-1 bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] rounded-lg px-2 py-1">
                  <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                    Slides:
                  </span>
                  <select
                    value={targetSlideCount}
                    onChange={(e) => {
                      const nextCount = Number(e.target.value);
                      setTargetSlideCount(nextCount);
                      loadQuickDeck(seed, nextCount);
                    }}
                    disabled={quickLoading}
                    aria-label="Target slide count"
                    className="bg-transparent text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none cursor-pointer"
                  >
                    <option value={6}>6 Slides</option>
                    <option value={8}>8 Slides</option>
                    <option value={10}>10 Slides</option>
                    <option value={12}>12 Slides</option>
                    <option value={15}>15 Slides</option>
                  </select>
                </div>
                {deck && (
                  <button
                    type="button"
                    onClick={() => loadQuickDeck(seed, targetSlideCount)}
                    disabled={quickLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${quickLoading ? 'animate-spin' : ''}`} />
                    Re-Draft
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
              aria-label="Close carousel studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Modal Main Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* ================= STEP 1: DEEP RESEARCH & OUTLINE ================= */}
          {isStepByStep && step === 1 && (
            <div className="space-y-6">
              {/* Source Attachments & Slide Depth Controls */}
              <div className="pb-4 border-b border-black/[0.06] dark:border-white/[0.07] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                    <BookOpen className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
                    <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Phase 1: Deep Research &amp; Outline
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {dossier
                        ? `Grounded across ${dossier.groundedSources.length || 1} source${dossier.groundedSources.length === 1 ? '' : 's'} · ${dossier.proposedOutline.length} slides planned`
                        : 'Attach docs/URLs or inspect first-principles technical dossier'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1 bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] rounded-lg px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                        Depth:
                      </span>
                      <select
                        value={targetSlideCount}
                        onChange={(e) => setTargetSlideCount(Number(e.target.value))}
                        disabled={researchLoading}
                        aria-label="Research target slide count"
                        className="bg-transparent text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none cursor-pointer"
                      >
                        <option value={6}>6 Slides</option>
                        <option value={8}>8 Slides</option>
                        <option value={10}>10 Slides</option>
                        <option value={12}>12 Slides</option>
                        <option value={15}>15 Slides</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowResearchSources((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                      Sources ({(sourceDocumentText.trim() ? 1 : 0) + parsedReferenceUrls.length})
                      {showResearchSources ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => runResearch(seed, targetSlideCount)}
                      disabled={researchLoading}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${researchLoading ? 'animate-spin' : ''}`} />
                      {dossier ? 'Re-Research Sources' : 'Run Research'}
                    </button>
                  </div>
                </div>

                {showResearchSources && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          <FileText className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                          Source Document / Paper / Notes
                        </label>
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
                      </div>
                      <textarea
                        value={sourceDocumentText}
                        onChange={(e) => setSourceDocumentText(e.target.value)}
                        rows={3}
                        placeholder="Paste technical documentation, blog excerpts, or notes here, then click Re-Research Sources..."
                        className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
                      />
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        {uploadedFileName ? `${uploadedFileName} · ` : ''}
                        {sourceDocumentText.trim().length.toLocaleString()} chars
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        <Link2 className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                        Reference URLs (Up to 3 · one per line)
                      </label>
                      <textarea
                        value={referenceUrlsText}
                        onChange={(e) => setReferenceUrlsText(e.target.value)}
                        rows={3}
                        placeholder="https://arxiv.org/abs/..."
                        className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
                      />
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        {parsedReferenceUrls.length} / 3 URLs attached
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {researchLoading ? (
                <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-7 h-7 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                  <p className="font-display text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Researching sources &amp; building technical dossier...
                  </p>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] max-w-md">
                    Extracting verified mechanics, numbers, architecture stages, production trade-offs, and planning a non-overlapping {targetSlideCount}-slide outline before crafting slides.
                  </p>
                </div>
              ) : error && !dossier ? (
                <div className="p-5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {error}
                  </span>
                  <button
                    type="button"
                    onClick={() => runResearch(seed, targetSlideCount)}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer shrink-0"
                  >
                    Retry Research
                  </button>
                </div>
              ) : dossier ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Left: Editable Research Dossier */}
                  <div className="lg:col-span-6 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Extracted Research Dossier
                      </h3>
                      <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        {dossier.groundedSources.length > 0
                          ? dossier.groundedSources
                              .map((g) => `${g.label} (${g.charsExtracted.toLocaleString()}c)`)
                              .join(' · ')
                          : 'First-principles synthesis'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          Executive Thesis
                        </label>
                        <textarea
                          value={dossier.executiveThesis}
                          onChange={(e) => updateDossierField('executiveThesis', e.target.value)}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          Intuition &amp; Mental Model Analogy
                        </label>
                        <textarea
                          value={dossier.intuitionAnalogy}
                          onChange={(e) => updateDossierField('intuitionAnalogy', e.target.value)}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          Architecture Pipeline Stages (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={dossier.mechanismPipeline.join(', ')}
                          onChange={(e) =>
                            updateDossierField(
                              'mechanismPipeline',
                              e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean)
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          Verified Facts, Math &amp; Numbers (one per line)
                        </label>
                        <textarea
                          value={dossier.keyFactsAndNumbers.join('\n')}
                          onChange={(e) =>
                            updateDossierField(
                              'keyFactsAndNumbers',
                              e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)
                            )
                          }
                          rows={4}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                            Where It Shines (Pros)
                          </label>
                          <textarea
                            value={dossier.tradeoffs.pros.join('\n')}
                            onChange={(e) =>
                              updateDossierField('tradeoffs', {
                                ...dossier.tradeoffs,
                                pros: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                              })
                            }
                            rows={3}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400 mb-1">
                            Failure Modes &amp; Costs (Cons)
                          </label>
                          <textarea
                            value={dossier.tradeoffs.cons.join('\n')}
                            onChange={(e) =>
                              updateDossierField('tradeoffs', {
                                ...dossier.tradeoffs,
                                cons: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                              })
                            }
                            rows={3}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Production Patterns
                          </label>
                          <textarea
                            value={dossier.productionPatterns.join('\n')}
                            onChange={(e) =>
                              updateDossierField(
                                'productionPatterns',
                                e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)
                              )
                            }
                            rows={3}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Common Misconceptions
                          </label>
                          <textarea
                            value={dossier.commonMisconceptions.join('\n')}
                            onChange={(e) =>
                              updateDossierField(
                                'commonMisconceptions',
                                e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)
                              )
                            }
                            rows={3}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Editable Slide-by-Slide Teaching Outline */}
                  <div className="lg:col-span-6 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          Slide-by-Slide Blueprint ({dossier.proposedOutline.length} Slides)
                        </h3>
                        <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                          Tune the narrative order before drafting slides one by one
                        </p>
                      </div>
                      {dossier.proposedOutline.length < 20 && (
                        <button
                          type="button"
                          onClick={handleAddOutlineSlide}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:border-[#0071E3] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Slide
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07] border border-black/[0.07] dark:border-white/[0.08] rounded-xl bg-[#F5F5F7]/60 dark:bg-[#0B0C10] max-h-[470px] overflow-y-auto">
                      {dossier.proposedOutline.map((item, idx) => (
                        <div key={`${item.slideNumber}-${idx}`} className="p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="font-mono text-xs font-bold text-[#0071E3] dark:text-[#0A84FF] tabular-nums shrink-0">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <select
                                value={item.role}
                                onChange={(e) =>
                                  updateOutlineItem(idx, { role: e.target.value as CarouselSlide['role'] })
                                }
                                aria-label={`Slide ${idx + 1} role`}
                                className="px-2 py-1 rounded-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                              >
                                {ROLE_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={item.kicker}
                                onChange={(e) => updateOutlineItem(idx, { kicker: e.target.value })}
                                aria-label={`Slide ${idx + 1} kicker`}
                                className="flex-1 min-w-0 px-2 py-1 rounded-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D]"
                              />
                            </div>
                            {dossier.proposedOutline.length > 5 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOutlineSlide(idx)}
                                className="p-1 rounded-md text-[#6E6E73] hover:text-red-600 cursor-pointer"
                                aria-label={`Remove slide ${idx + 1}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <input
                            type="text"
                            value={item.workingTitle}
                            onChange={(e) => updateOutlineItem(idx, { workingTitle: e.target.value })}
                            placeholder="Working slide headline..."
                            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                          <input
                            type="text"
                            value={item.teachingGoal}
                            onChange={(e) => updateOutlineItem(idx, { teachingGoal: e.target.value })}
                            placeholder="Teaching goal for this slide..."
                            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] text-[#6E6E73] dark:text-[#98989D]"
                          />
                        </div>
                      ))}
                    </div>

                    {error && (
                      <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {error}
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* ================= STEP 2 (OR QUICK MODE): SLIDE STUDIO ================= */}
          {((isStepByStep && step === 2) || !isStepByStep) && (
            <>
              {quickLoading ? (
                <div className="py-24 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-7 h-7 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                  <p className="font-display text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Structuring your {targetSlideCount}-slide technical carousel...
                  </p>
                </div>
              ) : error && !deck ? (
                <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {error}
                  </span>
                  <button
                    type="button"
                    onClick={() => loadQuickDeck(seed)}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : deck && activeSlide ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* LEFT: Live 4:5 Studio Canvas + Templates + Themes */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="flex items-center justify-between max-w-[380px] mx-auto text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                      <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Slide {String(slideIdx + 1).padStart(2, '0')} Canvas (4:5)
                      </span>
                      <span>
                        {isActivePending ? 'Blueprint Preview · Pending Draft' : 'Crafted & Ready'}
                      </span>
                    </div>

                    <div className="rounded-2xl overflow-hidden border border-black/[0.1] dark:border-white/[0.12] bg-[#0B0D12] shadow-lg max-w-[380px] mx-auto relative">
                      <canvas
                        ref={canvasRef}
                        className={`w-full h-auto block transition-opacity ${
                          isActivePending ? 'opacity-80' : 'opacity-100'
                        }`}
                        aria-label={`Slide ${slideIdx + 1} preview`}
                      />
                    </div>

                    {/* Slide Stepper + Kinetic Motion Preview */}
                    <div className="flex items-center justify-between gap-2 max-w-[380px] mx-auto">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsPreviewPlaying(false);
                            setSlideIdx((i) => Math.max(0, i - 1));
                          }}
                          disabled={slideIdx === 0}
                          className="p-2 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] disabled:opacity-35 cursor-pointer"
                          aria-label="Previous slide"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="font-mono text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] px-2 tabular-nums">
                          {String(slideIdx + 1).padStart(2, '0')} / {String(deck.slides.length).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsPreviewPlaying(false);
                            setSlideIdx((i) => Math.min(deck.slides.length - 1, i + 1));
                          }}
                          disabled={slideIdx === deck.slides.length - 1}
                          className="p-2 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] disabled:opacity-35 cursor-pointer"
                          aria-label="Next slide"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={draftedSlides.length === 0}
                        onClick={() => setIsPreviewPlaying((p) => !p)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.1] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#0B0C10] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer disabled:opacity-40"
                      >
                        {isPreviewPlaying ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            Stop Preview
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current text-[#0071E3] dark:text-[#0A84FF]" />
                            Play Motion ({draftedSlides.length})
                          </>
                        )}
                      </button>
                    </div>

                    {/* Slide Quick Strip with Drafted vs Pending indicator */}
                    <div className="flex flex-wrap gap-1.5 max-w-[380px] mx-auto">
                      {deck.slides.map((s, idx) => {
                        const drafted = s.status !== 'pending';
                        const isCurrent = idx === slideIdx;
                        const isCraftingThis = draftingSlideIdx === idx;
                        return (
                          <button
                            key={`${s.slideNumber}-${idx}`}
                            type="button"
                            onClick={() => {
                              setIsPreviewPlaying(false);
                              setSlideIdx(idx);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-semibold transition-colors cursor-pointer tabular-nums border ${
                              isCurrent
                                ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white border-transparent'
                                : drafted
                                  ? 'bg-[#F5F5F7] dark:bg-[#0B0C10] text-[#1D1D1F] dark:text-[#F5F5F7] border-emerald-500/40'
                                  : 'bg-transparent text-[#86868B] border-dashed border-black/[0.18] dark:border-white/[0.18] hover:text-[#1D1D1F] dark:hover:text-white'
                            }`}
                            title={drafted ? `Slide ${idx + 1} (Drafted)` : `Slide ${idx + 1} (Pending)`}
                          >
                            {isCraftingThis ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : drafted && !isCurrent ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            ) : null}
                            {String(idx + 1).padStart(2, '0')}
                          </button>
                        );
                      })}
                      {deck.slides.length < 20 && (
                        <button
                          type="button"
                          onClick={handleAddSlideAfterCurrent}
                          className="px-2.5 py-1.5 rounded-lg font-sans text-[11px] font-semibold border border-dashed border-[#0071E3]/50 text-[#0071E3] dark:text-[#0A84FF] hover:bg-[#0071E3]/10 transition-colors cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Slide
                        </button>
                      )}
                    </div>

                    {/* 5 Templates + 6 Themes + Branding */}
                    <div className="max-w-[380px] mx-auto pt-2.5 border-t border-black/[0.06] dark:border-white/[0.07] space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            Presentation Template
                          </span>
                          <span className="text-[#6E6E73] dark:text-[#98989D]">
                            {CAROUSEL_TEMPLATE_OPTIONS.find((t) => t.id === template)?.shortDesc}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {CAROUSEL_TEMPLATE_OPTIONS.map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => setTemplate(tpl.id)}
                              className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                                template === tpl.id
                                  ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                                  : 'bg-[#F5F5F7] dark:bg-[#0B0C10] text-[#424245] dark:text-[#AEAEB2] border-black/[0.07] dark:border-white/[0.09] hover:border-[#0071E3]'
                              }`}
                            >
                              {tpl.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          Color Palette (6 Curated Themes)
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {CAROUSEL_THEME_OPTIONS.map((th) => (
                            <button
                              key={th.id}
                              type="button"
                              onClick={() => setTheme(th.id)}
                              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                                theme === th.id
                                  ? 'border-[#0071E3] dark:border-[#0A84FF] text-[#0071E3] dark:text-[#0A84FF] bg-[#0071E3]/10'
                                  : 'bg-[#F5F5F7] dark:bg-[#0B0C10] text-[#6E6E73] dark:text-[#98989D] border-black/[0.07] dark:border-white/[0.09]'
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-full shrink-0 border border-black/20"
                                style={{
                                  background: `linear-gradient(135deg, ${th.swatchBg} 50%, ${th.swatchAccent} 50%)`,
                                }}
                              />
                              <span className="truncate">{th.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={creatorName}
                          onChange={(e) => setCreatorName(e.target.value)}
                          placeholder="Footer Name"
                          className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                        />
                        <input
                          type="text"
                          value={creatorHandle}
                          onChange={(e) => setCreatorHandle(e.target.value)}
                          placeholder="@handle"
                          className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* RIGHT: One-by-One Slide Workbench */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* Step 2 Sequential Progress Header */}
                    {isStepByStep && (
                      <div className="pb-3 border-b border-black/[0.06] dark:border-white/[0.07] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            Drafted {draftedSlides.length} of {deck.slides.length} slides
                            {autoBuildProgress &&
                              ` · Crafting ${autoBuildProgress.current}/${autoBuildProgress.total}...`}
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            {isAutoBuilding ? (
                              <button
                                type="button"
                                onClick={() => {
                                  autoBuildAbortRef.current = true;
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/50 text-amber-700 dark:text-amber-400 text-xs font-semibold cursor-pointer"
                              >
                                <Square className="w-3 h-3 fill-current" />
                                Stop Sequential Build
                              </button>
                            ) : (
                              pendingCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => runSequentialAutoBuild()}
                                  disabled={draftingSlideIdx !== null}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.1] dark:border-white/[0.12] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-45"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                                  Draft Remaining ({pendingCount}) One-by-One
                                </button>
                              )
                            )}

                            <button
                              type="button"
                              disabled={draftedSlides.length === 0}
                              onClick={handleGoToStep3}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40"
                            >
                              Companion &amp; Export
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full bg-[#0071E3] dark:bg-[#0A84FF] transition-all duration-300"
                            style={{
                              width: `${Math.round((draftedSlides.length / deck.slides.length) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* PENDING SLIDE VIEW (Step-by-Step Blueprint + Craft Slide N Button) */}
                    {isStepByStep && isActivePending ? (
                      <div className="p-5 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.08] space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF]">
                              SLIDE {String(slideIdx + 1).padStart(2, '0')} BLUEPRINT · READY TO CRAFT
                            </span>
                            <h3 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5">
                              {activeOutlineItem?.workingTitle || activeSlide.headline}
                            </h3>
                          </div>
                          {deck.slides.length > 3 && (
                            <button
                              type="button"
                              onClick={handleDeleteCurrentSlide}
                              className="p-1.5 rounded-lg text-[#6E6E73] hover:text-red-600 cursor-pointer"
                              title="Delete slide slot"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Slide Layout Role
                            </label>
                            <select
                              value={activeOutlineItem?.role || activeSlide.role}
                              onChange={(e) => {
                                const role = e.target.value as CarouselSlide['role'];
                                if (activeOutlineItem) updateOutlineItem(slideIdx, { role });
                                updateActiveSlide({ role });
                              }}
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                            >
                              {ROLE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Kicker Label
                            </label>
                            <input
                              type="text"
                              value={activeOutlineItem?.kicker ?? activeSlide.kicker}
                              onChange={(e) => {
                                if (activeOutlineItem) updateOutlineItem(slideIdx, { kicker: e.target.value });
                                updateActiveSlide({ kicker: e.target.value });
                              }}
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Working Title
                          </label>
                          <input
                            type="text"
                            value={activeOutlineItem?.workingTitle ?? activeSlide.headline}
                            onChange={(e) => {
                              if (activeOutlineItem) updateOutlineItem(slideIdx, { workingTitle: e.target.value });
                              updateActiveSlide({ headline: e.target.value });
                            }}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Teaching Goal (from Research Dossier)
                          </label>
                          <textarea
                            value={activeOutlineItem?.teachingGoal ?? activeSlide.body}
                            onChange={(e) => {
                              if (activeOutlineItem) updateOutlineItem(slideIdx, { teachingGoal: e.target.value });
                              updateActiveSlide({ body: e.target.value });
                            }}
                            rows={2}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Custom Direction for Slide {slideIdx + 1} (Optional)
                          </label>
                          <input
                            type="text"
                            value={slideInstruction}
                            onChange={(e) => setSlideInstruction(e.target.value)}
                            placeholder="e.g., simplify analogy for product engineers, or include a 4-node architecture flow..."
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() => craftOneSlide(slideIdx)}
                            disabled={draftingSlideIdx !== null || isAutoBuilding}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {draftingSlideIdx === slideIdx ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Crafting Slide {slideIdx + 1}...
                              </>
                            ) : (
                              <>
                                <Wand2 className="w-3.5 h-3.5" />
                                Craft Slide {slideIdx + 1}
                              </>
                            )}
                          </button>

                          {slideIdx < deck.slides.length - 1 && (
                            <button
                              type="button"
                              onClick={() => setSlideIdx((i) => Math.min(deck.slides.length - 1, i + 1))}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                            >
                              Skip to Slide {slideIdx + 2}
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      /* DRAFTED SLIDE EDITOR + AI REFINE BAR */
                      <div className="p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.08] space-y-3">
                        {/* AI Refine / Rewrite Current Slide (in Step-by-Step mode) */}
                        {isStepByStep && dossier && (
                          <div className="pb-3 border-b border-black/[0.07] dark:border-white/[0.08] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={slideInstruction}
                              onChange={(e) => setSlideInstruction(e.target.value)}
                              placeholder={`Instruct AI how to refine Slide ${slideIdx + 1} (e.g. sharper headline, add latency numbers, 4-step flow)...`}
                              className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                            <button
                              type="button"
                              onClick={() => craftOneSlide(slideIdx)}
                              disabled={draftingSlideIdx !== null || isAutoBuilding}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              {draftingSlideIdx === slideIdx ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Refining...
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  Refine Slide {slideIdx + 1}
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                              Slide {activeSlide.slideNumber} of {deck.slides.length}
                            </span>
                            <select
                              value={activeSlide.role}
                              onChange={(e) =>
                                updateActiveSlide({ role: e.target.value as CarouselSlide['role'] })
                              }
                              aria-label="Slide layout role"
                              className="px-2 py-1 rounded-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF]"
                            >
                              {ROLE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums mr-1">
                              {activeWordCount} words
                            </span>
                            <button
                              type="button"
                              onClick={handleAddSlideAfterCurrent}
                              disabled={deck.slides.length >= 20}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-40"
                            >
                              <Plus className="w-3 h-3 text-[#0071E3] dark:text-[#0A84FF]" />
                              Add
                            </button>
                            <button
                              type="button"
                              onClick={handleDuplicateCurrentSlide}
                              disabled={deck.slides.length >= 20}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-40"
                            >
                              <Copy className="w-3 h-3" />
                              Dup
                            </button>
                            {deck.slides.length > 3 && (
                              <button
                                type="button"
                                onClick={handleDeleteCurrentSlide}
                                className="p-1 rounded-md text-[#6E6E73] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                                aria-label="Delete this slide"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Kicker Label
                            </label>
                            <input
                              type="text"
                              value={activeSlide.kicker}
                              onChange={(e) => updateActiveSlide({ kicker: e.target.value })}
                              className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                              Standout Metric / Tag (Optional)
                            </label>
                            <input
                              type="text"
                              value={activeSlide.statValue || ''}
                              onChange={(e) => updateActiveSlide({ statValue: e.target.value })}
                              placeholder="e.g., 2.4x faster inference"
                              className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                            Slide Headline
                          </label>
                          <input
                            type="text"
                            value={activeSlide.headline}
                            onChange={(e) => updateActiveSlide({ headline: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                        </div>

                        {activeSlide.role !== 'tradeoffs' ? (
                          <>
                            <div>
                              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                                Supporting Text
                              </label>
                              <textarea
                                value={activeSlide.body}
                                onChange={(e) => updateActiveSlide({ body: e.target.value })}
                                rows={2}
                                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-none"
                              />
                            </div>

                            {activeSlide.role !== 'cover' && activeSlide.role !== 'cta' && (
                              <>
                                <div>
                                  <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                                    Bullet Points (one per line, max 4)
                                  </label>
                                  <textarea
                                    value={(activeSlide.bullets || []).join('\n')}
                                    onChange={(e) =>
                                      updateActiveSlide({
                                        bullets: e.target.value
                                          .split('\n')
                                          .map((l) => l.trim())
                                          .filter(Boolean)
                                          .slice(0, 4),
                                      })
                                    }
                                    rows={3}
                                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-none"
                                  />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                                      Flow Diagram Nodes (comma-separated, 2–4)
                                    </label>
                                    <input
                                      type="text"
                                      value={(activeSlide.diagramNodes || []).join(', ')}
                                      onChange={(e) =>
                                        updateActiveSlide({
                                          diagramNodes: e.target.value
                                            .split(',')
                                            .map((s) => s.trim())
                                            .filter(Boolean)
                                            .slice(0, 4),
                                        })
                                      }
                                      placeholder="e.g., Input, Tokenizer, Attention"
                                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                                      Mental Model Callout (Optional)
                                    </label>
                                    <input
                                      type="text"
                                      value={activeSlide.calloutNote || ''}
                                      onChange={(e) => updateActiveSlide({ calloutNote: e.target.value })}
                                      placeholder="1-line rule of thumb..."
                                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                                    />
                                  </div>
                                </div>
                              </>
                            )}
                          </>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mb-1">
                                {activeSlide.leftColumnTitle || 'Where It Wins'} (one per line)
                              </label>
                              <textarea
                                value={(activeSlide.leftColumnItems || []).join('\n')}
                                onChange={(e) =>
                                  updateActiveSlide({
                                    leftColumnItems: e.target.value
                                      .split('\n')
                                      .map((l) => l.trim())
                                      .filter(Boolean)
                                      .slice(0, 4),
                                  })
                                }
                                rows={3}
                                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-amber-700 dark:text-amber-400 mb-1">
                                {activeSlide.rightColumnTitle || 'Watch-Outs'} (one per line)
                              </label>
                              <textarea
                                value={(activeSlide.rightColumnItems || []).join('\n')}
                                onChange={(e) =>
                                  updateActiveSlide({
                                    rightColumnItems: e.target.value
                                      .split('\n')
                                      .map((l) => l.trim())
                                      .filter(Boolean)
                                      .slice(0, 4),
                                  })
                                }
                                rows={3}
                                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] resize-none"
                              />
                            </div>
                          </div>
                        )}

                        {/* One-by-One Slide Progression Bar */}
                        {isStepByStep && (
                          <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                              Edits update canvas live.
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              {slideIdx < deck.slides.length - 1 ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setSlideIdx((i) => Math.min(deck.slides.length - 1, i + 1))}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-black/[0.1] dark:border-white/[0.12] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer"
                                  >
                                    Next Slide ({slideIdx + 2})
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                  {deck.slides[slideIdx + 1]?.status === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={draftingSlideIdx !== null || isAutoBuilding}
                                      onClick={async () => {
                                        const nextIdx = slideIdx + 1;
                                        setSlideIdx(nextIdx);
                                        await craftOneSlide(nextIdx);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      <Wand2 className="w-3.5 h-3.5" />
                                      Next &amp; Craft Slide {slideIdx + 2}
                                    </button>
                                  )}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={handleGoToStep3}
                                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Continue to Companion &amp; Export
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick mode keeps inline Companion Copy fields */}
                    {!isStepByStep && (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            LinkedIn / Buffer PDF Document Title
                          </label>
                          <input
                            type="text"
                            value={deck.documentTitle}
                            onChange={(e) => setDeck({ ...deck, documentTitle: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                              Companion LinkedIn Caption (Link-Free)
                            </label>
                            <button
                              type="button"
                              onClick={handleCopyCaption}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
                            >
                              {copiedCaption ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              {copiedCaption ? 'Copied' : 'Copy Caption'}
                            </button>
                          </div>
                          <textarea
                            value={deck.companionCaption}
                            onChange={(e) => setDeck({ ...deck, companionCaption: e.target.value })}
                            rows={4}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                            First Comment (Source Link)
                          </label>
                          <input
                            type="text"
                            value={deck.firstComment}
                            onChange={(e) => setDeck({ ...deck, firstComment: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]"
                          />
                        </div>
                      </div>
                    )}

                    {error && (
                      <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {error}
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
            </>
          )}

          {/* ================= STEP 3: COMPANION COPY & EXPORT ================= */}
          {isStepByStep && step === 3 && deck && (
            <div className="space-y-6">
              {pendingCount > 0 && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {pendingCount} slide{pendingCount === 1 ? ' is' : 's are'} still pending draft. Exports will include the {draftedSlides.length} drafted slides unless you finish the rest.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="px-3 py-1.5 rounded-lg border border-amber-600/40 font-semibold cursor-pointer"
                    >
                      Back to Slides
                    </button>
                    <button
                      type="button"
                      onClick={() => runSequentialAutoBuild()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
                    >
                      Draft Remaining ({pendingCount})
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left: Finished Slides Digest */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Slide Deck Overview ({draftedSlides.length} Ready)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
                    >
                      Edit Slides
                    </button>
                  </div>

                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07] border border-black/[0.07] dark:border-white/[0.08] rounded-xl bg-[#F5F5F7]/60 dark:bg-[#0B0C10] max-h-[380px] overflow-y-auto">
                    {deck.slides.map((s, idx) => {
                      const drafted = s.status !== 'pending';
                      return (
                        <button
                          key={`${s.slideNumber}-${idx}`}
                          type="button"
                          onClick={() => {
                            setSlideIdx(idx);
                            setStep(2);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-start gap-2.5 cursor-pointer transition-colors"
                        >
                          <span
                            className={`font-mono text-xs font-bold tabular-nums shrink-0 mt-0.5 ${
                              drafted
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-[#86868B]'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D] truncate">
                              {s.kicker}
                              {!drafted ? ' · Pending' : ''}
                            </p>
                            <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                              {s.headline}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right: Companion LinkedIn Copy */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        LinkedIn / Buffer Companion Copy
                      </h3>
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        Synthesized from your finished slides and grounded research dossier
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDraftCompanion()}
                      disabled={companionLoading || draftedSlides.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-50"
                    >
                      {companionLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      {companionGeneratedOnce ? 'Re-Generate Companion' : 'Generate Companion'}
                    </button>
                  </div>

                  {companionLoading ? (
                    <div className="py-14 flex flex-col items-center justify-center text-center gap-2 border border-black/[0.06] dark:border-white/[0.08] rounded-xl bg-[#F5F5F7]/50 dark:bg-[#0B0C10]">
                      <Loader2 className="w-6 h-6 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                      <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Writing companion LinkedIn post &amp; reference first comment...
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          LinkedIn / Buffer PDF Document Title
                        </label>
                        <input
                          type="text"
                          value={deck.documentTitle}
                          onChange={(e) => setDeck({ ...deck, documentTitle: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                            Companion LinkedIn Caption (Link-Free)
                          </label>
                          <button
                            type="button"
                            onClick={handleCopyCaption}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
                          >
                            {copiedCaption ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedCaption ? 'Copied' : 'Copy Caption'}
                          </button>
                        </div>
                        <textarea
                          value={deck.companionCaption}
                          onChange={(e) => setDeck({ ...deck, companionCaption: e.target.value })}
                          rows={5}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                          First Comment (Key Mental Model + Reference Links)
                        </label>
                        <textarea
                          value={deck.firstComment}
                          onChange={(e) => setDeck({ ...deck, firstComment: e.target.value })}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] resize-y"
                        />
                      </div>
                    </div>
                  )}

                  {error && (
                    <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {error}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Studio Footer */}
        {isStepByStep && step === 1 && dossier && !researchLoading && (
          <footer className="px-6 py-4 border-t border-black/[0.06] dark:border-white/[0.07] bg-[#F5F5F7]/75 dark:bg-[#111318] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Review dossier &amp; outline above, then craft slides one by one or build them sequentially.
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => runSequentialAutoBuild(buildDeckSlotsFromDossier(dossier), true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#0071E3] dark:border-[#0A84FF] text-[#0071E3] dark:text-[#0A84FF] hover:bg-[#0071E3]/10 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto-Build All ({dossier.proposedOutline.length}) Sequentially
              </button>
              <button
                type="button"
                onClick={handleStartOneByOne}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Start Building One by One
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </footer>
        )}

        {((isStepByStep && (step === 2 || step === 3)) || !isStepByStep) && deck && !quickLoading && (
          <footer className="px-6 py-4 border-t border-black/[0.06] dark:border-white/[0.07] bg-[#F5F5F7]/75 dark:bg-[#111318] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={draftedSlides.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download LinkedIn PDF ({draftedSlides.length} Slides)
              </button>

              <button
                type="button"
                onClick={handleExportMotionVideo}
                disabled={exportingVideo || draftedSlides.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#0071E3] dark:border-[#0A84FF] text-[#0071E3] dark:text-[#0A84FF] hover:bg-[#0071E3]/10 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {exportingVideo ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Exporting Video ({videoProgress}%)
                  </>
                ) : (
                  <>
                    <Film className="w-3.5 h-3.5" />
                    Export Motion Video (.webm)
                  </>
                )}
              </button>
            </div>

            {isStepByStep && step === 2 ? (
              <button
                type="button"
                disabled={draftedSlides.length === 0}
                onClick={handleGoToStep3}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                Next: Companion Post &amp; Export
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveToQueue}
                disabled={savedNotice || draftedSlides.length === 0}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                  savedNotice
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] hover:opacity-90'
                }`}
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Companion Caption Saved to Queue
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Save Companion Caption to Queue
                  </>
                )}
              </button>
            )}
          </footer>
        )}
      </div>
    </div>
  );
};

export default CarouselPdfStudioModal;
