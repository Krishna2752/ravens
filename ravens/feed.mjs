// RSS 2.0 feed of the ravens' reports: one item per day, with the whole report as HTML
// (Odin's counsel, every story with Muninn's memory and sources, on this day, and both exam desks;
// practice-question answers are listed at the end of each item so they don't spoil the questions).
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
const p = (label, text) => (text ? `<p>${label ? `<b>${esc(label)}</b> ` : ""}${esc(text)}</p>` : "");
const links = (sources) =>
  (sources || []).filter((s) => /^https?:/.test(s?.url || ""))
    .map((s) => `<a href="${esc(s.url)}">${esc(s.name || new URL(s.url).hostname)}</a>`).join(" · ");
const LETTERS = "ABCD";

function reportHtml(d, url) {
  const stories = d.huginn?.stories || [];
  const memOf = (i) => (d.muninn?.memories || []).find((m) => Number(m.story) === i + 1);
  const answers = [];
  const mcq = (q, label) => {
    if (!q?.options?.length) return "";
    answers.push(`<li><b>${esc(label)}:</b> ${LETTERS[Number(q.answer)] || "?"}. ${esc(q.options[Number(q.answer)])}${q.explain ? ` — ${esc(q.explain)}` : ""}</li>`);
    return `<p><b>Practice (${esc(label)}):</b> ${esc(q.question)}</p><ol type="A">${q.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ol>`;
  };
  const c = d.counsel || {};
  let h = `<h2>Odin's counsel</h2>${p("", c.overview)}`;
  if (c.omens?.length) h += `<ul>${c.omens.map((o) => `<li><b>${esc(o.title)}</b>: ${esc(o.detail)}</li>`).join("")}</ul>`;

  stories.forEach((s, i) => {
    const m = memOf(i);
    h += `<hr><h2>${i + 1}. ${esc(s.headline)}</h2><p><i>${esc([s.category, s.region].filter(Boolean).join(" · "))}</i></p>`;
    h += `<h3>Huginn: today</h3>${p("", s.summary)}${p("", s.analysis)}${p("What to watch:", s.watch)}`;
    if (s.sources?.length) h += `<p>Sources: ${links(s.sources)}</p>`;
    if (m) {
      h += `<h3>Muninn: the memory</h3>${p("Yesterday:", m.yesterday)}${p("Backstory:", m.backstory)}${p("Precedent:", m.precedent)}`;
      if (m.timeline?.length) h += `<ul>${m.timeline.map((t) => `<li><b>${esc(t.date)}</b>: ${esc(t.event)}</li>`).join("")}</ul>`;
      if (m.sources?.length) h += `<p>Sources: ${links(m.sources)}</p>`;
    }
    const u = d.exam?.upsc?.lenses?.find((l) => Number(l.story) === i + 1);
    const f = d.exam?.fsot?.lenses?.find((l) => Number(l.story) === i + 1);
    if (u) h += `<h3>UPSC lens (${esc((u.papers || []).join(", "))})</h3>${p("", u.angle)}${p("Revise:", u.static)}${mcq(u.mcq, `UPSC, story ${i + 1}`)}${p("Mains:", u.mains)}`;
    if (f) h += `<h3>FSOT lens (${esc((f.areas || []).join(", "))})</h3>${p("", f.angle)}${p("Revise:", f.static)}${mcq(f.mcq, `FSOT, story ${i + 1}`)}${p("Argue:", f.essay)}`;
  });

  const t = d.muninn?.on_this_day;
  if (t) h += `<hr><h2>On this day: ${esc(t.year)}</h2>${p("", t.event)}${p("Why it matters:", t.why_it_matters)}`;

  for (const [k, name] of [["upsc", "UPSC India desk"], ["fsot", "FSOT Washington desk"]]) {
    const desk = d.exam?.[k]?.desk || [];
    if (!desk.length) continue;
    h += `<hr><h2>${name}</h2>`;
    desk.forEach((it, j) => {
      const tags = (k === "upsc" ? it.papers : it.areas) || [];
      h += `<h3>${esc(it.headline)}</h3><p><i>${esc(tags.join(", "))}</i></p>${p("", it.summary)}${p("Why it matters:", it.why)}`;
      if (it.facts?.length) h += `<ul>${it.facts.map((x) => `<li>${esc(typeof x === "string" ? x : JSON.stringify(x))}</li>`).join("")}</ul>`;
      h += mcq(it.mcq, `${k.toUpperCase()} desk ${j + 1}`);
      if (it.sources?.length) h += `<p>Sources: ${links(it.sources)}</p>`;
    });
  }

  if (answers.length) h += `<hr><h2>Answers</h2><ul>${answers.join("")}</ul>`;
  h += `<p><a href="${esc(url)}">Read this report on the site</a> (with the ravens, filters and saved answers).</p>`;
  return h;
}

// reports: [{date, data}] newest first. site: absolute URL ending in "/".
export function buildFeed(reports, site) {
  const day = (date) => new Date(`${date}T00:30:00Z`).toUTCString();
  const items = reports.map(({ date, data }) => {
    const url = `${site}archive/${date}.html`;
    const s = data.huginn?.stories || [];
    const pretty = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const title = `${pretty}: ${s[0]?.headline || "The ravens' report"}${s.length > 1 ? ` (+${s.length - 1} more)` : ""}`;
    const pub = data.generated_at && !isNaN(Date.parse(data.generated_at)) ? new Date(data.generated_at).toUTCString() : day(date);
    return `  <item>
    <title>${esc(title)}</title>
    <link>${esc(url)}</link>
    <guid isPermaLink="true">${esc(url)}</guid>
    <pubDate>${pub}</pubDate>
${[...new Set(s.map((x) => x.category).filter(Boolean))].map((c) => `    <category>${esc(c)}</category>`).join("\n")}
    <description>${esc(data.counsel?.overview || s.map((x) => x.headline).join(" · "))}</description>
    <content:encoded>${cdata(reportHtml(data, url))}</content:encoded>
  </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Huginn &amp; Muninn</title>
  <link>${esc(site)}</link>
  <atom:link href="${esc(site)}feed.xml" rel="self" type="application/rss+xml"/>
  <description>Odin's ravens' daily report on geopolitics, culture and history: today's news with yesterday's memory, plus UPSC and FSOT study lenses.</description>
  <language>en</language>
  <image><url>${esc(site)}icon-192.png</url><title>Huginn &amp; Muninn</title><link>${esc(site)}</link></image>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
  <ttl>720</ttl>
${items.join("\n")}
</channel>
</rss>
`;
}
