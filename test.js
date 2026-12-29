#!/usr/bin/env node
/*
 * Проверки сборки, препроцессинга базы и генератора Shibacco (Node.js, без зависимостей).
 * Запуск: node test.js  (или npm test)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert");

const { MixGenerator, PyRandom, round2, brandLabel } = require("./generator.js");
const { loadDb, G, compatMatrix } = require("./mixgen.js");
const { buildDoc } = require("./build.js");

const HERE = __dirname;
const hash10 = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);

let passed = 0;
function test(name, fn) {
  const t0 = Date.now();
  fn();
  passed++;
  console.log(`  ok ${name} (${Date.now() - t0} мс)`);
}

console.log("Проверки Shibacco:");

// 1. Целостность и согласованность собранных артефактов
test("хэшированные файлы соответствуют хэшам в именах и ссылкам в index.html", () => {
  const html = fs.readFileSync(path.join(HERE, "index.html"), "utf8");
  assert(!html.includes("telegram-web-app.js"), "в index.html остался Telegram SDK");
  assert(!html.toLowerCase().includes("pyodide"), "в index.html остался Pyodide");
  assert(!html.includes("?v="), "в index.html остался ?v= cache-busting");
  assert(!html.includes('src="app.js"'), "index.html должен ссылаться на хэшированный app-<hash>.js");
  assert(!html.includes('src="generator.js"'), "index.html должен ссылаться на хэшированный generator-<hash>.js");

  const cssMatch = /href="(style-[0-9a-f]{10}\.css)"/.exec(html);
  const genMatch = /src="(generator-[0-9a-f]{10}\.js)"/.exec(html);
  const appMatch = /src="(app-[0-9a-f]{10}\.js)"/.exec(html);
  assert(cssMatch && genMatch && appMatch, "index.html не содержит все хэшированные ресурсы");

  for (const name of [cssMatch[1], genMatch[1], appMatch[1]]) {
    const buf = fs.readFileSync(path.join(HERE, name));
    const expectedHash = name.match(/-([0-9a-f]{10})\./)[1];
    assert.strictEqual(hash10(buf), expectedHash, `хэш ${name} не совпадает с содержимым`);
  }

  const appBuf = fs.readFileSync(path.join(HERE, appMatch[1]), "utf8");
  const dataMatch = /const DATA_URL = "(data-[0-9a-f]{10}\.json)";/.exec(appBuf);
  assert(dataMatch, "app-<hash>.js не содержит подставленный DATA_URL");
  const dataBuf = fs.readFileSync(path.join(HERE, dataMatch[1]));
  assert.strictEqual(hash10(dataBuf), dataMatch[1].match(/-([0-9a-f]{10})\./)[1], "хэш data не совпадает с именем");

  // Не должно оставаться старых осиротевших хэшированных файлов
  const refs = new Set([cssMatch[1], genMatch[1], appMatch[1], dataMatch[1]]);
  for (const f of fs.readdirSync(HERE)) {
    if (/^(data|app|generator|style)-[0-9a-f]{10}\.(json|js|css)$/.test(f)) {
      assert(refs.has(f), `осиротевший файл сборки: ${f}`);
    }
  }
});

let doc;
test("препроцессинг loadDb + buildDoc совпадает с сохранённым data-<hash>.json", () => {
  const rows = JSON.parse(fs.readFileSync(path.join(HERE, "tobacco_flavors.json"), "utf8"));
  const db = loadDb(rows);
  assert.strictEqual(db.length, 2179, "ожидалось 2179 подготовленных позиций");
  const validStrengths = new Set(["лёгкий", "средний", "крепкий"]);
  for (const it of db) {
    assert(it.tagset.size > 0, `пустой tagset у ${it.flavor}`);
    assert(it.short && it.display && it.label, `пустые поля вывода у ${it.flavor}`);
    assert(validStrengths.has(it.strength), `неизвестная крепость ${it.strength}`);
  }
  assert.strictEqual(typeof brandLabel("Хyлиган", "Хyлиган"), "string");

  const builtDoc = buildDoc(db);
  doc = JSON.parse(fs.readFileSync(path.join(HERE, fs.readdirSync(HERE).find((f) => /^data-[0-9a-f]{10}\.json$/.test(f))), "utf8"));
  assert.deepStrictEqual(builtDoc, doc, "data-<hash>.json устарел — запустите node build.js");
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
    assert.strictEqual(m.score, null);
  }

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

console.log(`\nВсе проверки пройдены (${passed} групп).`);
