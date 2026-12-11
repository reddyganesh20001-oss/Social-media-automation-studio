export interface TopicBeat {
  id: string;
  label: string;
  query: string;
  description: string;
  defaultAgentGoal: string;
  suggestedAudience: string;
  isCustom?: boolean;
}

export const CURATED_TOPICS: TopicBeat[] = [
  {
    id: 'ai',
    label: 'AI & Engineering',
    query: 'Artificial Intelligence',
    description: 'Frontier models, developer tools, AI agents, and product launches.',
    defaultAgentGoal:
      "Find today's most exciting AI releases, developer tools, and product shifts for builders—focus on what actually matters to build with and share.",
    suggestedAudience: 'Developers, indie hackers, AI builders, and tech founders',
  },
  {
    id: 'startups',
    label: 'Startups & VC',
    query: 'Startups Venture Capital',
    description: 'Fundraising rounds, founder moves, SaaS growth, and M&A.',
    defaultAgentGoal:
      "Identify today's highest-signal startup launches, funding rounds, and strategic lessons for founders and operators.",
    suggestedAudience: 'Founders, operators, early-stage investors, and product leaders',
  },
  {
    id: 'software',
    label: 'Software & DevTools',
    query: 'Software Engineering Developer Tools',
    description: 'Open-source releases, cloud infrastructure, frameworks, and systems.',
    defaultAgentGoal:
      "Surface today's most practical software engineering releases, open-source tools, and architecture shifts that developers care about.",
    suggestedAudience: 'Full-stack engineers, architects, and technical founders',
  },
  {
    id: 'markets',
    label: 'Fintech & Markets',
    query: 'Fintech Economy Stock Market',
    description: 'Macro shifts, earnings, fintech infrastructure, and capital flows.',
    defaultAgentGoal:
      "Break down today's biggest fintech, macro, and market stories with clear numbers and strategic implications.",
    suggestedAudience: 'Investors, executives, fintech builders, and market watchers',
  },
  {
    id: 'cybersecurity',
    label: 'Cybersecurity',
    query: 'Cybersecurity Infosec Vulnerabilities',
    description: 'Zero-days, cloud security, breaches, and defense engineering.',
    defaultAgentGoal:
      "Highlight today's critical cybersecurity advisories, breach lessons, and practical defense takeaways for engineering teams.",
    suggestedAudience: 'Security engineers, CISOs, DevOps teams, and tech leaders',
  },
  {
    id: 'crypto',
    label: 'Web3 & Crypto',
    query: 'Cryptocurrency Blockchain Web3',
    description: 'Protocol upgrades, regulation, stablecoins, and institutional adoption.',
    defaultAgentGoal:
      "Cut through the noise on today's major crypto protocol updates, policy shifts, and real adoption signals.",
    suggestedAudience: 'Web3 builders, crypto analysts, and digital asset investors',
  },
  {
    id: 'climate',
    label: 'Climate & Energy',
    query: 'Clean Energy Climate Tech EV',
    description: 'Grid storage, solar, nuclear, EVs, and industrial decarbonization.',
    defaultAgentGoal:
      "Spotlight today's most impactful clean energy, grid, and climate tech breakthroughs with concrete numbers.",
    suggestedAudience: 'Climate founders, policy analysts, and sustainability leaders',
  },
  {
    id: 'robotics',
    label: 'Space & Robotics',
    query: 'Robotics Space Exploration Hardware',
    description: 'Humanoids, autonomous systems, rockets, and deep-tech hardware.',
    defaultAgentGoal:
      "Find today's standout robotics, aerospace, and frontier hardware milestones and explain what they unlock next.",
    suggestedAudience: 'Deep-tech engineers, founders, and frontier science enthusiasts',
  },
];

export function sanitizeTopicLabel(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function createCustomTopic(rawInput: string): TopicBeat {
  const clean = sanitizeTopicLabel(rawInput) || 'AI & Engineering';
  const existing = CURATED_TOPICS.find(
    (t) =>
      t.id.toLowerCase() === clean.toLowerCase() ||
      t.label.toLowerCase() === clean.toLowerCase() ||
      t.query.toLowerCase() === clean.toLowerCase()
  );
  if (existing) return existing;

  return {
    id: `custom:${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'topic'}`,
    label: clean,
    query: clean,
    description: `Live coverage, video signals, and social drafts tailored to ${clean}.`,
    defaultAgentGoal: `Find today's highest-signal news, launches, and industry shifts in ${clean}, and turn them into sharp, grounded social posts.`,
    suggestedAudience: `Builders, practitioners, and readers following ${clean}`,
    isCustom: true,
  };
}

export function resolveTopicBeat(topicIdOrLabel?: string): TopicBeat {
  if (!topicIdOrLabel || !topicIdOrLabel.trim()) {
    return CURATED_TOPICS[0];
  }
  const clean = sanitizeTopicLabel(topicIdOrLabel);
  const byId = CURATED_TOPICS.find((t) => t.id === clean);
  if (byId) return byId;
  const byLabel = CURATED_TOPICS.find((t) => t.label.toLowerCase() === clean.toLowerCase());
  if (byLabel) return byLabel;
  if (clean.startsWith('custom:')) {
    const label = clean.slice(7).replace(/-/g, ' ').trim();
    return createCustomTopic(label || 'Technology');
  }
  return createCustomTopic(clean);
}
