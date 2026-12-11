import { ConceptLesson, ConceptTrackLevel } from '../types';

export const CONCEPT_TRACK_META: Record<
  ConceptTrackLevel,
  { label: string; shortLabel: string; description: string }
> = {
  foundations: {
    label: 'Stage 1 · AI Foundations',
    shortLabel: 'Foundations',
    description: 'Core building blocks every engineer and tech reader should master first.',
  },
  core_llm: {
    label: 'Stage 2 · Core LLM Mechanics',
    shortLabel: 'Core LLM',
    description: 'Memory math, quantization, retrieval vectors, and structured generation.',
  },
  rag_agents: {
    label: 'Stage 3 · RAG & Agentic Systems',
    shortLabel: 'RAG & Agents',
    description: 'Real-world architectures connecting LLMs to private data, tools, and protocols.',
  },
  production: {
    label: 'Stage 4 · Production & Frontier',
    shortLabel: 'Production',
    description: 'Inference speed, reasoning scaling, MoE routing, and automated eval pipelines.',
  },
};

export const WEEKLY_AI_CURRICULUM: ConceptLesson[] = [
  // STAGE 1: FOUNDATIONS (Weeks 1-4)
  {
    id: 'wk-01-tokens-embeddings',
    weekNumber: 1,
    dayLabel: 'Friday',
    level: 'foundations',
    title: 'Tokens, Embeddings & Vector Space',
    subtitle: 'How AI turns plain English text into geometry it can reason over.',
    focusPrompt:
      'Explain BPE tokenization, why token counts drive latency and cost, how dense vector embeddings capture semantic meaning, and cosine similarity with intuitive real-world analogies.',
    recommendedTemplate: 'notebook_guide',
    recommendedTheme: 'warm_sand',
  },
  {
    id: 'wk-02-attention-transformers',
    weekNumber: 2,
    dayLabel: 'Saturday',
    level: 'foundations',
    title: 'Self-Attention & Transformers Visually',
    subtitle: 'Why one 2017 architecture unlocked every modern frontier AI model.',
    focusPrompt:
      'Break down Query, Key, and Value matrices intuitively without heavy calculus, multi-head attention, parallel training vs RNNs, and why O(n^2) attention cost matters in production.',
    recommendedTemplate: 'blueprint_diagram',
    recommendedTheme: 'cobalt',
  },
  {
    id: 'wk-03-training-pipeline',
    weekNumber: 3,
    dayLabel: 'Friday',
    level: 'foundations',
    title: 'Pre-Training vs. SFT, RLHF & DPO',
    subtitle: 'How a raw next-token predictor becomes a helpful coding & reasoning assistant.',
    focusPrompt:
      'Contrast the three training stages: massive self-supervised pre-training, supervised fine-tuning (SFT) on instruction pairs, and preference alignment (RLHF vs DPO) with practical trade-offs.',
    recommendedTemplate: 'swiss_grid',
    recommendedTheme: 'paper',
  },
  {
    id: 'wk-04-context-kv-cache',
    weekNumber: 4,
    dayLabel: 'Saturday',
    level: 'foundations',
    title: 'Context Windows, RoPE & KV Cache',
    subtitle: 'Why long-context prompts slow down—and how KV caching saves 10x compute.',
    focusPrompt:
      'Explain prefill vs decode phases, how KV Cache avoids recomputing past tokens, Rotary Positional Embeddings (RoPE), and prompt caching cost savings in real APIs.',
    recommendedTemplate: 'blueprint_diagram',
    recommendedTheme: 'obsidian',
  },

  // STAGE 2: CORE LLM MECHANICS (Weeks 5-8)
  {
    id: 'wk-05-quantization-vram',
    weekNumber: 5,
    dayLabel: 'Friday',
    level: 'core_llm',
    title: 'Quantization (FP16, INT8, INT4) & VRAM Math',
    subtitle: 'How to estimate GPU memory in 10 seconds and run 70B models locally.',
    focusPrompt:
      'Teach the exact back-of-the-envelope VRAM formula (parameters × bytes + KV cache overhead), compare FP16 vs INT8 vs 4-bit GGUF/AWQ quantization, and explain accuracy vs memory trade-offs.',
    recommendedTemplate: 'swiss_grid',
    recommendedTheme: 'emerald_lab',
  },
  {
    id: 'wk-06-sampling-structured-output',
    weekNumber: 6,
    dayLabel: 'Saturday',
    level: 'core_llm',
    title: 'Logits, Temperature, Top-P & JSON Schemas',
    subtitle: 'Inside the token decoder: making LLMs return reliable production JSON.',
    focusPrompt:
      'Explain probability distributions over vocabulary logits, how temperature and top-p reshape sampling, and how constrained decoding / structured JSON schemas eliminate brittle regex parsing.',
    recommendedTemplate: 'notebook_guide',
    recommendedTheme: 'obsidian',
  },
  {
    id: 'wk-07-fine-tuning-lora',
    weekNumber: 7,
    dayLabel: 'Friday',
    level: 'core_llm',
    title: 'Prompting vs. RAG vs. LoRA Fine-Tuning',
    subtitle: 'The exact decision framework for choosing the right customization layer.',
    focusPrompt:
      'Compare prompt engineering, RAG, and parameter-efficient fine-tuning (LoRA / QLoRA low-rank adapter matrices). Show clearly when teams waste money fine-tuning when RAG solves the problem.',
    recommendedTemplate: 'editorial_cards',
    recommendedTheme: 'warm_sand',
  },
  {
    id: 'wk-08-hallucinations-grounding',
    weekNumber: 8,
    dayLabel: 'Saturday',
    level: 'core_llm',
    title: 'Why LLMs Hallucinate & Grounding Defenses',
    subtitle: 'Architectural guardrails that cut fabricated answers in enterprise apps.',
    focusPrompt:
      'Explain why probabilistic next-token prediction invents plausible facts, and teach 4 production defenses: citation verification, abstention prompts, search grounding, and deterministic post-checks.',
    recommendedTemplate: 'keynote_bold',
    recommendedTheme: 'crimson_noir',
  },

  // STAGE 3: RAG & AGENTIC SYSTEMS (Weeks 9-12)
  {
    id: 'wk-09-production-rag',
    weekNumber: 9,
    dayLabel: 'Friday',
    level: 'rag_agents',
    title: 'Production RAG: Hybrid Search & Reranking',
    subtitle: 'Why naive chunk-and-embed fails—and the 4-stage pipeline that actually works.',
    focusPrompt:
      'Contrast naive vector RAG with production RAG: semantic/hierarchical chunking, BM25 + dense vector hybrid search with Reciprocal Rank Fusion (RRF), cross-encoder reranking, and context compression.',
    recommendedTemplate: 'blueprint_diagram',
    recommendedTheme: 'cobalt',
  },
  {
    id: 'wk-10-tool-calling',
    weekNumber: 10,
    dayLabel: 'Saturday',
    level: 'rag_agents',
    title: 'Function Calling & Deterministic Tool Loops',
    subtitle: 'How LLMs safely query databases, call APIs, and execute multi-step workflows.',
    focusPrompt:
      'Trace the exact JSON tool-call handshake between model and application server, schema design best practices, parallel tool calls, validation guards, and human-in-the-loop approval gates.',
    recommendedTemplate: 'notebook_guide',
    recommendedTheme: 'paper',
  },
  {
    id: 'wk-11-ai-agents-architecture',
    weekNumber: 11,
    dayLabel: 'Friday',
    level: 'rag_agents',
    title: 'AI Agents: ReAct, Planning & Memory Loops',
    subtitle: 'Workflows vs. autonomous agents—and how to prevent infinite cost loops.',
    focusPrompt:
      'Distinguish deterministic agentic workflows (routing, evaluator-optimizer) from open-ended ReAct loops. Cover short-term vs episodic memory, max-step budgets, and failure recovery.',
    recommendedTemplate: 'blueprint_diagram',
    recommendedTheme: 'emerald_lab',
  },
  {
    id: 'wk-12-mcp-protocol',
    weekNumber: 12,
    dayLabel: 'Saturday',
    level: 'rag_agents',
    title: 'Model Context Protocol (MCP) Explained',
    subtitle: 'Why MCP is becoming the USB-C standard connecting AI apps to external tools.',
    focusPrompt:
      'Explain the N×M integration problem before MCP, how MCP Hosts, Clients, and Servers communicate (Tools, Resources, Prompts), and practical security considerations when connecting live enterprise data.',
    recommendedTemplate: 'swiss_grid',
    recommendedTheme: 'obsidian',
  },

  // STAGE 4: PRODUCTION & FRONTIER (Weeks 13-16)
  {
    id: 'wk-13-reasoning-test-time-compute',
    weekNumber: 13,
    dayLabel: 'Friday',
    level: 'production',
    title: 'Reasoning Models & Test-Time Compute',
    subtitle: 'Why thinking longer at inference time beats scaling pre-training alone.',
    focusPrompt:
      'Explain hidden chain-of-thought reinforcement learning, test-time compute scaling laws, when to route queries to fast flash models vs deep reasoning models, and latency/cost budgeting.',
    recommendedTemplate: 'keynote_bold',
    recommendedTheme: 'cobalt',
  },
  {
    id: 'wk-14-mixture-of-experts',
    weekNumber: 14,
    dayLabel: 'Saturday',
    level: 'production',
    title: 'Mixture of Experts (MoE) Under the Hood',
    subtitle: 'How 600B-parameter models run at the speed of a 35B dense model.',
    focusPrompt:
      'Explain sparse gating routers, active vs total parameters, why MoE lowers inference FLOPs while still demanding high VRAM, and load-balancing challenges during training.',
    recommendedTemplate: 'blueprint_diagram',
    recommendedTheme: 'crimson_noir',
  },
  {
    id: 'wk-15-llm-evals',
    weekNumber: 15,
    dayLabel: 'Friday',
    level: 'production',
    title: 'AI Evals: Golden Datasets & LLM-as-a-Judge',
    subtitle: 'Why "vibe checking" breaks in production—and how top teams ship safely.',
    focusPrompt:
      'Teach a 3-tier eval pyramid: deterministic unit checks (JSON/regex/latency), golden human-labeled regression sets, and calibrated LLM-as-a-Judge rubrics in CI/CD.',
    recommendedTemplate: 'notebook_guide',
    recommendedTheme: 'warm_sand',
  },
  {
    id: 'wk-16-inference-vllm-speculative',
    weekNumber: 16,
    dayLabel: 'Saturday',
    level: 'production',
    title: 'Fast Inference: PagedAttention & Speculative Decoding',
    subtitle: 'The systems tricks behind 2x–4x faster token streaming in production.',
    focusPrompt:
      'Explain memory-bandwidth bottlenecks during decoding, how vLLM PagedAttention eliminates KV cache fragmentation, continuous batching, and how draft-model speculative decoding speeds up output losslessly.',
    recommendedTemplate: 'swiss_grid',
    recommendedTheme: 'emerald_lab',
  },
];
