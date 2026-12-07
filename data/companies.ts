export const SEGMENTS = [
  "Enterprise",
  "Mid-Market",
  "SMB",
  "Strategic",
] as const;

export const STAGES = [
  "New Logo",
  "Upsell",
  "Expansion",
  "Renewal",
  "Pilot",
  "Co-Sell",
  "Land & Expand",
] as const;

export type Segment = (typeof SEGMENTS)[number];
export type Stage = (typeof STAGES)[number];
export type Tag = Segment | Stage;

export type TagTone =
  | "blue"
  | "purple"
  | "green"
  | "moss"
  | "red"
  | "orange"
  | "amber"
  | "teal"
  | "yellow"
  | "neutral";

/*
 * Keyed on string rather than `Tag`, because half the keys are no longer a
 * closed set.
 *
 * Segments are: the server validates writes against the four above. Stage
 * names are rows — `app_create_pipeline` seeds Discovery through Negotiation
 * and anybody can add their own — so a tag can be a name this map has never
 * seen. `tagTone` answers neutral for those rather than undefined, which the
 * component would have quietly defaulted anyway.
 *
 * The seven tags below the segments are the prototype's invented stage names.
 * They are kept because `scripts/seed.ts` still writes stages by those names
 * into a development database.
 */
export const TAG_TONES: Record<string, TagTone> = {
  Enterprise: "blue",
  "Mid-Market": "moss",
  SMB: "yellow",
  Strategic: "red",

  // The stages a real workspace is created with.
  Discovery: "teal",
  Qualified: "blue",
  Demo: "purple",
  Proposal: "amber",
  Negotiation: "orange",
  "Closed Won": "green",
  "Closed Lost": "red",

  "New Logo": "green",
  Upsell: "purple",
  Expansion: "green",
  Renewal: "green",
  Pilot: "orange",
  "Co-Sell": "amber",
  "Land & Expand": "teal",
};

export function tagTone(tag: string): TagTone {
  return TAG_TONES[tag] ?? "neutral";
}

export type Owner = {
  name: string;
  avatar: string;
  email: string;
  phone: string;
  role: string;
};

const AVATARS = Array.from(
  { length: 10 },
  (_, i) => `/assets/images/_common/avatars/avatar-${i + 1}.png`,
);

const OWNER_NAMES = [
  "Sarah Nguyen",
  "James Taylor",
  "Maria Keller",
  "Nia Jameson",
  "Alex Santos",
  "Mark Darnalds",
  "Drew Nash",
  "Lina Wong",
  "Jamie Fox",
  "Kate Chen",
  "Ricky Brown",
  "Hannah Mills",
  "Emma Green",
  "Oliver Chan",
  "Ava Brooks",
  "Noah Lee",
  "Grace Miller",
  "Chloe Park",
];

export const OWNERS: Owner[] = OWNER_NAMES.map((name, i) => ({
  name,
  avatar: AVATARS[i % AVATARS.length],
  email: `${name.toLowerCase().replace(" ", ".")}@crm.com`,
  phone: `+1 (202) ${String(199 + i).padStart(3, "0")}-${String(5520 + i * 37).slice(-4)}`,
  role: i % 3 === 0 ? "Senior Account Executive" : "Account Executive",
}));

export const CURRENT_USER: Owner = {
  name: "Jensen Ackles",
  avatar: "/assets/images/_common/avatars/jensen.png",
  email: "jensen.ackles@crm.com",
  phone: "+1 (202) 184-5501",
  role: "Head of Sales",
};

/*
 * `ownerByName` and `profileByName` used to live here.
 *
 * Both took a display name and returned one of the invented people above,
 * falling back to `OWNERS[0]` when nothing matched — so an unowned account
 * was rendered as Sarah Nguyen, with a derived email and a phone number
 * generated from an array index. Owners now come from the `users` row the
 * company points at, and a profile from `lib/db/people.ts`.
 *
 * `OWNERS` and `CURRENT_USER` stay because `scripts/seed.ts` turns them into
 * real rows in a development database. Nothing the application renders
 * reads them.
 */

