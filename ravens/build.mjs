// Builds the static site and Android-installable web app from ravens/data/*.json into site/
//   node ravens/build.mjs
// site/index.html            -> latest report
// site/archive/<date>.html   -> every report
// site/feed.xml              -> RSS of the last 30 reports; site/feed-all.xml -> every report
// site/review.html           -> Muninn's weekly review (practice questions from the last 7 reports)
// site/manifest, sw.js, icons -> the installable app shell
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFeed } from "./feed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const toJson = (o) => JSON.stringify(o).replace(/</g, "\\u003c");

// Every practice question in one report, with a stable id the pages use to remember answers.
function questionsOf(data, date) {
  const out = [];
  const href = `archive/${date}.html`;
  for (const exam of ["upsc", "fsot"]) {
    const x = data.exam?.[exam];
    if (!x) continue;
    for (const l of x.lenses || []) {
      if (!l.mcq?.options?.length) continue;
      const story = data.huginn?.stories?.[l.story - 1];
      out.push({ id: `${date}|${exam}|lens|${l.story}`, exam, date, href: `${href}#${exam}`, title: story?.headline || "Today's story",
        tags: exam === "upsc" ? l.papers : l.areas, ...pick(l.mcq) });
    }
    (x.desk || []).forEach((d, i) => {
      if (!d.mcq?.options?.length) return;
      out.push({ id: `${date}|${exam}|desk|${i}`, exam, date, href: `${href}#${exam}`, title: d.headline,
        tags: exam === "upsc" ? d.papers : d.areas, ...pick(d.mcq) });
    });
  }
  return out;
}
const pick = (q) => ({ question: q.question, options: q.options, answer: Number(q.answer), explain: q.explain });

export function buildSite(outDir = path.join(root, "site")) {
  const dataDir = path.join(here, "data");
  const dates = fs.readdirSync(dataDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).sort().reverse();
  if (!dates.length) throw new Error("No reports in ravens/data yet");
  const readData = (d) => JSON.parse(fs.readFileSync(path.join(dataDir, `${d}.json`), "utf8"));
  const template = fs.readFileSync(path.join(here, "template.html"), "utf8");
  fs.mkdirSync(path.join(outDir, "archive"), { recursive: true });

  const render = (date, base) => {
    const data = readData(date);
    data.archive = dates;
    data.base = base;
    return template.replaceAll("__BASE__", base).replace("__DATA__", () => toJson(data));
  };
  fs.writeFileSync(path.join(outDir, "index.html"), render(dates[0], ""));
  for (const d of dates) fs.writeFileSync(path.join(outDir, "archive", `${d}.html`), render(d, "../"));

  // Weekly review: the last 7 reports.
  const week = dates.slice(0, 7);
  const questions = week.flatMap((d) => questionsOf(readData(d), d));
  const review = fs.readFileSync(path.join(here, "review.html"), "utf8");
  fs.writeFileSync(path.join(outDir, "review.html"), review.replace("__DATA__", () => toJson({ dates: week, questions })));

  // RSS: the full text of each report. SITE_URL overrides the address (feeds need absolute links).
  const site = (process.env.SITE_URL || "https://krishna2752.github.io/ravens/").replace(/\/?$/, "/");
  const all = dates.map((date) => ({ date, data: readData(date) }));
  fs.writeFileSync(path.join(outDir, "feed.xml"), buildFeed(all.slice(0, 30), site));
  fs.writeFileSync(path.join(outDir, "feed-all.xml"), buildFeed(all, site));

  // App shell.
  for (const f of fs.readdirSync(path.join(here, "static"))) fs.copyFileSync(path.join(here, "static", f), path.join(outDir, f));
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "");
  console.log(`Built site/ with ${dates.length} report(s); latest ${dates[0]}; weekly review has ${questions.length} questions`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildSite();
