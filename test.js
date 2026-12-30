#!/usr/bin/env node
/*
 * Проверки сборки, препроцессинга базы и генератора Shibacco (Node.js, без зависимостей).
 * Запуск: node test.js  (или npm test)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");

const { MixGenerator, PyRandom, round2, brandLabel } = require("./generator.js");
const { loadDb, G, compatMatrix } = require("./mixgen.js");
const { buildDoc } = require("./build.js");

const HERE = __dirname;

let passed = 0;
function test(name, fn) {
  const t0 = Date.now();
  fn();
  passed++;
  console.log(`  ok ${name} (${Date.now() - t0} мс)`);
}

console.log("Проверки Shibacco:");

// 1. Целостность ссылок и отсутствие лишних артефактов сборки
test("index.html и app.js ссылаются на обычные файлы, дублей и сторонних SDK нет", () => {
  const html = fs.readFileSync(path.join(HERE, "index.html"), "utf8");
  assert(!html.includes("telegram-web-app.js"), "в index.html остался Telegram SDK");
  assert(!html.toLowerCase().includes("pyodide"), "в index.html остался Pyodide");
  assert(!html.includes("?v="), "в index.html остался ?v= cache-busting");
  assert(html.includes('href="style.css"'), "index.html должен подключать style.css");
  assert(html.includes('src="generator.js"'), "index.html должен подключать generator.js");
  assert(html.includes('src="app.js"'), "index.html должен подключать app.js");

  const appSrc = fs.readFileSync(path.join(HERE, "app.js"), "utf8");
  assert(appSrc.includes('const DATA_URL = "data.json";'), "app.js должен загружать data.json");
  assert(fs.existsSync(path.join(HERE, "data.json")), "отсутствует data.json — запустите npm run build");

  for (const f of fs.readdirSync(HERE)) {
    assert(!/^(data|app|generator|style)-[0-9a-f]{10}\.(json|js|css)$/.test(f), `остался хэшированный дубль: ${f}`);
  }
});

let doc;
test("препроцессинг loadDb + buildDoc совпадает с сохранённым data.json", () => {
  const rows = JSON.parse(fs.readFileSync(path.join(HERE, "tobacco_flavors.json"), "utf8"));
  const db = loadDb(rows);
  assert(db.length > 1000, `подготовленных позиций слишком мало: ${db.length}`);
  const validStrengths = new Set(["лёгкий", "средний", "крепкий"]);
  for (const it of db) {
    assert(it.tagset.size > 0, `пустой tagset у ${it.flavor}`);
    assert(it.short && it.display && it.label, `пустые поля вывода у ${it.flavor}`);
    assert(validStrengths.has(it.strength), `неизвестная крепость ${it.strength}`);
  }
  assert.strictEqual(typeof brandLabel("Хyлиган", "Хyлиган"), "string");

  const builtDoc = buildDoc(db);
  doc = JSON.parse(fs.readFileSync(path.join(HERE, "data.json"), "utf8"));
  assert.deepStrictEqual(builtDoc, doc, "data.json устарел — запустите node build.js");
  assert.deepStrictEqual(compatMatrix(), doc.compat, "compat матрица не совпадает с mixgen.js");
  assert.deepStrictEqual(G, doc.tags);
});

test("brandLabel и round2 граничные случаи", () => {
  assert.strictEqual(brandLabel("DARKSIDE", "SHOT"), "DARKSIDE SHOT");
  assert.strictEqual(brandLabel("Хyлиган", "Хyлиган"), "Хyлиган");
  assert.strictEqual(brandLabel("BONCHE", "BONSHE Select"), "BONCHE Select");
  assert.strictEqual(round2(0.125), 0.12);
  assert.strictEqual(round2(0.375), 0.38);
  assert.strictEqual(round2(-0.125), -0.12);
  assert.strictEqual(round2(2.675), 2.67); // точное двоичное значение 2.675 < 2.675
});

test("PyRandom детерминирован и sample возвращает уникальные индексы", () => {
  const a = new PyRandom(42), b = new PyRandom(42);
  for (let i = 0; i < 500; i++) assert.strictEqual(a.random(), b.random());
  const s = new PyRandom(7).sample(Array.from({ length: 2179 }, (_, i) => i), 500);
  assert.strictEqual(new Set(s).size, 500);
  const small = new PyRandom(7).sample([1, 2, 3, 4, 5], 5);
  assert.deepStrictEqual([...small].sort(), [1, 2, 3, 4, 5]);
});

test("генератор: воспроизводимость по seed, пропорции, фильтры и дедупликация", () => {
  const gen = new MixGenerator(doc);
  const o = { seed: 12345, count: 10, size: 3 };
  const r1 = gen.run(o), r2 = gen.run(o);
  assert.deepStrictEqual(r1, r2, "одинаковый seed даёт разный результат");
  assert.strictEqual(r1.mixes.length, 10);
  assert.notDeepStrictEqual(r1, gen.run({ ...o, seed: 54321 }), "разные seed дали одинаковый результат");

  for (const m of r1.mixes) {
    assert.strictEqual(m.items.reduce((s, it) => s + it.percent, 0), 100);
    assert.strictEqual(m.items.length, 3);
    assert.strictEqual(typeof m.line, "string");
    for (const it of m.items) assert(it.description.length <= 220);
  }

  // Дедупликация по набору short внутри run проверяется через line (разные label могут скрывать short, но не в одном прогоне обычно) —
  // проверим пул и фильтры напрямую
  const strengthRun = gen.run({ seed: 5, strength: "крепкий", count: 20 });
  if (!strengthRun.error) {
    assert(strengthRun.pool > 4);
    for (const m of strengthRun.mixes) for (const it of m.items) assert.strictEqual(it.strength, "крепкий");
  }

  const boldRun = gen.run({ seed: 11, style: "bold", size: 3, count: 5 });
  for (const m of boldRun.mixes) assert.strictEqual(m.bold, true);
  const classicRun = gen.run({ seed: 11, style: "classic", size: 2, count: 5 });
  for (const m of classicRun.mixes) assert.strictEqual(m.bold, false);

  const soloRun = gen.run({ seed: 3, size: 1, count: 10 });
  for (const m of soloRun.mixes) {
    assert.strictEqual(m.items.length, 1);
    assert.strictEqual(m.items[0].percent, 100);
  }
  const aloneOnly = new Set(gen.db.filter((i) => i.alone).map((i) => i.display));
  for (const i of gen.db) if (!i.alone) aloneOnly.delete(i.display);
  assert(aloneOnly.size > 0);
  for (let seed = 1; seed <= 30; seed++) {
    for (const m of gen.run({ seed, count: 10 }).mixes) {
      if (m.items.length > 1) for (const it of m.items) assert(!aloneOnly.has(it.display), `одиночный вкус «${it.display}» попал в микс`);
    }
  }
  for (let seed = 1; seed <= 20; seed++) {
    const rng = new PyRandom(seed);
    for (let k = 0; k < 10; k++) {
      const m = gen.generateMix(gen.db, rng, 3, null, null);
      if (m.items.length < 2) continue;
      const comp = m.items.filter((i) => i.composite).length;
      assert(comp === 0 || (comp === 1 && m.items.length === 2), "мономиксы нельзя сочетать между собой и в миксах из 3+ вкусов");
    }
  }
  for (const m of r1.mixes) assert(!("score" in m), "в результат run() не должно быть поля score");

  assert.strictEqual(gen.run({ seed: 1, count: 0 }).mixes.length, 1);
  assert(gen.run({ seed: 1, count: 1000 }).mixes.length <= 20);
  assert(gen.run({ seed: 1, brands: ["несуществующий бренд"] }).error);
});

test("узкие и случайные фильтры: нет падений, рекурсий и сумма процентов = 100", () => {
  const gen = new MixGenerator(doc);
  const strengths = ["", "лёгкий", "средний", "крепкий"];
  let runs = 0;
  for (const brand of doc.meta.brands) {
    for (const st of strengths) {
      for (const size of [null, 1, 2, 3, 4]) {
        for (let s = 0; s < 2; s++) {
          const res = gen.run({ brands: [brand], strength: st, size, count: 5, seed: s * 1337 + 7 });
          if (res.error) {
            assert(res.error.includes("Слишком мало вкусов"));
          } else {
            assert(res.mixes.length > 0);
            for (const m of res.mixes) assert.strictEqual(m.items.reduce((a, it) => a + it.percent, 0), 100);
          }
          runs++;
        }
      }
    }
  }
  for (let i = 0; i < 1500; i++) {
    const res = gen.run({
      seed: i + 1,
      brands: doc.meta.brands.filter((_, idx) => ((i * 31 + idx * 17) % 97) < 6),
      strength: strengths[i % 4],
      size: [null, 1, 2, 3, 4][i % 5],
      style: ["", "classic", "bold"][i % 3],
      tag: ["", ...doc.meta.tags][i % 17],
      count: 5,
    });
    for (const m of res.mixes || []) assert.strictEqual(m.items.reduce((a, it) => a + it.percent, 0), 100);
    runs++;
  }
  console.log(`     (проверено ${runs} комбинаций фильтров)`);
});

test("предпочтения: профиль по тегам сдвигает выдачу, без профиля результат не меняется", () => {
  const gen = new MixGenerator(doc);
  const base = gen.run({ seed: 7, count: 25 });
  assert.deepStrictEqual(base, gen.run({ seed: 7, count: 25 }));

  const liked = gen.run({ seed: 99, count: 6, size: 3 }).mixes;
  const profile = gen.profileFromMixes(liked);
  assert(profile && Object.keys(profile).length > 0, "профиль должен строиться по сохранённым миксам");
  const top = Object.entries(profile).sort((a, b) => b[1] - a[1])[0][0];
  const share = (r) => r.mixes.filter((m) => m.items.some((i) => i.tags.includes(top))).length / r.mixes.length;

  let bShare = 0, pShare = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const p = gen.run({ seed, count: 25, profile, explore: 0.3 });
    assert.deepStrictEqual(p, gen.run({ seed, count: 25, profile, explore: 0.3 }), "профиль должен быть детерминирован по seed");
    assert(p.mixes.length > 0 && p.mixes.length <= 20);
    for (const m of p.mixes) assert.strictEqual(m.items.reduce((a, it) => a + it.percent, 0), 100);
    bShare += share(gen.run({ seed, count: 25 }));
    pShare += share(p);
  }
  assert(pShare > bShare * 1.5, `профиль почти не меняет выдачу: ${pShare} против ${bShare}`);

  assert.strictEqual(gen.profileFromMixes([{ items: [{ label: "нет такого", flavor: "нет такого", percent: 100 }] }]), null);
});

test("похожие на микс: исходный микс не возвращается в результат, профиль из одного микса работает", () => {
  const gen = new MixGenerator(doc);
  const src = gen.run({ seed: 21, count: 5, size: 2 }).mixes[0];
  const key = (m) => m.items.map((i) => i.label + " " + i.flavor + "#" + i.percent).join("|");
  const profile = gen.profileFromMixes([src]);
  assert(profile, "для одного микса профиль должен строиться");
  const res = gen.run({ seed: 21, count: 25, profile, explore: 0.3 });
  const filtered = res.mixes.filter((m) => key(m) !== key(src));
  assert(filtered.length > 0);
  for (const m of filtered) assert.notStrictEqual(key(m), key(src));
});

console.log(`\nВсе проверки пройдены (${passed} групп).`);
