// Sends out Huginn and Muninn, asks Odin for counsel, and rebuilds the site.
//   node ravens/fly.mjs            -> today's report (date in RAVEN_TZ, default UTC)
//   RAVEN_DATE=2026-11-30 node ravens/fly.mjs
// Needs ANTHROPIC_API_KEY (or an `ant auth login` profile).
//
// Flow:  Huginn (today's news, web search)
//          -> Muninn: one memory flight per Huginn story, all in parallel (web search)
//          -> Muninn's overview + "on this day"
//          -> Odin's counsel (synthesis)
//          -> ravens/data/<date>.json -> site/

import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const client = new Anthropic();
const MODEL = process.env.RAVEN_MODEL || "claude-opus-5-5";
const EFFORT = process.env.RAVEN_EFFORT || "medium";
const TZ = process.env.RAVEN_TZ || "UTC";
const BETAS = ["server-side-fallback-2026-07-01"]; // re-run on a fallback model if a request is declined

const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const shift = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = process.env.RAVEN_DATE || ymd(new Date());
const YESTERDAY = shift(TODAY, -1);
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

const READER = "The reader's interests are history, culture and geopolitics. Write for a curious, well-read person who isn't a specialist: plain, specific sentences, real names and dates, no hype.";
const HONESTY = "Only report what your searches actually found. Never invent stories, quotes, figures, dates or URLs. If something is uncertain or comes from a single source, say so.";

// ---------- schemas (structured outputs) ----------
const str = { type: "string" };
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items) => ({ type: "array", items });
const SOURCE = obj({ name: str, url: str });

const HUGINN_SCHEMA = obj({
  overview: str,
  stories: arr(obj({
    headline: str,
    category: { type: "string", enum: ["geopolitics", "culture", "history"] },
    region: str,
    summary: str,
    analysis: str,
    watch: str,
    sources: arr(SOURCE),
  })),
  threads_to_watch: arr(str),
  notes: str,
});
const MEMORY_SCHEMA = obj({
  yesterday: str,
  backstory: str,
  precedent: str,
  timeline: arr(obj({ date: str, event: str })),
  sources: arr(SOURCE),
});
const MUNINN_SUMMARY_SCHEMA = obj({
  overview: str,
  on_this_day: obj({ year: str, event: str, why_it_matters: str }),
});
const MCQ = obj({ question: str, options: arr(str), answer: { type: "integer" }, explain: str });
const UPSC_LENS_SCHEMA = obj({ lenses: arr(obj({ story: { type: "integer" }, papers: arr(str), topics: arr(str), angle: str, static: str, facts: arr(str), mcq: MCQ, mains: str })) });
const FSOT_LENS_SCHEMA = obj({ lenses: arr(obj({ story: { type: "integer" }, areas: arr(str), angle: str, static: str, facts: arr(str), mcq: MCQ, essay: str })) });
const DESK_SCHEMA = (tagField) => obj({ desk: arr(obj({ headline: str, category: str, [tagField]: arr(str), summary: str, why: str, facts: arr(str), mcq: MCQ, sources: arr(SOURCE) })), notes: str });
const COUNSEL_SCHEMA = obj({
  overview: str,
  omens: arr(obj({ title: str, detail: str })),
});

// ---------- API helpers ----------
const textOf = (msg) => msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");

function checkStop(name, msg) {
  if (msg.stop_reason === "refusal") throw new Error(`${name}: request declined (${msg.stop_details?.category ?? "no category"})`);
  if (msg.stop_reason === "max_tokens") throw new Error(`${name}: ran out of output tokens`);
}

