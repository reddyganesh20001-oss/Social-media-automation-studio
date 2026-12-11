import { resolveTopicBeat, TopicBeat } from "../utils/topics";

export interface FeedSource {
  url: string;
  name: string;
  isGoogleNews?: boolean;
}

export interface VideoChannelSource {
  name: string;
  id: string;
}

const CURATED_RSS_FEEDS: Record<string, FeedSource[]> = {
  ai: [
    { url: "https://techcrunch.com/category/artificial-intelligence/feed/", name: "TechCrunch" },
    { url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", name: "The Verge" },
    { url: "https://www.wired.com/feed/tag/ai/latest/rss", name: "Wired" },
    { url: "https://www.technologyreview.com/topic/artificial-intelligence/feed", name: "MIT Technology Review" },
    { url: "https://blog.google/technology/ai/rss/", name: "Google AI Blog" },
    { url: "https://openai.com/news/rss.xml", name: "OpenAI News" },
    { url: "https://huggingface.co/blog/feed.xml", name: "Hugging Face" },
  ],
  startups: [
    { url: "https://techcrunch.com/category/startups/feed/", name: "TechCrunch Startups" },
    { url: "https://techcrunch.com/category/venture/feed/", name: "TechCrunch Venture" },
    { url: "https://news.crunchbase.com/feed/", name: "Crunchbase News" },
    { url: "https://www.ycombinator.com/blog/rss/", name: "Y Combinator" },
    { url: "https://hnrss.org/frontpage?points=100", name: "Hacker News" },
  ],
  software: [
    { url: "https://hnrss.org/frontpage?points=100", name: "Hacker News" },
    { url: "https://github.blog/feed/", name: "GitHub Blog" },
    { url: "https://blog.cloudflare.com/rss/", name: "Cloudflare Blog" },
    { url: "https://www.infoq.com/feed/", name: "InfoQ" },
    { url: "https://devblogs.microsoft.com/feed/", name: "Microsoft DevBlogs" },
  ],
  markets: [
    { url: "https://techcrunch.com/category/fintech/feed/", name: "TechCrunch Fintech" },
    { url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", name: "CNBC Finance" },
    { url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910", name: "CNBC Tech" },
  ],
  cybersecurity: [
    { url: "https://feeds.feedburner.com/TheHackersNews", name: "The Hacker News" },
    { url: "https://www.bleepingcomputer.com/feed/", name: "BleepingComputer" },
    { url: "https://krebsonsecurity.com/feed/", name: "Krebs on Security" },
    { url: "https://www.darkreading.com/rss.xml", name: "Dark Reading" },
  ],
  crypto: [
    { url: "https://www.coindesk.com/arc/outboundfeeds/rss/", name: "CoinDesk" },
    { url: "https://cointelegraph.com/rss", name: "Cointelegraph" },
    { url: "https://decrypt.co/feed", name: "Decrypt" },
  ],
  climate: [
    { url: "https://www.canarymedia.com/rss.rss", name: "Canary Media" },
    { url: "https://electrek.co/feed/", name: "Electrek" },
    { url: "https://cleantechnica.com/feed/", name: "CleanTechnica" },
  ],
  robotics: [
    { url: "https://spacenews.com/feed/", name: "SpaceNews" },
    { url: "https://spectrum.ieee.org/feeds/topic/robotics.rss", name: "IEEE Spectrum" },
    { url: "https://feeds.arstechnica.com/arstechnica/science", name: "Ars Technica" },
  ],
};

const CURATED_YOUTUBE_CHANNELS: Record<string, VideoChannelSource[]> = {
  ai: [
    { name: "Google DeepMind", id: "UCP7jMXSY2xbc3KCAE0MHQ-A" },
    { name: "Two Minute Papers", id: "UCbfYPyITQ-7l4upoX8nvctg" },
    { name: "AI Explained", id: "UCNJ1Ymd5yFuUPtn21xtRbbw" },
    { name: "Matthew Berman", id: "UCawZsQWqfGSbCI5yjkdVkTA" },
    { name: "Wes Roth", id: "UCqcbQf6yw5KzRoDDcZ_wBSw" },
    { name: "Fireship", id: "UCsBjURrPoezykLs9EqgamOA" },
    { name: "OpenAI", id: "UCXZCJLdBC09xxGZ6gcdrc6A" },
    { name: "Anthropic", id: "UCrDwWp7EBBv4NwvScIpBDOA" },
  ],
  startups: [
    { name: "Y Combinator", id: "UCcefcZRL2oaA_uBNeo5UOWg" },
    { name: "a16z", id: "UC9cn0TuPq4dnbTY-CBsm8XA" },
    { name: "TechCrunch", id: "UCCjyq_K1Xwfg8Lndy7lKMpA" },
    { name: "Starter Story", id: "UChhw6DlKKTQ9mYSpTfXUYqA" },
    { name: "Lenny's Podcast", id: "UC6t1O76G0jYXOAoYCm153dA" },
  ],
  software: [
    { name: "Fireship", id: "UCsBjURrPoezykLs9EqgamOA" },
    { name: "ByteByteGo", id: "UCZgt6AzoyjslHTC9dz0UoTw" },
    { name: "Theo - t3.gg", id: "UCbRP3c757lWg9M-U7TyEkXA" },
    { name: "Traversy Media", id: "UC29ju8bIPH5as8OGnQzwJyA" },
    { name: "GitHub", id: "UC7c3Kb6jYCRj4JOHHZTxKsQ" },
  ],
  markets: [
    { name: "Bloomberg Technology", id: "UCrM7B7SL_g1edFOnmj-SDKg" },
    { name: "CNBC Television", id: "UCrp_UI8XtuYfpiqluWLD7Lw" },
    { name: "Patrick Boyle", id: "UCASM0cgfkJxQ1ICmRilfHLw" },
    { name: "The Plain Bagel", id: "UCFCEuCsyWP0YkP3CZ3Mr01Q" },
  ],
  cybersecurity: [
    { name: "NetworkChuck", id: "UC9x0AN7BWHpCDHSm9NiJFJQ" },
    { name: "John Hammond", id: "UCVeW9qkBjo3zosnqUbG7CFw" },
    { name: "David Bombal", id: "UCP7WmQ_U4GB3K51Od9QvM0w" },
    { name: "LiveOverflow", id: "UClcE-kVhqyiHCcjYwcpfj9w" },
  ],
  crypto: [
    { name: "Bankless", id: "UCAl9Ld79qaZxp9JzEOwd3aA" },
    { name: "Coin Bureau", id: "UCqK_GSMbpiV8spgD3ZGloSw" },
    { name: "Finematics", id: "UCh1ob28ceGdqohUnR7vBACA" },
  ],
  climate: [
    { name: "Undecided with Matt Ferrell", id: "UCjtUS7-SZTi6pXLuPoVdLgA" },
    { name: "Just Have a Think", id: "UCRBwLPbXGsI2cJe9W1zjcYg" },
    { name: "Fully Charged Show", id: "UCzz4CoEgSgWNs9ZAvRMhW2A" },
  ],
  robotics: [
    { name: "Everyday Astronaut", id: "UC6uKrU_WqJ1R2HMTY3LIx5Q" },
    { name: "Scott Manley", id: "UCxzC4EngIsMrPmbm6Nxvb-A" },
    { name: "Boston Dynamics", id: "UC7vVhkEfw4nOGp8TyDk7RcQ" },
    { name: "Two Minute Papers", id: "UCbfYPyITQ-7l4upoX8nvctg" },
  ],
};

function buildGoogleNewsRssUrl(query: string, windowDays: number): string {
  const safeQuery = encodeURIComponent(`${query} when:${windowDays}d`);
  return `https://news.google.com/rss/search?q=${safeQuery}&hl=en-US&gl=US&ceid=US:en`;
}

export function getFeedsForTopic(topicInput?: string): { beat: TopicBeat; feeds: FeedSource[] } {
  const beat = resolveTopicBeat(topicInput);
  const curated = CURATED_RSS_FEEDS[beat.id] || [];

  if (curated.length > 0) {
    return {
      beat,
      feeds: [
        ...curated,
        {
          url: buildGoogleNewsRssUrl(beat.query, 2),
          name: "Google News",
          isGoogleNews: true,
        },
      ],
    };
  }

  // Custom free-text topic: query Google News RSS cleanly (recent 3d + broader 7d fallback)
  return {
    beat,
    feeds: [
      {
        url: buildGoogleNewsRssUrl(beat.query, 3),
        name: "Google News",
        isGoogleNews: true,
      },
      {
        url: buildGoogleNewsRssUrl(`${beat.query} news OR launch OR report`, 7),
        name: "Google News",
        isGoogleNews: true,
      },
    ],
  };
}

export function getVideoChannelsForTopic(topicInput?: string): {
  beat: TopicBeat;
  channels: VideoChannelSource[];
  filterByTopicKeywords: boolean;
} {
  const beat = resolveTopicBeat(topicInput);
  const curated = CURATED_YOUTUBE_CHANNELS[beat.id];
  if (curated && curated.length > 0) {
    return {
      beat,
      channels: curated,
      filterByTopicKeywords: false,
    };
  }

  // For custom topics, scan broad high-signal creator channels and filter by topic keywords
  return {
    beat,
    channels: [
      { name: "Bloomberg Technology", id: "UCrM7B7SL_g1edFOnmj-SDKg" },
      { name: "CNBC Television", id: "UCrp_UI8XtuYfpiqluWLD7Lw" },
      { name: "TechCrunch", id: "UCCjyq_K1Xwfg8Lndy7lKMpA" },
      { name: "Y Combinator", id: "UCcefcZRL2oaA_uBNeo5UOWg" },
      { name: "Fireship", id: "UCsBjURrPoezykLs9EqgamOA" },
      { name: "ColdFusion", id: "UC4QZ_LsYcvcq7qOsOhpAX4A" },
    ],
    filterByTopicKeywords: true,
  };
}
