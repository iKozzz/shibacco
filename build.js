#!/usr/bin/env node
/*
 * Офлайн-сборка базы для фронтенда Shibacco (чистый Node.js, без npm-зависимостей и Python).
 *
 * Препроцессит tobacco_flavors.json (mixgen.js -> loadDb) в компактный data.json.
 * JS и CSS не требуют сборки — браузер сразу грузит app.js, generator.js и style.css.
 *
 * Запуск: node build.js   (или npm run build)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const { loadDb, compatMatrix, CLASSIC, CLASH, G } = require("./mixgen.js");

const HERE = __dirname;
const RAW_DB_PATH = path.join(HERE, "tobacco_flavors.json");
const STRENGTHS = ["", "лёгкий", "средний", "крепкий"];

function buildDoc(db) {
  const brandCount = new Map();
  for (const row of db) brandCount.set(row.brand, (brandCount.get(row.brand) || 0) + 1);
  // Стабильная сортировка по убыванию частоты; при равенстве — порядок первого появления (Map)
  const brands = Array.from(brandCount.entries())
    .sort((a, b) => b[1] - a[1])
    .map((e) => e[0]);
  const brandIdx = new Map(brands.map((b, i) => [b, i]));

  const tagCount = new Map();
  for (const row of db) {
    for (const t of row.tagset) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  }
  const tags = G.slice();
  const tagIdx = new Map(tags.map((t, i) => [t, i]));

  const ingSet = new Set();
  for (const row of db) {
    for (const s of row.ings) ingSet.add(s);
    for (const s of row.name_ings) ingSet.add(s);
  }
  const ingVocab = Array.from(ingSet).sort();
  const ingIdx = new Map(ingVocab.map((s, i) => [s, i]));

  const strIdx = new Map(STRENGTHS.map((s, i) => [s, i]));

  function pairIndices(pairs) {
    const seen = new Set();
    const out = [];
    for (const pair of pairs) {
      const uniq = Array.from(new Set(pair));
      if (!uniq.every((s) => ingIdx.has(s))) continue;
      const idx = uniq.map((s) => ingIdx.get(s)).sort((a, b) => a - b);
      const key = idx.join(",");
      if (!seen.has(key)) {
        seen.add(key);
        out.push(idx);
      }
    }
    out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    return out;
  }

  const items = db.map((r) => {
    let tagMask = 0;
    for (const t of r.tagset) tagMask |= 1 << tagIdx.get(t);
    const ings = Array.from(r.ings, (s) => ingIdx.get(s)).sort((a, b) => a - b);
    const nameIngs = Array.from(r.name_ings, (s) => ingIdx.get(s)).sort((a, b) => a - b);
    const strength = r.strength || "";
    const flags = (r.composite ? 1 : 0) | (r.alone ? 2 : 0) | ((r.n_ings | 0) << 2);
    return [
      tagMask,
      ings,
      nameIngs,
      brandIdx.get(r.brand),
      r.line,
      strIdx.has(strength) ? strIdx.get(strength) : 0,
      flags,
      r.flavor,
      r.short,
      r.display,
      (r.description || "").slice(0, 220),
    ];
  });

  return {
    v: 1,
    tags,
    ings: ingVocab,
    strengths: STRENGTHS,
    compat: compatMatrix(),
    classic: pairIndices(CLASSIC),
    clash: pairIndices(CLASH),
    meta: {
      total: db.length,
      brands,
      tags: tags.filter((t) => tagCount.has(t)),
    },
    items,
  };
}

function main() {
  const rows = JSON.parse(fs.readFileSync(RAW_DB_PATH, "utf8"));
  const db = loadDb(rows);
  const doc = buildDoc(db);

  const dataText = JSON.stringify(doc);
  const outPath = path.join(HERE, "data.json");
  const prev = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : null;
  if (prev !== dataText) fs.writeFileSync(outPath, dataText);

  const raw = Buffer.from(dataText, "utf8");
  const gz = zlib.gzipSync(raw, { level: 9 });
  console.log(`data.json: ${Math.floor(raw.length / 1024)} КБ raw, ${Math.floor(gz.length / 1024)} КБ gzip`);
  console.log(`Всего позиций в базе: ${db.length}, вкусовых тегов: ${doc.tags.length}`);
}

module.exports = { buildDoc };

if (require.main === module) main();