// A raven's flight: free-form research with server-side web search.
async function fly(name, system, prompt, maxSearches, maxFetches = 4) {
  const messages = [{ role: "user", content: prompt }];
  for (let turn = 0; turn < 8; turn++) {
    const msg = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 64000,
        betas: BETAS,
        fallbacks: "default",
        output_config: { effort: EFFORT },
        system,
        tools: [
          { type: "web_search_20260209", name: "web_search", max_uses: maxSearches },
          ...(maxFetches > 0 ? [{ type: "web_fetch_20260209", name: "web_fetch", max_uses: maxFetches }] : []),
        ],
        messages,
      })
      .finalMessage();
    // Server-side search loop hit its iteration limit: send the turn back and it resumes.
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    checkStop(name, msg);
    return textOf(msg);
  }
  throw new Error(`${name}: flight never finished`);
}

// Turn notes into JSON that matches a schema (no tools, so structured outputs are allowed).
async function shape(name, schema, instructions, material) {
  const msg = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: `${instructions}\n\n<material>\n${material}\n</material>` }],
  });
  checkStop(name, msg);
  return JSON.parse(textOf(msg));
}

// ---------- the ravens ----------
async function huginn() {
  log("Huginn takes flight");
  const notes = await fly(
    "Huginn",
    `You are Huginn, Odin's raven of Thought. Each morning you fly out over the world and bring back what is happening today. ${READER} ${HONESTY}`,
    `Today is ${TODAY}. Find the most significant news published or developing today across reachable outlets (Reuters, AP, BBC, Al Jazeera, The Guardian, DW, France 24, NPR, Foreign Policy, The Diplomat, and archaeology or heritage sources). Search broadly: world news, geopolitics, each major region, culture, archaeology and heritage.

Pick 7 stories: about 4-5 geopolitics, 1 culture, 1 history/archaeology/heritage. Only include stories dated today or clearly still developing today. For each one, write:
- headline, category, region
- summary: 2-3 factual sentences
- analysis: 3-4 sentences on why it matters and the forces behind it
- watch: one sentence on what to watch next
- the source names and URLs you used

Then list 5-8 short "threads to watch" and any caveats about coverage gaps.`,
    15
  );
  const out = await shape("Huginn", HUGINN_SCHEMA,
    `Convert Huginn's report into the JSON schema. Keep the wording, facts and URLs exactly as given and add nothing new. Category must be geopolitics, culture or history.`, notes);
  if (!out.stories?.length) throw new Error("Huginn came back empty-beaked");
  log(`Huginn returned ${out.stories.length} stories`);
  return { date: TODAY, ...out };
}

async function muninnMemory(story, i) {
  const notes = await fly(
    `Muninn #${i + 1}`,
    `You are Muninn, Odin's raven of Memory. Your brother Huginn reports today's news. You remember what came before it and explain today's story. ${READER} ${HONESTY}`,
    `Today is ${TODAY}; yesterday was ${YESTERDAY}. Huginn brought back this story today:

${JSON.stringify(story, null, 2)}

Don't look for new stories. Search for the memory that directly explains this one:
- yesterday: what happened in the last 24-72 hours, especially on ${YESTERDAY}, that set up today's development (2-3 sentences)
- backstory: how we got here over months or years, with key actors and turning points (3-4 sentences)
- precedent: the single best historical parallel and what it teaches (2 sentences)
- timeline: 3-5 dated milestones leading to today, oldest first, each under 12 words
- the source names and URLs you used`,
    6
  );
  return shape(`Muninn #${i + 1}`, MEMORY_SCHEMA,
    `Convert Muninn's memory into the JSON schema. Keep the wording, facts, dates and URLs exactly as given and add nothing new. Timeline oldest first.`, notes);
}

