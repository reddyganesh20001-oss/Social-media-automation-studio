import React, { useState, useEffect } from 'react';
import { BrandVoice, BrandVoiceProfile, VoiceRegister } from '../types';
import { GANESH_DEFAULT_BRAND_VOICE } from '../utils/defaultBrandVoice';
import { X, Check, Plus, Copy, Trash2 } from 'lucide-react';

interface BrandVoiceModalProps {
  isOpen: boolean;
  profiles: BrandVoiceProfile[];
  activeProfileId: string;
  onSaveLibrary: (profiles: BrandVoiceProfile[], activeId: string) => void;
  onClose: () => void;
}

const VOICE_REGISTER_OPTIONS: { id: VoiceRegister; label: string; hint: string }[] = [
  { id: 'plain_global', label: 'Plain Global English', hint: 'Clear & direct · zero US slang' },
  { id: 'indian_tech', label: 'Natural Indian Tech', hint: 'Grounded dev English · zero US slang' },
  { id: 'us_casual', label: 'US / Silicon Valley', hint: 'Punchy US builder cadence' },
  { id: 'formal_exec', label: 'Executive / Formal', hint: 'Boardroom precision · no slang' },
];

const VOICE_PRESETS: { name: string; description: string; voice: BrandVoice }[] = [
  {
    name: 'AI Architect Playbook (2026)',
    description: 'Verified X · Threads · LinkedIn spec',
    voice: {
      persona: 'Senior AI Systems Architect & Industry Practitioner unpacking frontier model architecture and real-world AI deployment',
      targetAudience: 'AI Engineers, Software Architects, Technical Product Managers, Tech Founders, and enterprise leaders evaluating AI infrastructure',
      toneStyle:
        'Direct, authoritative, concise, practitioner-grounded, intellectually curious, and hype-free. State the architectural breakthrough, benchmark discrepancy, or strategic shift in sentence one; back it with 2-4 concrete trade-offs (latency, VRAM, cost, architecture); end with an operational lesson for builders.',
      voiceRegister: 'plain_global',
      bannedPhrases:
        "delve, in today's fast-paced world, game-changer, testament to, revolutionary, beacon, tapestry, unleash, paradigm shift, it remains to be seen, Comment 'AI', Like and repost, Thoughts?, Let that sink in, Agree?, folks, wild, lowkey, super pumped",
      defaultCta:
        'End with a specific engineering or operational debate prompt (e.g., asking what latency, context, or inference trade-offs teams see in production, or inviting builders to save the breakdown).',
      samplePosts: '',
    },
  },
  {
    name: 'Ganesh — AI Builder',
    description: 'Full-stack dev & AI builder',
    voice: GANESH_DEFAULT_BRAND_VOICE,
  },
  {
    name: 'Startup Founder',
    description: 'Direct product & GTM takes',
    voice: {
      persona: 'Startup founder & product operator sharing sharp industry takeaways',
      targetAudience: 'Founders, operators, product leaders, and early-stage investors',
      toneStyle:
        'Direct, opinionated, practical, and zero-fluff. Lead with real customer, distribution, and shipping implications.',
      bannedPhrases:
        "game-changer, delve, unlock, revolutionize, in today's fast-paced world, landscape, synergy",
      defaultCta:
        'End with one concrete question inviting founders or builders to share how they see this playing out.',
      samplePosts: '',
    },
  },
  {
    name: 'Staff Engineer',
    description: 'Numbers-first architecture POV',
    voice: {
      persona: 'Staff software engineer breaking down releases, benchmarks, and system trade-offs',
      targetAudience: 'Developers, engineers, and technical practitioners',
      toneStyle:
        'Clear, numbers-first, architecture-aware, and grounded. Explain what actually changed under the hood.',
      bannedPhrases: 'hype, magic, mind-blowing, delve, leverage, game-changer',
      defaultCta: 'Ask readers which benchmark, tool, or production workflow they want tested next.',
      samplePosts: '',
    },
  },
  {
    name: 'Markets Strategist',
    description: 'Thesis-driven business analysis',
    voice: {
      persona: 'Independent industry & market strategist covering major business shifts',
      targetAudience: 'Executives, investors, analysts, and curious decision-makers',
      toneStyle:
        'Analytical, concise, thesis-driven—focused on moats, unit economics, incentives, and second-order effects.',
      bannedPhrases: 'exciting news, delve, unlock, revolutionary, synergy, tapestry',
      defaultCta: 'Ask a sharp strategic question about who benefits or loses from this shift.',
      samplePosts: '',
    },
  },
  {
    name: 'Independent Curator',
    description: 'Plain-English daily signal',
    voice: {
      persona: 'Curious independent creator curating the best stories in my niche every day',
      targetAudience: 'Smart, busy professionals who want the signal without the noise',
      toneStyle:
        'Conversational, crisp, easy to scan on mobile, highlighting why a story matters in plain English.',
      bannedPhrases: 'delve, game-changer, revolutionize, buckle up, thread incoming',
      defaultCta: 'Invite readers to reply with their take or share what else they are watching.',
      samplePosts: '',
    },
  },
];

