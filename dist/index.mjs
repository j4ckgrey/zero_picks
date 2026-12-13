import{fileURLToPath as __sdk_f}from'node:url';import{dirname as __sdk_d}from'node:path';const __filename=__sdk_f(import.meta.url);const __dirname=__sdk_d(__filename);

// ../zero_addon_sdk/src/manifest.ts
var SDK_PROTOCOL_VERSION = 3;

// ../zero_addon_sdk/src/addon.ts
function defineAddon(def) {
  return {
    manifest: def.manifest,
    async register(host2) {
      const { resources: resources2 = {}, actions = {}, routes = {}, services = {}, api } = await def.setup(host2);
      const sdk = def.manifest.zero.sdk ?? Math.min(2, SDK_PROTOCOL_VERSION);
      return { sdk, manifest: def.manifest, resources: resources2, actions, routes, services, ...api !== void 0 ? { api } : {} };
    }
  };
}

// src/rank.ts
var keyOf = (kind, id) => `${kind}:${id}`;
var kindOf = (t, fallback) => t.media_type === "tv" ? "tv" : t.media_type === "movie" ? "movie" : fallback;
function quality(t) {
  const avg = t.vote_average ?? 0;
  const q = Math.max(0.1, Math.min(1, (avg - 4) / 4));
  return (t.vote_count ?? 0) < 50 ? q * 0.5 : q;
}
function onlyKind(lists, kind) {
  return kind ? lists.map((l) => ({ ...l, results: l.results.filter((t) => kindOf(t, l.kind) === kind) })) : lists;
}
function rank(lists, exclude, limit, perSeed = 4) {
  const byKey = /* @__PURE__ */ new Map();
  for (const list of lists) {
    const n = list.results.length;
    list.results.forEach((t, i) => {
      if (t.adult) return;
      const kind = kindOf(t, list.kind);
      const key = keyOf(kind, t.id);
      if (exclude.has(key)) return;
      const vote = list.weight * (1 - 0.8 * i / Math.max(1, n));
      let c = byKey.get(key);
      if (!c) {
        c = { key, kind, title: t, score: 0, seed: list.seed, voters: [], votes: /* @__PURE__ */ new Map() };
        byKey.set(key, c);
      }
      c.votes.set(list.seed, (c.votes.get(list.seed) ?? 0) + vote);
    });
  }
  const scored = [];
  for (const c of byKey.values()) {
    let total = 0;
    for (const v of c.votes.values()) total += v;
    if (total <= 0) continue;
    const voters = [...c.votes].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([seed]) => seed);
    scored.push({ key: c.key, kind: c.kind, title: c.title, seed: voters[0], voters, score: total * quality(c.title) });
  }
  scored.sort((a, b) => b.score - a.score);
  const out = [];
  const later = [];
  const perSeedCount = /* @__PURE__ */ new Map();
  for (const c of scored) {
    const used = perSeedCount.get(c.seed) ?? 0;
    if (used >= perSeed) {
      later.push(c);
      continue;
    }
    perSeedCount.set(c.seed, used + 1);
    out.push(c);
    if (out.length >= limit) return out;
  }
  return [...out, ...later].slice(0, limit);
}
var IMG = "https://image.tmdb.org/t/p";
var GENRES = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Science Fiction",
  10770: "TV Movie",
  53: "Thriller",
  10752: "War",
  37: "Western",
  10759: "Action & Adventure",
  10762: "Kids",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10766: "Soap",
  10767: "Talk",
  10768: "War & Politics"
};
function toMeta(kind, t) {
  const date = t.release_date || t.first_air_date || "";
  const year = /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : void 0;
  return {
    id: `tmdb:${t.id}`,
    type: kind === "tv" ? "series" : "movie",
    name: t.title ?? t.name ?? "",
    ...t.overview ? { description: t.overview } : {},
    ...t.poster_path ? { poster: `${IMG}/w500${t.poster_path}` } : {},
    ...t.backdrop_path ? { background: `${IMG}/w1280${t.backdrop_path}` } : {},
    ...year ? { year, releaseInfo: String(year) } : {},
    genres: (t.genre_ids ?? []).map((g) => GENRES[g]).filter((g) => !!g),
    ...t.vote_average ? { imdbRating: Math.round(t.vote_average * 10) / 10 } : {}
  };
}

