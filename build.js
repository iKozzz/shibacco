#!/usr/bin/env node
/*
 * Офлайн-сборка фронтенда Shibacco (чистый Node.js, без npm-зависимостей и Python).
 *
 * Препроцессит tobacco_flavors.json (mixgen.js -> loadDb) в компактный data-<hash>.json
 * и раскладывает app-<hash>.js, generator-<hash>.js, style-<hash>.css с хэшем содержимого
 * в имени (обычный HTTP-кэш без ?v=, no-store и Cache API), обновляя ссылки в index.html.
 *
 * Запуск: node build.js   (или npm run build)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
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
    const flags = (r.composite ? 1 : 0) | ((r.n_ings | 0) << 1);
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

function hash10(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);
}

function writeIfChanged(filePath, content) {
  const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  if (fs.existsSync(filePath) && fs.readFileSync(filePath).equals(raw)) return;
  fs.writeFileSync(filePath, raw);
}

function cleanOld(pattern, keepName) {
  for (const name of fs.readdirSync(HERE)) {
    if (name !== keepName && pattern.test(name)) {
      fs.unlinkSync(path.join(HERE, name));
    }
  }
}

function subOnce(regex, repl, text, label) {
  const matches = text.match(new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : regex.flags + "g")) || [];
  if (matches.length !== 1) {
    throw new Error(`Ожидалось 1 совпадение для ${label || regex}, получено ${matches.length}`);
  }
  return text.replace(regex, () => repl);
}

function main() {
  const rows = JSON.parse(fs.readFileSync(RAW_DB_PATH, "utf8"));
  const db = loadDb(rows);
  const doc = buildDoc(db);

  const dataText = JSON.stringify(doc);
  const dataName = `data-${hash10(Buffer.from(dataText, "utf8"))}.json`;
  writeIfChanged(path.join(HERE, dataName), dataText);

  const appSrc = fs.readFileSync(path.join(HERE, "app.js"), "utf8");
  const appBuilt = subOnce(
    /const DATA_URL = "__DATA_URL__";/,
    `const DATA_URL = "${dataName}";`,
    appSrc,
    "DATA_URL marker в app.js"
  );
  const appName = `app-${hash10(Buffer.from(appBuilt, "utf8"))}.js`;
  writeIfChanged(path.join(HERE, appName), appBuilt);

  const genText = fs.readFileSync(path.join(HERE, "generator.js"), "utf8");
  const genName = `generator-${hash10(Buffer.from(genText, "utf8"))}.js`;
  writeIfChanged(path.join(HERE, genName), genText);

  const cssText = fs.readFileSync(path.join(HERE, "style.css"), "utf8");
  const cssName = `style-${hash10(Buffer.from(cssText, "utf8"))}.css`;
  writeIfChanged(path.join(HERE, cssName), cssText);

  const indexPath = path.join(HERE, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");
  html = subOnce(/href="style(?:-[0-9a-f]{10})?\.css"/, `href="${cssName}"`, html);
  html = subOnce(/src="generator(?:-[0-9a-f]{10})?\.js"/, `src="${genName}"`, html);
  html = subOnce(/src="app(?:-[0-9a-f]{10})?\.js"/, `src="${appName}"`, html);
  writeIfChanged(indexPath, html);

  cleanOld(/^data-[0-9a-f]{10}\.json$/, dataName);
  cleanOld(/^app-[0-9a-f]{10}\.js$/, appName);
  cleanOld(/^generator-[0-9a-f]{10}\.js$/, genName);
  cleanOld(/^style-[0-9a-f]{10}\.css$/, cssName);

  console.log("Собрано:");
  for (const name of [dataName, genName, appName, cssName]) {
    const raw = fs.readFileSync(path.join(HERE, name));
    const gz = zlib.gzipSync(raw, { level: 9 });
    console.log(`  ${name}: ${Math.floor(raw.length / 1024)} КБ raw, ${Math.floor(gz.length / 1024)} КБ gzip`);
  }
  console.log(`Всего позиций в базе: ${db.length}, вкусовых тегов: ${doc.tags.length}`);
}

module.exports = { buildDoc };

if (require.main === module) main();
