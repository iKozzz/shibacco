/*
 * Shibacco — генератор миксов на чистом JS для браузера (без Pyodide и Python в рантайме).
 * Работает с предобработанными офлайн данными (data.json, собирается node build.js).
 * PRNG — MT19937 (формат seed и выборка как в Python random.Random), round2 — half-to-even:
 * сохраняет воспроизводимость выдачи по seed.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ShibaccoGen = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MT_N = 624;
  const MT_M = 397;

  class PyRandom {
    constructor(seed) {
      let key;
      if (seed === null || seed === undefined) {
        key = new Uint32Array(8);
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
          crypto.getRandomValues(key);
        } else {
          for (let i = 0; i < 8; i++) key[i] = (Math.random() * 4294967296) >>> 0;
        }
      } else {
        // CPython seed(int, version=2): little-endian 32-битные слова abs(int), минимум одно слово
        let v = BigInt(typeof seed === "bigint" ? seed : Math.trunc(seed));
        if (v < 0n) v = -v;
        const words = [];
        do {
          words.push(Number(v & 0xffffffffn));
          v >>= 32n;
        } while (v > 0n);
        key = words;
      }
      this.mt = new Uint32Array(MT_N);
      this.mti = MT_N;
      this._initByArray(key);
    }

    _initGenrand(s) {
      const mt = this.mt;
      mt[0] = s >>> 0;
      for (let i = 1; i < MT_N; i++) {
        mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
      }
      this.mti = MT_N;
    }

    _initByArray(key) {
      this._initGenrand(19650218);
      const mt = this.mt;
      const keyLength = key.length;
      let i = 1, j = 0;
      let k = keyLength > MT_N ? keyLength : MT_N;
      for (; k > 0; k--) {
        mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) >>> 0) + key[j] + j;
        i++; j++;
        if (i >= MT_N) { mt[0] = mt[MT_N - 1]; i = 1; }
        if (j >= keyLength) j = 0;
      }
      for (k = MT_N - 1; k > 0; k--) {
        mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) >>> 0) - i;
        i++;
        if (i >= MT_N) { mt[0] = mt[MT_N - 1]; i = 1; }
      }
      mt[0] = 0x80000000;
    }

    nextUint32() {
      const mt = this.mt;
      if (this.mti >= MT_N) {
        let y;
        for (let i = 0; i < MT_N - MT_M; i++) {
          y = (mt[i] & 0x80000000) | (mt[i + 1] & 0x7fffffff);
          mt[i] = (mt[i + MT_M] ^ (y >>> 1) ^ ((y & 1) ? 0x9908b0df : 0)) >>> 0;
        }
        for (let i = MT_N - MT_M; i < MT_N - 1; i++) {
          y = (mt[i] & 0x80000000) | (mt[i + 1] & 0x7fffffff);
          mt[i] = (mt[i + MT_M - MT_N] ^ (y >>> 1) ^ ((y & 1) ? 0x9908b0df : 0)) >>> 0;
        }
        y = (mt[MT_N - 1] & 0x80000000) | (mt[0] & 0x7fffffff);
        mt[MT_N - 1] = (mt[MT_M - 1] ^ (y >>> 1) ^ ((y & 1) ? 0x9908b0df : 0)) >>> 0;
        this.mti = 0;
      }
      let y = mt[this.mti++];
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      y ^= y >>> 18;
      return y >>> 0;
    }

    getrandbits(k) {
      if (k <= 0) return 0;
      if (k <= 32) return this.nextUint32() >>> (32 - k);
      throw new RangeError("getrandbits: k > 32 не используется");
    }

    _randbelow(n) {
      if (!n) return 0;
      const k = 32 - Math.clz32(n); // bit_length()
      let r = this.getrandbits(k);
      while (r >= n) r = this.getrandbits(k);
      return r;
    }

    random() {
      const a = this.nextUint32() >>> 5;
      const b = this.nextUint32() >>> 6;
      return (a * 67108864.0 + b) / 9007199254740992.0;
    }

    uniform(a, b) {
      return a + (b - a) * this.random();
    }

    choice(seq) {
      return seq[this._randbelow(seq.length)];
    }

    // Порт random.Random.sample из Python 3.9
    sample(population, k) {
      const n = population.length;
      if (k < 0 || k > n) throw new RangeError("Sample larger than population");
      const result = new Array(k);
      let setsize = 21;
      if (k > 5) setsize += Math.pow(4, Math.ceil(Math.log(k * 3) / Math.log(4)));
      if (n <= setsize) {
        const pool = population.slice();
        for (let i = 0; i < k; i++) {
          const j = this._randbelow(n - i);
          result[i] = pool[j];
          pool[j] = pool[n - i - 1];
        }
      } else {
        const selected = new Set();
        for (let i = 0; i < k; i++) {
          let j = this._randbelow(n);
          while (selected.has(j)) j = this._randbelow(n);
          selected.add(j);
          result[i] = population[j];
        }
      }
      return result;
    }
  }

  // Аналог Python round(x, 2) (round-half-to-even по точному двоичному значению)
  const _roundView = new DataView(new ArrayBuffer(8));
  function round2(x) {
    if (!Number.isFinite(x) || x === 0) return x;
    const sign = x < 0 ? -1 : 1;
    _roundView.setFloat64(0, Math.abs(x));
    const bits = _roundView.getBigUint64(0);
    const exp = Number((bits >> 52n) & 0x7ffn);
    let mant = bits & ((1n << 52n) - 1n);
    const e = exp === 0 ? -1074 : exp - 1075;
    if (exp !== 0) mant |= 1n << 52n;
    const scaled = mant * 100n;
    let n;
    if (e >= 0) {
      n = scaled << BigInt(e);
    } else {
      const shift = BigInt(-e);
      const q = scaled >> shift;
      const r = scaled - (q << shift);
      const half = 1n << (shift - 1n);
      n = r > half || (r === half && (q & 1n) === 1n) ? q + 1n : q;
    }
    return (sign * Number(n)) / 100;
  }

  const HG_FROM = "аеорсухкмтвнy";
  const HG_TO = "aeopcyxkmtbhy";
  const HG_MAP = Object.create(null);
  for (let i = 0; i < HG_FROM.length; i++) HG_MAP[HG_FROM[i]] = HG_TO[i];

  function translitHg(s) {
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      out += HG_MAP[ch] !== undefined ? HG_MAP[ch] : ch;
    }
    return out;
  }

  function brandLabel(brand, line) {
    const b = brand.trim();
    const l = line.trim().replaceAll("Хyлиган", "Хулиган").replaceAll("BONSHE", "BONCHE");
    const bn = translitHg(b.toLowerCase());
    const ln = translitHg(l.toLowerCase());
    if (ln === bn || !l) return b;
    if (ln.startsWith(bn.slice(0, 4))) return l;
    return b + " " + l;
  }

  const SIGNATURE_RE = /(?<![a-zа-я])(?:perfume|парфюм|гид|shot|шот|hit by blackburn|matchline|limited|xperience|bartender|aroma line|brilliant collection)(?![a-zа-я])/;

  const SIZE_WEIGHTS_KEYS = [1, 2, 3, 4];
  const SIZE_WEIGHTS_VALS = [15, 40, 35, 10];
  const MIN_SCORE = { false: 2.0, true: 1.6 };
  const COMPOSITE_MIN = { false: 3.0, true: 2.6 };
  const PREF_POOL = 5;
  const PREF_POOL_MAX = 150;
  const PROPORTION_PRESETS = {
    1: [[100]],
    2: [[50, 50], [60, 40], [70, 30]],
    3: [[40, 40, 20], [50, 30, 20], [40, 30, 30]],
    4: [[30, 30, 20, 20], [40, 30, 20, 10], [35, 25, 25, 15]],
  };

  function weightedChoice(rng, items, weights) {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    const x = rng.uniform(0, total);
    let acc = 0;
    for (let i = 0; i < items.length; i++) {
      acc += weights[i];
      if (acc >= x) return items[i];
    }
    return items[items.length - 1];
  }

  function validMix(mix) {
    if (mix.length === 1) return true;
    let compCount = 0, compN = 0;
    for (let i = 0; i < mix.length; i++) {
      const m = mix[i];
      if (m.composite) { compCount++; compN = m.nIngs; }
    }
    if (compCount === 0) return true;
    return mix.length === 2 && compCount === 1 && compN <= 2;
  }

  function proportions(n, rng) {
    return rng.choice(PROPORTION_PRESETS[n]);
  }

  class MixGenerator {
    constructor(doc) {
      this.compat = doc.compat; // 16x16 матрица group_compat
      this.tagsVocab = doc.tags;
      this.ingsVocab = doc.ings;
      this.strengthsVocab = doc.strengths;
      this.meta = doc.meta;

      const nIng = doc.ings.length;
      const classicTable = new Uint8Array(nIng * nIng);
      const clashTable = new Uint8Array(nIng * nIng);
      for (const [x, y] of doc.classic) {
        if (x !== y) classicTable[x * nIng + y] = classicTable[y * nIng + x] = 1;
      }
      for (const [x, y] of doc.clash) {
        if (x !== y) clashTable[x * nIng + y] = clashTable[y * nIng + x] = 1;
      }
      this.classicTable = classicTable;
      this.clashTable = clashTable;
      this.nIng = nIng;

      const holodokIdx = doc.ings.indexOf("холодок");
      const parfumBit = 1 << doc.tags.indexOf("парфюм");
      const brands = doc.meta.brands;

      this.db = doc.items.map((row, idx) => {
        const [tagMask, ings, nameIngs, brandIdx, line, strIdx, flags, flavor, short, display, description] = row;
        const brand = brands[brandIdx];
        const tagIndices = [];
        for (let b = 0; b < 16; b++) if (tagMask & (1 << b)) tagIndices.push(b);

        let nonHolodok = 0;
        for (let i = 0; i < nameIngs.length; i++) if (nameIngs[i] !== holodokIdx) nonHolodok++;

        const signatureLine = (brand + " " + line).toLowerCase();
        const solo = nonHolodok >= 2 || SIGNATURE_RE.test(signatureLine) || (tagMask & parfumBit) !== 0;

        return {
          id: idx,
          tagMask,
          tags: tagIndices,
          tagNames: tagIndices.map((i) => this.tagsVocab[i]),
          ings,
          nameIngs,
          brand,
          line,
          brandL: brand.toLowerCase(),
          lineL: line.toLowerCase(),
          label: brandLabel(brand, line),
          strength: this.strengthsVocab[strIdx] || "",
          composite: !!(flags & 1),
          alone: !!(flags & 2),
          nIngs: flags >> 2,
          flavor,
          short,
          display,
          description: description || "",
          solo,
        };
      });
    }

    _pairScore(a, b, bold) {
      const compat = this.compat;
      const ta = a.tags, tb = b.tags;
      let best = -Infinity, sumTg = 0, crossMax = -Infinity, crossCount = 0;
      for (let i = 0; i < ta.length; i++) {
        const row = compat[ta[i]];
        for (let j = 0; j < tb.length; j++) {
          const y = tb[j];
          const v = row[y];
          if (v > best) best = v;
          sumTg += v;
          if (ta[i] !== y) {
            crossCount++;
            if (v > crossMax) crossMax = v;
          }
        }
      }
      const avg = sumTg / (ta.length * tb.length);
      let score = 0.65 * best + 0.35 * avg;

      const classicTable = this.classicTable;
      const clashTable = this.clashTable;
      const nIng = this.nIng;
      const ia = a.ings, ib = b.ings;
      let classic = 0, clash = false;
      for (let i = 0; i < ia.length; i++) {
        const base = ia[i] * nIng;
        for (let j = 0; j < ib.length; j++) {
          const key = base + ib[j];
          if (classicTable[key]) classic++;
          if (clashTable[key]) clash = true;
        }
      }
      score += Math.min(classic, 2) * 0.8;
      if (clash) score -= 2.5;

      // common = name_ings[a] & name_ings[b]
      const na = a.nameIngs, nb = b.nameIngs;
      let common = 0;
      for (let i = 0; i < na.length; i++) {
        const v = na[i];
        for (let j = 0; j < nb.length; j++) if (nb[j] === v) { common++; break; }
      }
      if (common) {
        const smaller = Math.max(1, Math.min(na.length, nb.length));
        score -= 1.5 + 3.0 * (common / smaller);
      }

      const sa = a.short, sb = b.short;
      if (sa === sb || sa.includes(sb) || sb.includes(sa)) score -= 3;

      if (bold) {
        const shared = (a.tagMask & b.tagMask) !== 0;
        if (crossCount && crossMax >= 0.9 && crossMax <= 2.1 && !shared) score += 1.0;
        if (shared) score -= 0.7;
      }
      return score;
    }

    _soloCandidates(db) {
      const res = [];
      for (let i = 0; i < db.length; i++) if (db[i].solo || db[i].alone) res.push(db[i]);
      return res.length ? res : db;
    }

    generateMix(db, rng, size = null, bold = null, requireTag = null, tries = 60, fallback = false) {
      if (size == null) size = weightedChoice(rng, SIZE_WEIGHTS_KEYS, SIZE_WEIGHTS_VALS);
      if (bold == null) bold = rng.random() < 0.25;

      const reqBit = requireTag ? 1 << this.tagsVocab.indexOf(requireTag) : 0;

      const multi = db.filter((i) => !i.alone);
      if (size === 1 || multi.length < 2) {
        let pool = this._soloCandidates(db);
        if (requireTag) {
          const filtered = reqBit ? pool.filter((i) => i.tagMask & reqBit) : [];
          if (filtered.length) pool = filtered;
        }
        const pick = rng.choice(pool);
        return { items: [pick], bold: false, parts: [100] };
      }
      db = multi;

      let best = null;
      let anchorsAll = [];
      for (let i = 0; i < db.length; i++) {
        const it = db[i];
        if (!requireTag || (it.tagMask & reqBit)) anchorsAll.push(it);
      }
      if (!anchorsAll.length) anchorsAll = db;

      const minScore = MIN_SCORE[bold];
      const compMin = COMPOSITE_MIN[bold];
      const sampleK = Math.min(500, db.length);

      for (let t = 0; t < tries; t++) {
        let simpleAnchors = [];
        for (let i = 0; i < anchorsAll.length; i++) {
          if (!anchorsAll[i].composite) simpleAnchors.push(anchorsAll[i]);
        }
        if (!simpleAnchors.length) simpleAnchors = anchorsAll;

        let anchor;
        if (size >= 3 || rng.random() < 0.5) anchor = rng.choice(simpleAnchors);
        else anchor = rng.choice(anchorsAll);

        let target = size;
        if (anchor.composite) {
          if (anchor.nIngs >= 3) continue; // готовый микс 3+ — только соло
          target = 2;
        }
        const mix = [anchor];
        let ok = true;

        while (mix.length < target) {
          const cand = rng.sample(db, sampleK);
          const scored = [];
          for (let ci = 0; ci < cand.length; ci++) {
            const c = cand[ci];
            let inMix = false, mixHasComp = false;
            for (let mi = 0; mi < mix.length; mi++) {
              if (mix[mi] === c) inMix = true;
              if (mix[mi].composite) mixHasComp = true;
            }
            if (inMix) continue;
            if (c.composite) {
              if (target !== 2 || c.nIngs >= 3 || mixHasComp) continue;
            }
            const s = new Array(mix.length);
            let sumS = 0, minS = Infinity;
            for (let mi = 0; mi < mix.length; mi++) {
              const v = this._pairScore(c, mix[mi], bold);
              s[mi] = v;
              sumS += v;
              if (v < minS) minS = v;
            }
            const need = (c.composite || mixHasComp) ? compMin : minScore - 0.6;
            if (minS < need) continue;
            const total = sumS / s.length + 0.25 * minS;
            scored.push([total, c]);
          }
          if (!scored.length) { ok = false; break; }
          scored.sort((a, b) => b[0] - a[0]);
          const top = scored.slice(0, 25);
          const temp = bold ? 0.6 : 0.45;
          const topScore = top[0][0];
          const weights = new Array(top.length);
          const topItems = new Array(top.length);
          for (let i = 0; i < top.length; i++) {
            weights[i] = Math.exp((top[i][0] - topScore) / temp);
            topItems[i] = top[i][1];
          }
          mix.push(weightedChoice(rng, topItems, weights));
        }

        if (!ok || !validMix(mix)) continue;
        const pairs = [];
        for (let i = 0; i < mix.length; i++) {
          for (let j = i + 1; j < mix.length; j++) pairs.push(this._pairScore(mix[i], mix[j], bold));
        }
        let sumP = 0, minP = Infinity;
        for (let i = 0; i < pairs.length; i++) {
          sumP += pairs[i];
          if (pairs[i] < minP) minP = pairs[i];
        }
        const mscore = sumP / pairs.length;
        if (minP >= minScore - 0.3 && mscore >= minScore) {
          best = [mix, mscore];
          break;
        }
        if (best === null || mscore > best[1]) best = [mix, mscore];
      }

      if (best === null) {
        const simpleDb = db.filter((i) => !i.composite);
        if (!fallback && simpleDb.length) {
          return this.generateMix(simpleDb, rng, size, bold, requireTag, tries, true);
        }
        // Защита от бесконечной рекурсии на узких фильтрах (простых вкусов меньше, чем size)
        const pool = simpleDb.length ? simpleDb : db;
        const k = Math.max(1, Math.min(size, pool.length));
        const picked = rng.sample(pool, k);
        if (k === 1) return { items: picked, bold: false, parts: [100] };
        return { items: picked, bold: !!bold, parts: proportions(k, rng) };
      }
      const mix = best[0];
      let hasComp = false;
      for (let i = 0; i < mix.length; i++) if (mix[i].composite) hasComp = true;
      const parts = hasComp ? rng.choice([[60, 40], [70, 30]]) : proportions(mix.length, rng);
      return { items: mix, bold, parts };
    }

    findItem(label, flavor) {
      if (!this._byKey) {
        this._byKey = new Map();
        for (const d of this.db) this._byKey.set(d.label + "\u0000" + d.flavor, d);
      }
      return this._byKey.get(label + "\u0000" + flavor) || null;
    }

    _tagVec(items, w) {
      const v = {};
      for (let i = 0; i < items.length; i++) {
        for (const t of items[i].tagNames) v[t] = (v[t] || 0) + w[i];
      }
      return v;
    }

    _similarity(items, w, profile) {
      const v = this._tagVec(items, w);
      let dot = 0, nv = 0, np = 0;
      for (const t in v) {
        nv += v[t] * v[t];
        if (profile[t]) dot += v[t] * profile[t];
      }
      for (const t in profile) np += profile[t] * profile[t];
      return nv && np ? dot / Math.sqrt(nv * np) : 0;
    }

    /** Профиль вкусовых тегов по набору миксов (вес — доля компонента). Миксы без распознанных вкусов пропускаются. */
    profileFromMixes(mixes) {
      const profile = {};
      let found = 0;
      for (const m of mixes) {
        const items = [], w = [];
        for (const it of m.items) {
          const d = this.findItem(it.label, it.flavor);
          if (!d) continue;
          items.push(d);
          w.push((it.percent || 100 / m.items.length) / 100);
        }
        if (!items.length) continue;
        found++;
        const v = this._tagVec(items, w);
        for (const t in v) profile[t] = (profile[t] || 0) + v[t];
      }
      return found && Object.keys(profile).length ? profile : null;
    }

    _rerank(mixes, profile, count, explore, rng) {
      const scored = mixes.map((m, i) => ({ i, s: this._similarity(m.items, m.parts.map((p) => p / 100), profile) }));
      const keep = Math.min(count, Math.max(1, Math.round(count * (1 - explore))));
      const sorted = scored.slice().sort((a, b) => (b.s - a.s) || (a.i - b.i));
      const top = sorted.slice(0, keep).map((x) => mixes[x.i]);
      const restPool = sorted.slice(keep).map((x) => mixes[x.i]);
      const extra = restPool.length && count > keep ? rng.sample(restPool, Math.min(count - keep, restPool.length)) : [];
      return top.concat(extra);
    }

    run(opts) {
      opts = opts || {};
      const rng = new PyRandom(opts.seed);
      let db = this.db;
      const brands = opts.brands || [];
      if (brands.length) {
        const bl = brands.map((b) => String(b).toLowerCase());
        db = db.filter((i) => {
          for (let k = 0; k < bl.length; k++) {
            if (i.brandL.includes(bl[k]) || i.lineL.includes(bl[k])) return true;
          }
          return false;
        });
      }
      if (opts.strength) db = db.filter((i) => i.strength === opts.strength);
      if (db.length < 4) {
        return { error: "Слишком мало вкусов после фильтров — ослабьте условия." };
      }

      const style = opts.style;
      const bold = style === "bold" ? true : style === "classic" ? false : null;
      const size = opts.size || null;
      const tag = opts.tag || null;
      const count = Math.max(1, Math.min(opts.count === undefined ? 5 : Math.trunc(opts.count), 20));
      const profile = opts.profile || null;
      const explore = Math.min(1, Math.max(0, opts.explore === undefined ? 0.3 : +opts.explore));
      const want = profile ? Math.min(count * PREF_POOL, PREF_POOL_MAX) : count;

      const mixes = [];
      const seen = new Set();
      let attempts = 0;
      while (mixes.length < want && attempts < want * 10) {
        attempts++;
        const m = this.generateMix(db, rng, size, bold, tag);
        const uniqShorts = Array.from(new Set(m.items.map((it) => it.short))).sort();
        const key = JSON.stringify(uniqShorts);
        if (seen.has(key)) continue;
        seen.add(key);
        mixes.push(m);
      }

      const picked = profile ? this._rerank(mixes, profile, count, explore, rng) : mixes;
      const out = [];
      for (let i = 0; i < picked.length; i++) {
        const m = picked[i];
        const items = [];
        for (let j = 0; j < m.items.length; j++) {
          const it = m.items[j];
          items.push({
            percent: m.parts[j],
            display: it.display,
            label: it.label,
            flavor: it.flavor,
            description: (it.description || "").slice(0, 220),
            strength: it.strength || "",
            tags: it.tagNames,
          });
        }
        out.push({
          line: m.items.map((it) => `${it.display} [${it.label}]`).join(" \\ "),
          bold: m.bold,
          items,
        });
      }
      return { mixes: out, pool: db.length };
    }
  }

  return { MixGenerator, PyRandom, round2, brandLabel };
});