// src/taste.ts
var DAY = 864e5;
function parseTaste(raw) {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  const titles = v?.titles;
  return Array.isArray(titles) ? titles.filter((t) => t && typeof t.id === "string") : [];
}
var DISMISSED = -3;
function weigh(t, now = Date.now()) {
  const last = t.lastPlayed ? Date.parse(t.lastPlayed) : NaN;
  const age = Number.isFinite(last) ? Math.max(0, (now - last) / DAY) : 365;
  if (t.dismissed) return { title: t, weight: DISMISSED, age };
  const finished = t.plays > 0 || t.progress >= 0.9;
  let w = 0;
  if (t.type === "movie") {
    if (finished) w += 1.5 + 0.3 * Math.min(3, Math.max(0, t.plays - 1));
    else if (t.progress >= 0.25) w += age < 14 ? 0.6 : -0.3;
    else if (t.progress > 0) w += age < 3 ? 0.2 : -1;
  } else {
    if (t.plays > 0) w += 0.8 + 0.5 * Math.log2(1 + t.plays);
    else if (t.progress >= 0.25) w += age < 14 ? 0.4 : -0.2;
    else if (t.progress > 0) w += age < 3 ? 0.1 : -0.8;
  }
  if (t.favorite) w += 2;
  if (typeof t.rating === "number") w += (t.rating - 6) / 2;
  if (w > 0) w *= Math.max(0.2, Math.pow(0.5, age / 180));
  return { title: t, weight: w, age };
}
function seeds(titles, limit, now = Date.now()) {
  return titles.map((t) => weigh(t, now)).filter((w) => w.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, limit);
}
function dismissed(titles, limit, now = Date.now()) {
  return titles.filter((t) => t.dismissed).slice(0, limit).map((t) => weigh(t, now));
}
function likedHow(t) {
  if (t.favorite || typeof t.rating === "number" && t.rating >= 8) return "loved";
  return t.plays > 0 || t.progress >= 0.9 ? "finished" : "watched";
}
function becauseSeed(titles, now = Date.now()) {
  const day = Math.floor(now / DAY);
  const recent = (type) => titles.filter((t) => type === "series" === (t.type === "series")).map((t) => weigh(t, now)).filter((w) => w.weight >= 0.8).sort((a, b) => a.age - b.age).slice(0, 5);
  const [first, second] = day % 2 ? [recent("series"), recent("movie")] : [recent("movie"), recent("series")];
  const pool = first.length ? first : second;
  return pool.length ? pool[Math.floor(day / 2) % pool.length] : null;
}

// src/tmdb.ts
var host = null;
function setTmdbHost(h) {
  host = h;
}
async function get(path, query) {
  const body = await host?.services.tmdb(path, query).catch(() => null);
  return body && typeof body === "object" ? body : null;
}
var lang = (locale) => locale && /^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ? locale : "en";
async function recommendations(kind, id, locale) {
  const body = await get(`/${kind}/${id}/recommendations`, { language: lang(locale), page: "1" });
  return body?.results ?? [];
}
async function similar(kind, id, locale) {
  const body = await get(`/${kind}/${id}/similar`, { language: lang(locale), page: "1" });
  return body?.results ?? [];
}
async function trending(locale) {
  const body = await get(`/trending/all/week`, { language: lang(locale) });
  return (body?.results ?? []).filter((r) => r.media_type === "movie" || r.media_type === "tv");
}
async function findByImdb(imdbId) {
  const body = await get(
    `/find/${imdbId}`,
    { external_source: "imdb_id" }
  );
  const movie = body?.movie_results?.[0];
  if (movie) return { kind: "movie", id: movie.id };
  const tv = body?.tv_results?.[0];
  return tv ? { kind: "tv", id: tv.id } : null;
}
async function details(kind, id, locale) {
  const body = await get(`/${kind}/${id}`, { language: lang(locale) });
  if (!body) return null;
  const minutes = kind === "movie" ? body.runtime : body.episode_run_time?.[0] ?? body.last_episode_to_air?.runtime;
  return { name: body.title ?? body.name ?? null, runtime: typeof minutes === "number" && minutes > 0 ? minutes : null };
}
async function tmdbWorks() {
  return !!await get("/configuration", {});
}