export type Company = {
  revision?: number;
  id: string;
  name: string;
  tags: Tag[];
  owner: string;
  /*
   * The owner as a row, not just a label.
   *
   * `owner` is a display name, which is not an identity: two colleagues can
   * share one, and "Unassigned" is nobody. Clicking an owner needs the id, and
   * their face needs the avatar they actually uploaded rather than one picked
   * out of a fixture array by name.
   *
   * Optional because the records further down this file — the seed's source —
   * predate both columns. Everything the application renders comes through
   * `companyRowToView`, which always sets them.
   */
  ownerId?: number | null;
  ownerAvatar?: string | null;
  ownerEmail?: string | null;
  /*
   * The segment on its own, as well as inside `tags`.
   *
   * `tags` mixes the segment with the stages the open deals sit in, which is
   * right for rendering chips and useless for an edit form: it cannot tell
   * you which chip is the one the person is allowed to change. Optional for
   * the same reason as the fields above — the fixtures predate the column.
   */
  segment?: string | null;
  openDeals: number;
  pipelineValue: number;
  winProbability: number;
  trend: number[];
  lastInteraction: { date: string; label: string };
  /*
   * Days since the last activity, or null for an account nobody has touched
   * yet. It used to be a plain number and `companyRowToView` filled the gap
   * with 9999 — which compared as "quieter than any window" and quietly hid
   * every untouched company from the table while the sidebar still counted
   * it. "Never" is not a large number; it is a different answer.
   */
  activityDays: number | null;
  logo?: string;
};

const TREND_A = [4, 4, 10, 3, 2, 4, 7, 4, 11, 4, 11, 7, 4, 14];
const TREND_B = [4, 4, 5, 5, 2, 7, 11, 7, 5, 7, 5, 3, 7, 14];
const TREND_C = [4, 4, 10, 5, 2, 7, 11, 7, 11, 7, 11, 7, 7, 14];
const TREND_D = [4, 4, 5, 12, 5, 7, 11, 3, 11, 3, 11, 3, 7, 14];

