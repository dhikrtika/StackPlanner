import type { Catalog, MeterDef } from "./costEngine";

/**
 * Real services with their free-tier limits and paid prices.
 * Prices and limits come from each sourceUrl, checked on checkedAt.
 * The per-request sizes in `assumption` are our estimates for a typical small app, not provider numbers.
 */

const CHECKED = "2026-12-20";

const KB_IN_GB = 1 / 1_000_000;
const KB_IN_MB = 1 / 1_000;
const MILLION = 1_000_000;

function tokenMeters(inputPrice: number, outputPrice: number): MeterDef[] {
  return [
    {
      id: "tokens-in",
      label: "Input tokens",
      unit: "tokens",
      driver: "tokensIn",
      perDriver: 1,
      assumption: "Tokens you send per AI call, from the simulation bar",
      paid: { type: "metered", included: 0, price: inputPrice, per: MILLION },
    },
    {
      id: "tokens-out",
      label: "Output tokens",
      unit: "tokens",
      driver: "tokensOut",
      perDriver: 1,
      assumption: "Tokens the model writes per AI call, from the simulation bar",
      paid: { type: "metered", included: 0, price: outputPrice, per: MILLION },
    },
  ];
}

const DB_STORED_KB_PER_REQUEST = 0.2;
const dbStorageAssumption = `≈ ${DB_STORED_KB_PER_REQUEST} KB of new rows per request, one month of data`;