async function muninn(h) {
  log(`Muninn sends ${h.stories.length} memory flights in parallel`);
  const settled = await Promise.allSettled(h.stories.map((s, i) => muninnMemory(s, i)));
  const memories = settled.map((r, i) => {
    if (r.status === "fulfilled") return { story: i + 1, ...r.value };
    log(`Muninn #${i + 1} failed: ${r.reason?.message ?? r.reason}`);
    return null;
  }).filter(Boolean);
  if (!memories.length) throw new Error("Every Muninn flight failed");

  const summary = await shape("Muninn summary", MUNINN_SUMMARY_SCHEMA,
    `You are Muninn, raven of Memory. Today is ${TODAY}. From today's stories and the memories below, write:
- overview: 2-3 sentences on what the recent past tells us about today as a whole.
- on_this_day: one well-established historical event that happened on ${TODAY.slice(5)} or ${YESTERDAY.slice(5)} (month-day) in an earlier year, ideally one that resonates with today's stories. It must be a widely documented fact; give the year, the event in 1-2 sentences, and why it matters in 1-2 sentences.`,
    JSON.stringify({ stories: h.stories.map((s) => s.headline), memories }, null, 2));
  log(`Muninn returned ${memories.length} memories`);
  const failed = h.stories.length - memories.length;
  return { date: YESTERDAY, ...summary, memories, notes: failed ? `${failed} memory flight(s) failed and are missing today.` : "" };
}

// ---------- exam modes ----------
const EXAMS = {
  upsc: {
    who: "an experienced UPSC Civil Services coach",
    lensAsk: `For each story give: papers (from Prelims, GS1, GS2, GS3, GS4); topics (1-3, in official UPSC syllabus wording); angle (2-3 sentences on why it matters for India specifically, and say so if the link is indirect); static (the syllabus concept, treaty or institution to revise); facts (3-4 verified facts under 25 words each); mcq (one UPSC Prelims-style question, statement-based where suitable, with exactly 4 options, the 0-based answer index, and a 1-2 sentence explanation); mains (one Mains-style question with a word limit).`,
    deskAsk: `Find 5 India-relevant news items from the last 48 hours that a Civil Services aspirant should know, covering polity or governance, economy, environment or science, India's international relations, and culture or society. Prefer PIB, The Hindu, Indian Express, Down To Earth, MEA, RBI and PRS. For each give: headline; category (polity, economy, environment, science, international or culture); papers (e.g. Prelims, GS2); summary (2-3 sentences); why (2 sentences on exam relevance and the static link to revise); facts (2-4 verified, under 25 words each); mcq (exactly 4 options, 0-based answer, explanation); sources.`,
    tagField: "papers",
    lensSchema: UPSC_LENS_SCHEMA,
    // India desk budget: it ran to 65 searches/fetches when uncapped, mostly retrying
    // government sites (PIB) that block automated reading. Snippets are enough.
    deskSearches: 10,
    deskFetches: 2,
    deskBudget: "Budget: at most 10 searches and 2 page fetches. Work from search snippets; don't try to open pib.gov.in pages (they block automated reading) and don't retry a site that refused once. Stop searching as soon as you have 5 solid items.",
  },
  fsot: {
    who: "a coach for the US Foreign Service Officer Test",
    // Job Knowledge areas since the October 2025 FSOT revamp (state.gov "FSOT Updates", Sept 2025).
    lensAsk: `For each story give: areas (1-3 of the official FSOT Job Knowledge areas: "U.S. Government, History, and Society"; "World History and Geography"; "Economics"; "Mathematics and Statistics"); angle (2-3 sentences on the US policy angle, with the agencies and the laws or powers involved, and Washington's stated position if reported); static (the background concept to revise); facts (3-4 verified facts under 25 words each); mcq (one FSOT Job Knowledge-style question with exactly 4 options, the 0-based answer index, and a 1-2 sentence explanation); essay (one short policy question to argue for or against, as practice for the oral assessment).`,
    deskAsk: `Find 5 news items from the last 48 hours that an FSOT candidate should know, covering US foreign policy or the State Department, US government (Congress, courts, executive actions), the economy, US society or history, and world affairs. Prefer state.gov, congress.gov, AP, Reuters, NPR and CFR. For each give: headline; category (government, foreign-policy, economy, society or world); areas (from "U.S. Government, History, and Society", "World History and Geography", "Economics", "Mathematics and Statistics"); summary (2-3 sentences); why (2 sentences on exam relevance and the background concept); facts (2-4 verified, under 25 words each); mcq (exactly 4 options, 0-based answer, explanation); sources.`,
    tagField: "areas",
    lensSchema: FSOT_LENS_SCHEMA,
    deskSearches: 12,
    deskFetches: 4,
    deskBudget: "Budget: at most 12 searches and 4 page fetches. Stop searching as soon as you have 5 solid items.",
  },
};
const EXAM_RULES = "Accuracy matters more than anything: candidates will memorise this. Verify facts with search, use static facts only when you're certain, and make sure every multiple-choice question has exactly one defensible answer.";

