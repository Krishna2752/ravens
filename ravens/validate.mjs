// Checks a daily report before it's published.
//   node ravens/validate.mjs ravens/data/2026-11-30.json
// Exits 1 and lists problems if anything is wrong.
import fs from "node:fs";

const file = process.argv[2];
if (!file) { console.error("usage: node ravens/validate.mjs <report.json>"); process.exit(2); }
let d;
try { d = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error(`Not valid JSON: ${e.message}`); process.exit(1); }

const errs = [], warns = [];
const need = (cond, msg) => { if (!cond) errs.push(msg); };
const str = (v) => typeof v === "string" && v.trim().length > 0;
const url = (u) => /^https?:\/\/\S+$/.test(u || "");
const sources = (where, arr) => (arr || []).forEach((s, i) => need(str(s.name) && url(s.url), `${where}: source ${i + 1} needs a name and an http(s) URL`));
const mcq = (where, q) => {
  if (!q) { warns.push(`${where}: no practice question`); return; }
  need(str(q.question), `${where}: MCQ has no question`);
  need(Array.isArray(q.options) && q.options.length === 4 && q.options.every(str), `${where}: MCQ needs exactly 4 non-empty options`);
  need(Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 3, `${where}: MCQ answer must be an index 0-3`);
  need(str(q.explain), `${where}: MCQ needs an explanation`);
  if (q.options && new Set(q.options).size !== q.options.length) errs.push(`${where}: MCQ has duplicate options`);
};

need(/^\d{4}-\d{2}-\d{2}$/.test(d.date || ""), "date must be YYYY-MM-DD");
if (file.includes(d.date) === false) warns.push(`file name doesn't contain the report date ${d.date}`);

const H = d.huginn || {};
need(str(H.overview), "huginn.overview missing");
need(Array.isArray(H.stories) && H.stories.length >= 3, "huginn needs at least 3 stories");
(H.stories || []).forEach((s, i) => {
  const w = `huginn story ${i + 1}`;
  need(["geopolitics", "culture", "history"].includes(s.category), `${w}: category must be geopolitics, culture or history`);
  ["headline", "region", "summary", "analysis"].forEach((k) => need(str(s[k]), `${w}: ${k} missing`));
  if (!str(s.watch)) warns.push(`${w}: no 'watch' line`);
  need((s.sources || []).length > 0, `${w}: needs at least one source`);
  sources(w, s.sources);
});

const M = d.muninn || {};
const n = (H.stories || []).length;
(M.memories || []).forEach((m, i) => {
  const w = `muninn memory ${i + 1}`;
  need(Number.isInteger(m.story) && m.story >= 1 && m.story <= n, `${w}: story must be 1..${n}`);
  ["yesterday", "backstory"].forEach((k) => need(str(m[k]), `${w}: ${k} missing`));
  (m.timeline || []).forEach((t, j) => need(str(t.date) && str(t.event), `${w}: timeline item ${j + 1} needs date and event`));
  sources(w, m.sources);
  if (/\bI (could not|couldn't|did not|didn't)\b/.test(`${m.yesterday} ${m.backstory}`)) warns.push(`${w}: first-person caveat; rewrite for readers`);
});
if (!(M.memories || []).length) warns.push("muninn has no memories");
if (!M.on_this_day) warns.push("muninn has no 'on this day'");

for (const exam of ["upsc", "fsot"]) {
  const x = d.exam?.[exam];
  if (!x) { warns.push(`no ${exam} exam data`); continue; }
  (x.lenses || []).forEach((l) => {
    const w = `${exam} lens ${l.story}`;
    need(Number.isInteger(l.story) && l.story >= 1 && l.story <= n, `${w}: story must be 1..${n}`);
    need(str(l.angle), `${w}: angle missing`);
    mcq(w, l.mcq);
  });
  (x.desk || []).forEach((it, i) => {
    const w = `${exam} desk ${i + 1}`;
    ["headline", "summary", "why"].forEach((k) => need(str(it[k]), `${w}: ${k} missing`));
    mcq(w, it.mcq);
    sources(w, it.sources);
  });
}

const C = d.counsel || {};
need(str(C.overview), "counsel.overview missing");
if (!(C.omens || []).length) warns.push("counsel has no omens");

warns.forEach((w) => console.log(`warning: ${w}`));
if (errs.length) { errs.forEach((e) => console.error(`error: ${e}`)); console.error(`\n${errs.length} problem(s) found.`); process.exit(1); }
console.log(`OK: ${n} stories, ${(M.memories || []).length} memories, ${["upsc", "fsot"].map((k) => `${k} ${(d.exam?.[k]?.lenses || []).length}+${(d.exam?.[k]?.desk || []).length}`).join(", ")}`);