export const CATALOG: Catalog = [
  {
    id: "vercel",
    name: "Vercel",
    kind: "frontend",
    freePlan: "Hobby",
    paidPlan: { name: "Pro", basePrice: 20 },
    meters: [
      {
        id: "bandwidth",
        label: "Bandwidth",
        unit: "GB",
        driver: "requests",
        perDriver: 25 * KB_IN_GB,
        assumption: "≈ 25 KB sent per request (HTML, JS and images, mostly cached)",
        freeLimit: 100,
        paid: { type: "metered", included: Infinity, price: 0, per: 1 },
      },
    ],
    sourceUrl: "https://vercel.com/pricing",
    checkedAt: CHECKED,
    note: "Hobby is for personal, non-commercial projects. Pro bandwidth is included in its flat-rate CDN.",
  },
  {
    id: "cloudflare-pages",
    name: "Cloudflare Pages",
    kind: "frontend",
    freePlan: "Free",
    paidPlan: { name: "Workers Paid", basePrice: 5 },
    meters: [
      {
        id: "bandwidth",
        label: "Bandwidth",
        unit: "GB",
        driver: "requests",
        perDriver: 25 * KB_IN_GB,
        assumption: "≈ 25 KB sent per request (HTML, JS and images, mostly cached)",
        freeLimit: Infinity,
        paid: { type: "metered", included: Infinity, price: 0, per: 1 },
      },
    ],
    sourceUrl: "https://developers.cloudflare.com/workers/platform/pricing/",
    checkedAt: CHECKED,
    note: "Requests to static assets are free and unlimited, with no charge for bandwidth.",
  },
  {
    id: "render",
    name: "Render",
    kind: "backend",
    freePlan: "Free",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: [
      {
        id: "capacity",
        label: "Server capacity",
        runsOutOf: "server capacity",
        unit: "requests",
        driver: "requests",
        perDriver: 1,
        assumption: "A 0.1-CPU free instance handles ≈ 2 requests/second, ≈ 5.2M a month",
        freeLimit: 5_184_000,
        // $7/month instances have 0.5 CPU: 5× the free instance's capacity.
        paid: { type: "instances", price: 7, per: 25_920_000 },
      },
    ],
    sourceUrl: "https://render.com/pricing",
    checkedAt: CHECKED,
    note: "Free: 750 instance hours a month, sleeps after 15 min idle. Paid: $7/month per 0.5-CPU instance.",
  },
  {
    id: "vercel-functions",
    name: "Vercel Functions",
    kind: "backend",
    freePlan: "Hobby",
    paidPlan: { name: "Pro", basePrice: 20, credit: 20 },
    meters: [
      {
        id: "invocations",
        label: "Function invocations",
        runsOutOf: "free invocations",
        unit: "invocations",
        driver: "requests",
        perDriver: 1,
        assumption: "One function invocation per request",
        freeLimit: 1_000_000,
        paid: { type: "metered", included: 0, price: 0.6, per: MILLION },
      },
    ],
    sourceUrl: "https://vercel.com/pricing",
    checkedAt: CHECKED,
    note: "Pro includes a $20 monthly usage credit. CPU and memory time are billed too and not modelled here.",
  },
  {
    id: "supabase",
    name: "Supabase",
    kind: "database",
    freePlan: "Free",
    paidPlan: { name: "Pro", basePrice: 25 },
    meters: [
      {
        id: "db-size",
        label: "Database size",
        runsOutOf: "database space",
        unit: "MB",
        driver: "requests",
        perDriver: DB_STORED_KB_PER_REQUEST * KB_IN_MB,
        assumption: dbStorageAssumption,
        freeLimit: 500,
        paid: { type: "metered", included: 8_000, price: 0.125, per: 1_000 },
      },
      {
        id: "egress",
        label: "Egress",
        unit: "GB",
        driver: "requests",
        perDriver: 1 * KB_IN_GB,
        assumption: "≈ 1 KB read from the database per request",
        freeLimit: 5,
        paid: { type: "metered", included: 250, price: 0.09, per: 1 },
      },
    ],
    sourceUrl: "https://supabase.com/pricing",
    checkedAt: CHECKED,
    note: "Free projects pause after a week idle. Pro includes 8 GB disk, 250 GB egress.",
  },
  {
    id: "neon",
    name: "Neon",
    kind: "database",
    freePlan: "Free",
    paidPlan: { name: "Launch", basePrice: 0 },
    meters: [
      {
        id: "storage",
        label: "Storage",
        unit: "MB",
        driver: "requests",
        perDriver: DB_STORED_KB_PER_REQUEST * KB_IN_MB,
        assumption: dbStorageAssumption,
        freeLimit: 1_000,
        paid: { type: "metered", included: 0, price: 0.35, per: 1_000 },
      },
      {
        id: "compute",
        label: "Compute",
        runsOutOf: "compute hours",
        unit: "CU-hours",
        driver: "requests",
        perDriver: 0.05 / 3_600,
        assumption: "≈ 0.05 s of 1-CU compute per request, including idle time before it scales to zero",
        freeLimit: 100,
        paid: { type: "metered", included: 0, price: 0.106, per: 1 },
      },
    ],
    sourceUrl: "https://neon.com/pricing",
    checkedAt: CHECKED,
    note: "Launch is pay-as-you-go with no monthly minimum.",
  },
  {
    id: "upstash-redis",
    name: "Upstash Redis",
    kind: "database",
    freePlan: "Free",
    paidPlan: { name: "Pay as you go", basePrice: 0 },
    meters: [
      {
        id: "commands",
        label: "Commands",
        runsOutOf: "free commands",
        unit: "commands",
        driver: "requests",
        perDriver: 0.1,
        assumption: "≈ 1 Redis command per 10 requests (cache reads on some requests)",
        freeLimit: 500_000,
        paid: { type: "metered", included: 0, price: 0.2, per: 100_000 },
      },
    ],
    sourceUrl: "https://upstash.com/pricing/redis",
    checkedAt: CHECKED,
    note: "Free plan: 250 MB data and 10 GB bandwidth a month.",
  },
  {
    id: "gemini-flash",
    name: "Gemini 3.8 Flash",
    kind: "llm",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: tokenMeters(1.5, 7.5),
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: "2026-12-25",
    note: "Price from 1 Jan 2027: $1.50 in / $7.50 out per 1M tokens. Until 31 Dec 2026 it is $0.75 in / $3.75 out. The rate-limited free tier is not modelled.",
  },
  {
    id: "gemini-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    kind: "llm",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: tokenMeters(0.3, 2.5),
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: CHECKED,
    note: "The rate-limited free tier is not modelled.",
  },
  {
    id: "openai-nano",
    name: "GPT-5.4 nano",
    kind: "llm",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: tokenMeters(0.2, 1.25),
    sourceUrl: "https://developers.openai.com/api/docs/pricing",
    checkedAt: CHECKED,
  },
  {
    id: "claude-haiku",
    name: "Claude Haiku 5.5",
    kind: "llm",
    paidPlan: { name: "Paid", basePrice: 0 },
    meters: tokenMeters(0.1, 0.5),
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    checkedAt: CHECKED,
    note: "Price for prompts up to 100,000 tokens. The Claude API has no free tier.",
  },
];