async function examLens(key, h) {
  const e = EXAMS[key];
  const notes = await fly(`${key} lens`, `You are ${e.who}. ${EXAM_RULES}`,
    `Today is ${TODAY}. Write an exam lens for each of today's stories (numbered from 1):\n\n${h.stories.map((s, i) => `${i + 1}. ${s.headline}: ${s.summary}`).join("\n")}\n\n${e.lensAsk}`, 8);
  return (await shape(`${key} lens`, e.lensSchema, "Convert these exam notes into the JSON schema. Keep wording, facts and answers exactly as given; story is the 1-based story number.", notes)).lenses;
}
async function examDesk(key) {
  const e = EXAMS[key];
  const notes = await fly(`${key} desk`, `You are ${e.who} compiling a daily current-affairs desk. ${EXAM_RULES} ${HONESTY}`,
    `Today is ${TODAY}. ${e.deskAsk}\n\n${e.deskBudget}`, e.deskSearches, e.deskFetches);
  return shape(`${key} desk`, DESK_SCHEMA(e.tagField), "Convert this desk into the JSON schema. Keep wording, facts, answers and URLs exactly as given.", notes);
}
async function exams(h) {
  const keys = Object.keys(EXAMS);
  const jobs = keys.flatMap((k) => [examLens(k, h), examDesk(k)]);
  const res = await Promise.allSettled(jobs);
  const out = {};
  keys.forEach((k, j) => {
    const [lens, desk] = [res[j * 2], res[j * 2 + 1]];
    if (lens.status === "rejected") log(`${k} lens failed: ${lens.reason?.message ?? lens.reason}`);
    if (desk.status === "rejected") log(`${k} desk failed: ${desk.reason?.message ?? desk.reason}`);
    out[k] = {
      lenses: lens.status === "fulfilled" ? lens.value : [],
      desk: desk.status === "fulfilled" ? desk.value.desk : [],
      notes: desk.status === "fulfilled" ? desk.value.notes : "",
    };
  });
  return out;
}

async function odin(h, m) {
  log("Odin weighs both reports");
  return shape("Odin", COUNSEL_SCHEMA,
    `You are Odin on your high seat, hearing both ravens. ${READER}
Write:
- overview: one paragraph (4-5 sentences) on the pattern that links today's stories, drawing on both what Huginn saw and what Muninn remembered.
- omens: 3-4 cross-cutting things to watch in the days ahead. Each has a short title and a 1-2 sentence detail that names the specific stories it connects.
Use only facts that appear in the material.`,
    JSON.stringify({ huginn: h, muninn: m }, null, 2));
}

// ---------- main ----------
const h = await huginn();
const [m, exam] = await Promise.all([muninn(h), exams(h)]); // Muninn and the exam desks fly together
const c = await odin(h, m);
const data = {
  date: TODAY,
  generated_at: new Date().toISOString(),
  huginn: h,
  muninn: m,
  exam,
  counsel: {
    ...c,
    method: `Huginn searched today's news first. Muninn then flew one memory flight per story, in parallel, to find what led up to it. Odin's counsel combines both reports. Generated automatically on ${TODAY} by ${MODEL} using live web search, so check early figures against the linked sources.`,
  },
};
fs.mkdirSync(path.join(here, "data"), { recursive: true });
fs.writeFileSync(path.join(here, "data", `${TODAY}.json`), JSON.stringify(data, null, 2));
log(`Saved ravens/data/${TODAY}.json`);
buildSite();