// src/sources.ts
var kindOfTitle = (t) => t.type === "series" ? "tv" : "movie";
async function tmdbOf(kind, id, tmdbId) {
  const direct = tmdbId ?? (id.startsWith("tmdb:") ? id.slice(5) : void 0);
  if (direct && /^\d+$/.test(direct)) return { kind, id: Number(direct) };
  if (/^tt\d+$/.test(id)) return findByImdb(id);
  return null;
}
function skipped(titles, exclude) {
  const out = /* @__PURE__ */ new Set();
  for (const t of titles) {
    const id = t.tmdbId ?? (t.id.startsWith("tmdb:") ? t.id.slice(5) : void 0);
    if (id) out.add(keyOf(kindOfTitle(t), id));
  }
  for (const raw of typeof exclude === "string" ? exclude.split(",") : []) {
    const m = /^tmdb:(?:(movie|tv):)?(\d+)$/.exec(raw.trim());
    if (!m) continue;
    for (const kind of m[1] ? [m[1]] : ["movie", "tv"]) out.add(keyOf(kind, m[2]));
  }
  return out;
}
async function listsFor(weighed, locale, skip) {
  return Promise.all(
    weighed.map(async (w) => {
      const ref = await tmdbOf(kindOfTitle(w.title), w.title.id, w.title.tmdbId);
      if (!ref) return null;
      skip.add(keyOf(ref.kind, ref.id));
      let results = await recommendations(ref.kind, ref.id, locale);
      if (results.length < 8) results = [...results, ...await similar(ref.kind, ref.id, locale)];
      return { seed: w.title.id, weight: w.weight, kind: ref.kind, results };
    })
  ).then((lists) => lists.filter((l) => !!l));
}
async function tasteLists(titles, seedCount, locale, skip) {
  const half = Math.ceil(seedCount / 2);
  const top = [
    ...seeds(titles.filter((t) => t.type !== "series"), half),
    ...seeds(titles.filter((t) => t.type === "series"), half)
  ];
  const lists = await listsFor([...top, ...dismissed(titles, seedCount)], locale, skip);
  return { top, lists };
}