const BrandVoiceModal: React.FC<BrandVoiceModalProps> = ({
  isOpen,
  profiles,
  activeProfileId,
  onSaveLibrary,
  onClose,
}) => {
  const [draftProfiles, setDraftProfiles] = useState<BrandVoiceProfile[]>(profiles);
  const [selectedId, setSelectedId] = useState<string>(activeProfileId);

  useEffect(() => {
    if (isOpen) {
      setDraftProfiles(profiles);
      setSelectedId(activeProfileId || profiles[0]?.id || '');
    }
  }, [isOpen, profiles, activeProfileId]);

  if (!isOpen) return null;

  const selectedProfile =
    draftProfiles.find((p) => p.id === selectedId) || draftProfiles[0];

  const updateSelected = (patch: Partial<BrandVoiceProfile>) => {
    if (!selectedProfile) return;
    setDraftProfiles((prev) =>
      prev.map((p) => (p.id === selectedProfile.id ? { ...p, ...patch } : p))
    );
  };

  const updateVoiceField = <K extends keyof BrandVoice>(key: K, value: BrandVoice[K]) => {
    if (!selectedProfile) return;
    updateSelected({
      voice: { ...selectedProfile.voice, [key]: value },
    });
  };

  const handleCreateNew = () => {
    const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newProfile: BrandVoiceProfile = {
      id,
      name: `Custom Voice ${draftProfiles.length + 1}`,
      description: 'Custom creator profile',
      voice: {
        persona: '',
        targetAudience: '',
        toneStyle: '',
        bannedPhrases: 'delve, game-changer, revolutionize, unlock, synergy',
        defaultCta: '',
        samplePosts: '',
      },
    };
    setDraftProfiles((prev) => [...prev, newProfile]);
    setSelectedId(id);
  };

  const handleDuplicate = (profile: BrandVoiceProfile) => {
    const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const clone: BrandVoiceProfile = {
      ...profile,
      id,
      name: `${profile.name} (Copy)`,
      isDefault: false,
      voice: { ...profile.voice },
    };
    setDraftProfiles((prev) => [...prev, clone]);
    setSelectedId(id);
  };

  const handleDelete = (id: string) => {
    if (draftProfiles.length <= 1) return;
    const next = draftProfiles.filter((p) => p.id !== id);
    setDraftProfiles(next);
    if (selectedId === id) {
      setSelectedId(next[0].id);
    }
  };

  const handleApplyPreset = (preset: (typeof VOICE_PRESETS)[number]) => {
    if (!selectedProfile) return;
    updateSelected({
      name: preset.name,
      description: preset.description,
      voice: {
        ...preset.voice,
        samplePosts: preset.voice.samplePosts || selectedProfile.voice.samplePosts,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-md flex items-center justify-center p-4 z-50 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="brand-voice-library-title"
    >
      <div className="bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-8 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h3
              id="brand-voice-library-title"
              className="font-display text-lg font-bold text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              Brand Voice Library
            </h3>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-0.5">
              Save unlimited creator voices for different topics, brands, or clients and switch anytime from the sidebar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close Brand Voice library"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two-Pane Apple Library Layout */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-0">
          {/* Left: Profile List */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-black/[0.06] dark:border-white/[0.07] bg-[#F5F5F7]/70 dark:bg-[#0F1116] p-4 flex flex-col gap-3 overflow-y-auto">
            <button
              type="button"
              onClick={handleCreateNew}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#1C1F26] border border-black/[0.08] dark:border-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
              New Voice Profile
            </button>

            <div className="space-y-1.5">
              {draftProfiles.map((profile) => {
                const isSelected = profile.id === selectedProfile?.id;
                return (
                  <div
                    key={profile.id}
                    onClick={() => setSelectedId(profile.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(profile.id);
                      }
                    }}
                    className={`group p-3 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-white dark:bg-[#1C1F26] border-[#0071E3] dark:border-[#0A84FF] shadow-sm'
                        : 'bg-transparent border-transparent hover:bg-white/70 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {profile.name || 'Untitled Voice'}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate mt-0.5">
                          {profile.description || profile.voice.persona || 'Custom voice'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicate(profile);
                          }}
                          title="Duplicate profile"
                          className="p-1 rounded hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[#6E6E73] cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {draftProfiles.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(profile.id);
                            }}
                            title="Delete profile"
                            className="p-1 rounded hover:bg-red-500/10 text-[#6E6E73] hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Profile Editor */}
          {selectedProfile && (
            <div className="md:col-span-8 p-6 overflow-y-auto space-y-5">
              {/* Quick Presets */}
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] block">
                  Apply a starter preset to this profile
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {VOICE_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#F5F5F7] dark:bg-[#1E2129] border border-black/[0.07] dark:border-white/[0.08] text-[#424245] dark:text-[#D1D1D6] hover:border-[#0071E3] hover:text-[#0071E3] dark:hover:text-[#0A84FF] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.name}
                    onChange={(e) => updateSelected({ name: e.target.value })}
                    placeholder="e.g. Ganesh — AI Builder"
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Short Label
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.description}
                    onChange={(e) => updateSelected({ description: e.target.value })}
                    placeholder="e.g. Personal X & LinkedIn"
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Creator Persona
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.voice.persona}
                    onChange={(e) => updateVoiceField('persona', e.target.value)}
                    placeholder="e.g. Full-stack developer & AI builder"
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Target Audience
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.voice.targetAudience}
                    onChange={(e) => updateVoiceField('targetAudience', e.target.value)}
                    placeholder="e.g. Builders, founders, engineers"
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                  Writing English &amp; Voice Register
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {VOICE_REGISTER_OPTIONS.map((opt) => {
                    const active = (selectedProfile.voice.voiceRegister || 'plain_global') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateVoiceField('voiceRegister', opt.id)}
                        className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0071E3]/10 dark:bg-[#0A84FF]/15 border-[#0071E3] dark:border-[#0A84FF]'
                            : 'bg-[#F5F5F7] dark:bg-[#0B0C10] border-black/[0.08] dark:border-white/[0.1] hover:border-black/20 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                  Writing Style &amp; Point of View
                </label>
                <textarea
                  rows={2}
                  value={selectedProfile.voice.toneStyle}
                  onChange={(e) => updateVoiceField('toneStyle', e.target.value)}
                  placeholder="Describe cadence, sentence length, level of technical rigor..."
                  className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Banned Clichés
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.voice.bannedPhrases}
                    onChange={(e) => updateVoiceField('bannedPhrases', e.target.value)}
                    placeholder="game-changer, delve, unlock..."
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    Signature Closing / CTA
                  </label>
                  <input
                    type="text"
                    value={selectedProfile.voice.defaultCta}
                    onChange={(e) => updateVoiceField('defaultCta', e.target.value)}
                    placeholder="End with one crisp question..."
                    className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                  Sample Posts to Mirror Your Cadence (Optional)
                </label>
                <textarea
                  rows={3}
                  value={selectedProfile.voice.samplePosts}
                  onChange={(e) => updateVoiceField('samplePosts', e.target.value)}
                  placeholder="Paste 1-2 past posts so drafts match your exact tone and formatting..."
                  className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] text-[#1D1D1F] dark:text-white rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3 bg-[#F5F5F7]/50 dark:bg-[#0F1116] shrink-0">
          <span className="text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums">
            {draftProfiles.length} saved profile{draftProfiles.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSaveLibrary(draftProfiles, selectedProfile.id)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#3399FF] text-white transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Save &amp; Use Selected Voice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BrandVoiceModal;