const COMPANY_RECORDS: Omit<Company, "logo">[] = [
  {
    id: "northwind",
    name: "Northwind Studio",
    tags: ["Enterprise", "Upsell", "Expansion", "Renewal"],
    owner: "Sarah Nguyen",
    openDeals: 7,
    pipelineValue: 420000,
    winProbability: 70,
    trend: TREND_A,
    lastInteraction: { date: "2026-02-21", label: "QBR Call" },
    activityDays: 88,
  },
  {
    id: "brightline",
    name: "Brightline Agency",
    tags: ["Enterprise", "New Logo"],
    owner: "James Taylor",
    openDeals: 4,
    pipelineValue: 311242,
    winProbability: 51,
    trend: TREND_B,
    lastInteraction: { date: "2026-02-22", label: "Demo" },
    activityDays: 87,
  },
  {
    id: "harbor-co",
    name: "Harbor & Co",
    tags: ["Enterprise"],
    owner: "Maria Keller",
    openDeals: 5,
    pipelineValue: 124232,
    winProbability: 22,
    trend: TREND_C,
    lastInteraction: { date: "2026-03-12", label: "Security" },
    activityDays: 84,
  },
  {
    id: "kestrel",
    name: "Kestrel Labs",
    tags: ["Renewal"],
    owner: "Nia Jameson",
    openDeals: 2,
    pipelineValue: 221231,
    winProbability: 77,
    trend: TREND_D,
    lastInteraction: { date: "2026-03-17", label: "Legal" },
    activityDays: 81,
  },
  {
    id: "juniper",
    name: "Juniper Works",
    tags: ["Pilot"],
    owner: "Alex Santos",
    openDeals: 6,
    pipelineValue: 530111,
    winProbability: 82,
    trend: TREND_C,
    lastInteraction: { date: "2026-03-12", label: "Exec" },
    activityDays: 83,
  },
  {
    id: "meridian",
    name: "Meridian Design",
    tags: ["Strategic", "Expansion"],
    owner: "Mark Darnalds",
    openDeals: 8,
    pipelineValue: 320222,
    winProbability: 86,
    trend: TREND_C,
    lastInteraction: { date: "2026-03-15", label: "Pilot" },
    activityDays: 79,
  },
  {
    id: "oakfield",
    name: "Oakfield Partners",
    tags: ["Upsell", "Expansion", "SMB", "Pilot"],
    owner: "Drew Nash",
    openDeals: 3,
    pipelineValue: 122230,
    winProbability: 51,
    trend: TREND_B,
    lastInteraction: { date: "2026-03-18", label: "Pricing" },
    activityDays: 78,
  },
  {
    id: "pinecrest",
    name: "Pinecrest Media",
    tags: ["Enterprise", "Mid-Market"],
    owner: "Lina Wong",
    openDeals: 5,
    pipelineValue: 230112,
    winProbability: 61,
    trend: TREND_C,
    lastInteraction: { date: "2026-03-28", label: "Product" },
    activityDays: 74,
  },
  {
    id: "quarry",
    name: "Quarry Digital",
    tags: ["Mid-Market", "Upsell", "Renewal", "Co-Sell"],
    owner: "Jamie Fox",
    openDeals: 2,
    pipelineValue: 420222,
    winProbability: 38,
    trend: TREND_C,
    lastInteraction: { date: "2026-06-14", label: "Pricing" },
    activityDays: 58,
  },
  {
    id: "redwood",
    name: "Redwood Collective",
    tags: ["SMB", "Enterprise", "Expansion", "Pilot"],
    owner: "Kate Chen",
    openDeals: 8,
    pipelineValue: 112277,
    winProbability: 24,
    trend: TREND_B,
    lastInteraction: { date: "2026-06-07", label: "Renewal" },
    activityDays: 62,
  },
  {
    id: "saltmarsh",
    name: "Saltmarsh Creative",
    tags: ["Mid-Market"],
    owner: "Ricky Brown",
    openDeals: 3,
    pipelineValue: 221221,
    winProbability: 72,
    trend: TREND_C,
    lastInteraction: { date: "2026-06-18", label: "Pilot" },
    activityDays: 55,
  },
  {
    id: "tidewater",
    name: "Tidewater Consulting",
    tags: ["Land & Expand", "Expansion", "Strategic"],
    owner: "Hannah Mills",
    openDeals: 5,
    pipelineValue: 170991,
    winProbability: 55,
    trend: TREND_C,
    lastInteraction: { date: "2026-07-01", label: "Expansion" },
    activityDays: 48,
  },
  {
    id: "upland",
    name: "Upland Analytics",
    tags: ["Co-Sell", "Expansion"],
    owner: "Emma Green",
    openDeals: 9,
    pipelineValue: 139007,
    winProbability: 45,
    trend: TREND_C,
    lastInteraction: { date: "2026-07-18", label: "Renewal" },
    activityDays: 40,
  },
  {
    id: "vantage",
    name: "Vantage Build",
    tags: ["Expansion", "Land & Expand", "Renewal"],
    owner: "Oliver Chan",
    openDeals: 8,
    pipelineValue: 289921,
    winProbability: 38,
    trend: TREND_D,
    lastInteraction: { date: "2026-08-08", label: "Partner" },
    activityDays: 27,
  },
  {
    id: "willow-finch",
    name: "Willow & Finch",
    tags: ["Mid-Market", "Co-Sell"],
    owner: "Ava Brooks",
    openDeals: 4,
    pipelineValue: 333221,
    winProbability: 23,
    trend: TREND_C,
    lastInteraction: { date: "2026-08-12", label: "Discovery" },
    activityDays: 24,
  },
  {
    id: "yardline",
    name: "Yardline Events",
    tags: ["Expansion", "SMB", "Upsell", "Pilot"],
    owner: "Noah Lee",
    openDeals: 3,
    pipelineValue: 442231,
    winProbability: 44,
    trend: TREND_C,
    lastInteraction: { date: "2026-09-09", label: "Demo" },
    activityDays: 8,
  },
  {
    id: "zephyr",
    name: "Zephyr Interiors",
    tags: ["Enterprise", "Mid-Market"],
    owner: "Grace Miller",
    openDeals: 6,
    pipelineValue: 520000,
    winProbability: 24,
    trend: TREND_C,
    lastInteraction: { date: "2026-09-11", label: "Pricing" },
    activityDays: 6,
  },
  {
    id: "alder",
    name: "Alder Logistics",
    tags: ["Expansion", "Co-Sell", "Renewal", "Pilot"],
    owner: "Chloe Park",
    openDeals: 2,
    pipelineValue: 210123,
    winProbability: 52,
    trend: TREND_C,
    lastInteraction: { date: "2026-09-18", label: "QBR Call" },
    activityDays: 2,
  },
];

export const COMPANIES: Company[] = COMPANY_RECORDS.map((company) => ({
  ...company,
  logo: `/assets/images/companies/logos/${company.id}.svg`,
}));

export const SORT_OPTIONS = [
  { value: "pipelineValue", label: "Pipeline Value" },
  { value: "winProbability", label: "Win Probability" },
  { value: "openDeals", label: "Open Deals" },
  { value: "lastInteraction", label: "Last Interaction" },
  { value: "name", label: "Company Name" },
] as const;

export type SortKey = (typeof SORT_OPTIONS)[number]["value"];

export const INTERACTION_TYPES = [
  "Discovery",
  "Demo",
  "Pricing",
  "Security",
  "Legal",
  "Product",
  "Pilot",
  "Exec",
  "QBR Call",
  "Partner",
  "Renewal",
  "Expansion",
] as const;

export const ACTIVITY_WINDOWS = [7, 30, 60, 90] as const;

export type ActivityWindow = (typeof ACTIVITY_WINDOWS)[number];