// src/tonight.ts
var PICKS = 5;
var CANDIDATES = 10;
var SEEDS = 12;
async function seedName(t, locale) {
  const ref = await tmdbOf(kindOfTitle(t), t.id, t.tmdbId);
  return ref ? (await details(ref.kind, ref.id, locale))?.name ?? null : null;
}
function whyLine(reasons) {
  const [a, b] = reasons;
  if (!a) return "Picked for your taste";
  if (!b) return `Because you ${a.how} ${a.name}`;
  return a.how === b.how ? `Because you ${a.how} ${a.name} and ${b.name}` : `Because you ${a.how} ${a.name} and ${b.how} ${b.name}`;
}
async function why(r, byId, locale) {
  const voters = r.voters.map((id) => byId.get(id)).filter((t) => !!t).slice(0, 2);
  const named = await Promise.all(voters.map(async (t) => ({ how: likedHow(t), name: await seedName(t, locale) })));
  return whyLine(named.filter((n) => !!n.name));
}
function kindExtra(raw) {
  return raw === "movie" ? "movie" : raw === "series" ? "tv" : void 0;
}
async function tonight(titles, skip, maxMinutes, locale, kind) {
  const { top, lists } = await tasteLists(titles, SEEDS, locale, skip);
  const wanted = onlyKind(lists, kind);
  let cold = !top.length;
  let candidates = cold ? [] : rank(wanted, skip, CANDIDATES, 2);
  if (!candidates.length) {
    cold = true;
    candidates = rank(onlyKind([{ seed: "trending", weight: 1, kind: "movie", results: await trending(locale) }, ...lists], kind), skip, CANDIDATES, CANDIDATES);
  }
  const timed = await Promise.all(candidates.map(async (r) => ({ r, runtime: (await details(r.kind, r.title.id, locale))?.runtime ?? null })));
  const fit = timed.filter(({ runtime }) => !maxMinutes || runtime !== null && runtime <= maxMinutes).slice(0, PICKS);
  const byId = new Map(titles.map((t) => [t.id, t]));
  const metas = await Promise.all(
    fit.map(async ({ r, runtime }) => ({
      ...toMeta(r.kind, r.title),
      why: cold ? "Popular this week" : await why(r, byId, locale),
      ...runtime ? { runtime } : {}
    }))
  );
  return { metas };
}

// src/resources.ts
var ROW = 30;
var SEEDS2 = 12;
async function forYou(titles, skip, locale) {
  const { top, lists } = await tasteLists(titles, SEEDS2, locale, skip);
  const hot = await trending(locale);
  const row = (kind) => {
    const own = onlyKind(lists, kind);
    const hasSeeds = top.some((w) => kindOfTitle(w.title) === kind);
    const popular = { seed: "trending", weight: hasSeeds ? 0.3 : 1, kind, results: hot.filter((t) => kindOf(t, kind) === kind) };
    return rank([...own, popular], skip, ROW, hasSeeds ? 4 : ROW);
  };
  const [movies, shows] = [row("movie"), row("tv")];
  const metas = [];
  for (let i = 0; metas.length < ROW && (i < movies.length || i < shows.length); i++) {
    if (movies[i]) metas.push(toMeta(movies[i].kind, movies[i].title));
    if (shows[i] && metas.length < ROW) metas.push(toMeta(shows[i].kind, shows[i].title));
  }
  return { metas };
}
var BECAUSE = {
  en: (t) => `Because you watched ${t}`,
  de: (t) => `Weil du ${t} geschaut hast`,
  es: (t) => `Porque viste ${t}`,
  fr: (t) => `Parce que vous avez regard\xE9 ${t}`,
  it: (t) => `Perch\xE9 hai guardato ${t}`,
  nl: (t) => `Omdat je ${t} hebt gekeken`,
  pt: (t) => `Porque voc\xEA assistiu ${t}`,
  zh: (t) => `\u56E0\u4E3A\u4F60\u770B\u8FC7\u300A${t}\u300B`
};
async function because(titles, skip, locale) {
  const seed = becauseSeed(titles);
  if (!seed) return { metas: [] };
  const ref = await tmdbOf(kindOfTitle(seed.title), seed.title.id, seed.title.tmdbId);
  if (!ref) return { metas: [] };
  const [list, ...against] = await listsFor([seed, ...dismissed(titles, SEEDS2)], locale, skip);
  if (!list?.results.length || list.seed !== seed.title.id) return { metas: [] };
  const metas = rank([list, ...against], skip, 20, 20).map((r) => toMeta(r.kind, r.title));
  const name = (await details(ref.kind, ref.id, locale))?.name;
  const lang2 = (locale ?? "en").split("-")[0];
  return { metas, ...name ? { name: (BECAUSE[lang2] ?? BECAUSE.en)(name) } : {} };
}
async function like(kind, rawId, skip, locale) {
  const id = typeof rawId === "string" ? rawId : "";
  const ref = id ? await tmdbOf(kind, id) : null;
  if (!ref) return { metas: [] };
  skip.add(keyOf(ref.kind, ref.id));
  let results = await recommendations(ref.kind, ref.id, locale);
  if (results.length < 8) results = [...results, ...await similar(ref.kind, ref.id, locale)];
  return { metas: rank([{ seed: id, weight: 1, kind: ref.kind, results }], skip, 20, 20).map((r) => toMeta(r.kind, r.title)) };
}
var resources = {
  catalog: async ({ id, extra, context }) => {
    const titles = parseTaste(extra.taste);
    const skip = skipped(titles, extra.exclude);
    const locale = context?.user?.locale;
    switch (id) {
      case "for-you":
        return forYou(titles, skip, locale);
      case "tonight":
        return tonight(titles, skip, Number(extra.maxMinutes) || void 0, locale, kindExtra(extra.kind));
      case "because":
        return because(titles, skip, locale);
      case "like-movie":
        return like("movie", extra.like, skip, locale);
      case "like-series":
        return like("tv", extra.like, skip, locale);
      default:
        return { metas: [] };
    }
  }
};

// manifest.json
var manifest_default = {
  id: "zero.picks",
  name: "Picks",
  version: "1.2.1",
  description: "Recommendations from what you watch: Top picks for you, Pick for tonight, Because you watched\u2026, and More like this on every movie and show, including titles you don't have yet.",
  provides: { recommendations: ["movies", "series"] },
  resources: ["catalog"],
  types: ["movie", "series"],
  catalogs: [
    {
      id: "for-you",
      type: "movie",
      name: "Top picks for you",
      names: { en: "Top picks for you", de: "Top-Tipps f\xFCr dich", es: "Lo mejor para ti", fr: "Nos choix pour vous", it: "Scelti per te", nl: "Topkeuzes voor jou", pt: "Escolhas para voc\xEA", zh: "\u4E3A\u4F60\u7CBE\u9009" },
      extra: ["taste"]
    },
    {
      id: "tonight",
      type: "movie",
      name: "Pick for tonight",
      names: { en: "Pick for tonight", de: "Tipp f\xFCr heute Abend", es: "Para esta noche", fr: "Pour ce soir", it: "Da vedere stasera", nl: "Tip voor vanavond", pt: "Para hoje \xE0 noite", zh: "\u4ECA\u665A\u770B\u4EC0\u4E48" },
      extra: ["taste"]
    },
    {
      id: "because",
      type: "movie",
      name: "Because you watched",
      names: { en: "Because you watched", de: "Weil du es geschaut hast", es: "Porque lo viste", fr: "Parce que vous l'avez regard\xE9", it: "Perch\xE9 l'hai guardato", nl: "Omdat je het hebt gekeken", pt: "Porque voc\xEA assistiu", zh: "\u56E0\u4E3A\u4F60\u770B\u8FC7" },
      extra: ["taste"]
    },
    { id: "like-movie", type: "movie", name: "More like this", extra: ["taste", "like"] },
    { id: "like-series", type: "series", name: "More like this", extra: ["taste", "like"] }
  ],
  zero: {
    kind: "picks",
    sdk: 3,
    repo: "j4ckgrey/zero_picks",
    branch: "main",
    bundlePath: "dist/index.mjs",
    actions: [{ id: "status" }],
    ui: {
      card: [
        { kind: "status", id: "status", title: "Status", source: "status" }
      ]
    }
  }
};

// src/plugin.ts
async function status() {
  const ok = await tmdbWorks();
  return {
    ok: true,
    items: [
      ok ? { label: "TMDB", value: "Connected through the server", tone: "success" } : { label: "TMDB", value: "The server's TMDB doesn't answer \u2014 rows stay empty", tone: "warning" }
    ]
  };
}
var addon = defineAddon({
  manifest: manifest_default,
  async setup(host2) {
    setTmdbHost(host2);
    return {
      resources,
      actions: { status: async () => status() }
    };
  }
});
var manifest = addon.manifest;
var register = addon.register;
export {
  addon,
  manifest,
  register
};
