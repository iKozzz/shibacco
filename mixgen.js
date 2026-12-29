/*
 * Shibacco — препроцессинг сырой базы вкусов (tobacco_flavors.json) для офлайн-сборки.
 * Используется только в Node (build.js, тесты); браузер получает готовый data.json
 * и работает с generator.js. Бренд-метки общие с браузером — берём из generator.js.
 */
"use strict";

const { brandLabel } = require("./generator.js");

const G = [
  "фрукты", "ягоды", "цитрус", "тропики", "десерты", "сладости/конфеты", "напитки",
  "алкоголь", "чай", "холод/мята", "пряности", "травы/хвоя", "цветы", "орехи",
  "табачный/сигарный", "парфюм",
];

// Совместимость вкусовых групп: 3 — классика, 2 — хорошо, 1 — смело, 0 — плохо. Остальные — 0.8.
const PAIRS = {
  3: [["ягоды", "цитрус"], ["ягоды", "десерты"], ["тропики", "цитрус"], ["фрукты", "ягоды"],
      ["фрукты", "тропики"], ["цитрус", "напитки"], ["цитрус", "холод/мята"],
      ["ягоды", "холод/мята"], ["пряности", "травы/хвоя"], ["парфюм", "цитрус"],
      ["десерты", "орехи"], ["десерты", "напитки"], ["чай", "цитрус"], ["чай", "ягоды"],
      ["алкоголь", "цитрус"], ["алкоголь", "ягоды"], ["пряности", "десерты"],
      ["табачный/сигарный", "десерты"], ["табачный/сигарный", "орехи"],
      ["табачный/сигарный", "пряности"], ["цветы", "ягоды"], ["цветы", "фрукты"],
      ["сладости/конфеты", "ягоды"], ["сладости/конфеты", "фрукты"], ["напитки", "ягоды"],
      ["тропики", "холод/мята"], ["тропики", "десерты"], ["алкоголь", "тропики"]],
  2: [["фрукты", "цитрус"], ["фрукты", "холод/мята"], ["фрукты", "десерты"],
      ["тропики", "напитки"], ["цитрус", "травы/хвоя"], ["цитрус", "пряности"],
      ["ягоды", "травы/хвоя"], ["ягоды", "пряности"], ["чай", "цветы"], ["чай", "пряности"],
      ["чай", "фрукты"], ["чай", "травы/хвоя"], ["парфюм", "цветы"], ["парфюм", "пряности"],
      ["парфюм", "табачный/сигарный"], ["парфюм", "ягоды"], ["алкоголь", "десерты"],
      ["алкоголь", "пряности"], ["алкоголь", "табачный/сигарный"], ["алкоголь", "травы/хвоя"],
      ["орехи", "пряности"], ["орехи", "напитки"], ["цветы", "цитрус"], ["цветы", "травы/хвоя"],
      ["травы/хвоя", "холод/мята"], ["сладости/конфеты", "цитрус"],
      ["сладости/конфеты", "тропики"], ["сладости/конфеты", "напитки"],
      ["сладости/конфеты", "холод/мята"], ["напитки", "холод/мята"], ["напитки", "алкоголь"],
      ["алкоголь", "фрукты"], ["табачный/сигарный", "напитки"], ["цветы", "холод/мята"],
      ["десерты", "сладости/конфеты"], ["напитки", "фрукты"], ["чай", "тропики"]],
  1: [["травы/хвоя", "фрукты"], ["пряности", "фрукты"], ["пряности", "тропики"],
      ["орехи", "ягоды"], ["орехи", "фрукты"], ["табачный/сигарный", "ягоды"],
      ["табачный/сигарный", "цитрус"], ["парфюм", "фрукты"], ["парфюм", "тропики"],
      ["цветы", "десерты"], ["цветы", "алкоголь"], ["холод/мята", "десерты"],
      ["чай", "десерты"], ["травы/хвоя", "тропики"], ["травы/хвоя", "алкоголь"],
      ["пряности", "напитки"], ["орехи", "тропики"], ["пряности", "холод/мята"],
      ["парфюм", "алкоголь"], ["табачный/сигарный", "фрукты"], ["цветы", "тропики"],
      ["травы/хвоя", "напитки"], ["чай", "алкоголь"], ["чай", "холод/мята"]],
  0: [["орехи", "цитрус"], ["парфюм", "сладости/конфеты"],
      ["табачный/сигарный", "сладости/конфеты"], ["орехи", "холод/мята"],
      ["парфюм", "десерты"], ["орехи", "алкоголь"], ["травы/хвоя", "десерты"],
      ["травы/хвоя", "сладости/конфеты"], ["парфюм", "напитки"]],
};

const SAME_GROUP = 2.2;
const DEFAULT_COMPAT = 0.8;

// Порядок обхода важен: поздние записи перезаписывают ранние (в Python порядок dict — 3, 2, 1, 0,
// а JS Object.entries на числовых ключах перебрал бы 0, 1, 2, 3 — задаём явно).
const PAIR_MAP = new Map();
for (const score of [3, 2, 1, 0]) {
  for (const [a, b] of PAIRS[score]) {
    PAIR_MAP.set(a + "\u0000" + b, score);
    PAIR_MAP.set(b + "\u0000" + a, score);
  }
}

function groupCompat(a, b) {
  if (a === b) return SAME_GROUP;
  const v = PAIR_MAP.get(a + "\u0000" + b);
  return v === undefined ? DEFAULT_COMPAT : v;
}

function compatMatrix() {
  return G.map((a) => G.map((b) => groupCompat(a, b)));
}

const ING = {
  "лимон": ["лимон", "lemon", "limon", "лемонграсс"], "лайм": ["лайм", "lime"], "апельсин": ["апельсин", "orange"],
  "грейпфрут": ["грейпфрут", "grapefruit"], "мандарин": ["мандарин"], "бергамот": ["бергамот"],
  "юдзу": ["юдзу", "юзу", "yuzu"], "клубника": ["клубни", "strawberr"], "малина": ["малин", "raspberr"],
  "черника": ["черник", "blueberr", "bilberr"], "вишня": ["вишн", "cherry"], "смородина": ["смородин", "currant"],
  "ежевика": ["ежевик", "blackberr"], "клюква": ["клюкв"], "земляника": ["земляник"],
  "облепиха": ["облепих"], "арбуз": ["арбуз", "watermelon"], "дыня": ["дын", "melon"],
  "персик": ["персик", "peach"], "абрикос": ["абрикос"], "яблоко": ["яблок", "apple"], "груша": ["груш", "pear"],
  "виноград": ["виноград", "grape"], "слива": ["слива", "сливы", "сливой", "сливу", "сливов", "чернослив", "plum"], "гранат": ["гранат"], "киви": ["киви", "kiwi"],
  "инжир": ["инжир", "fig"], "манго": ["манго", "mango"], "маракуйя": ["маракуй", "passion"],
  "ананас": ["ананас", "pineapple"], "банан": ["банан", "banana"], "кокос": ["кокос", "coconut"],
  "личи": ["личи", "lychee"], "гуава": ["гуав", "guava"], "фейхоа": ["фейхоа", "feijoa"],
  "мята": ["мят", "mint", "wintergreen"], "газировка": ["газиров", "содов", "soda", "шипучк"], "конфеты": ["конфет", "candy", "драже", "леденц", "тик-так"], "папайя": ["папай", "papaya"], "барбарис": ["барбарис", "barberry"], "крыжовник": ["крыжовн", "gooseberry"], "холодок": ["холод", "арктик", "ice", "лёд", "ледян"], "эвкалипт": ["эвкалипт"],
  "базилик": ["базилик", "basil"], "огурец": ["огур", "cucumber"], "хвоя": ["хвой", "хвоя", "пихт", "сосн", "кедр", "pine"],
  "розмарин": ["розмарин"], "чабрец": ["чабрец"], "лаванда": ["лаванд", "lavender"], "роза": ["роза", "розы", "розой", "rose"],
  "жасмин": ["жасмин", "jasmine"], "бузина": ["бузин"], "корица": ["кориц", "cinnamon"], "кардамон": ["кардамон"],
  "имбирь": ["имбир", "ginger"], "гвоздика": ["гвоздик"], "перец": ["перец", "перц", "pepper"], "чили": ["чили", "chili"],
  "анис": ["анис", "бадьян"], "ваниль": ["ванил", "vanil"], "карамель": ["карамел", "caramel"],
  "шоколад": ["шоколад", "chocolate", "какао", "brownie", "брауни"], "сливки": ["сливк", "сливочн", "cream", "крем"],
  "сливочное масло": ["сливочное масло"], "мёд": ["мёд", "мед", "honey"], "йогурт": ["йогурт"],
  "печенье": ["печень", "cookie", "вафл"], "чизкейк": ["чизкейк", "cheesecake"], "пломбир": ["пломбир", "мороже"],
  "кофе": ["кофе", "coffee", "капучино", "латте"], "кола": ["кола", "cola", "пепси"], "лимонад": ["лимонад", "lemonade"],
  "тоник": ["тоник"], "энергетик": ["энергетик", "energy"], "чай": ["чай", "tea", "улун", "матча", "пуэр", "ройбуш"],
  "ром": ["ром ", "ромов", "rum"], "виски": ["виски", "whisk"], "джин": ["джин", "gin "], "вино": ["вино", "вина", "wine"],
  "шампанское": ["шампан", "просекко", "prosecco"], "мохито": ["мохито", "mojito"], "коньяк": ["коньяк", "cognac", "бренди"],
  "орех": ["орех", "грецкийорех", "nut", "фундук", "миндал"], "арахис": ["арахис", "peanut"], "фисташка": ["фисташ", "pistach"],
  "сигара": ["сигар", "cigar", "хабано"], "парфюм": ["парфюм", "perfume", "parfum", "мускус"],
  "жвачка": ["жвачк", "gum", "баблгам"], "мармелад": ["мармелад", "желе", "jelly"],
};

const CLASSIC = [
  ["лимон", "кола"], ["кола", "карамель"], ["кола", "вишня"], ["кола", "ваниль"], ["лайм", "мята"],
  ["лайм", "малина"], ["клубника", "банан"], ["клубника", "сливки"], ["клубника", "шампанское"],
  ["арбуз", "мята"], ["арбуз", "дыня"], ["дыня", "огурец"], ["огурец", "лайм"], ["огурец", "джин"],
  ["манго", "маракуйя"], ["маракуйя", "клюква"], ["маракуйя", "мята"], ["ананас", "кокос"],
  ["ананас", "ром"], ["кокос", "шоколад"], ["банан", "шоколад"], ["банан", "карамель"],
  ["вишня", "шоколад"], ["малина", "шоколад"], ["черника", "лимон"], ["черника", "сливки"],
  ["смородина", "мята"], ["смородина", "хвоя"], ["клюква", "мята"], ["клюква", "хвоя"],
  ["грейпфрут", "малина"], ["грейпфрут", "розмарин"], ["грейпфрут", "тоник"], ["апельсин", "шоколад"],
  ["апельсин", "корица"], ["апельсин", "гвоздика"], ["яблоко", "корица"], ["груша", "корица"],
  ["груша", "сливки"], ["персик", "чай"], ["персик", "маракуйя"], ["персик", "ваниль"],
  ["абрикос", "ваниль"], ["слива", "корица"], ["инжир", "мёд"], ["мёд", "корица"],
  ["сливочное масло", "корица"], ["сливочное масло", "карамель"], ["карамель", "арахис"],
  ["карамель", "кофе"], ["кофе", "ваниль"], ["кофе", "орех"], ["ваниль", "сигара"],
  ["коньяк", "сигара"], ["виски", "сигара"], ["кофе", "сигара"], ["бергамот", "чай"],
  ["лаванда", "черника"], ["лаванда", "лимон"], ["роза", "личи"], ["роза", "малина"],
  ["жасмин", "груша"], ["жасмин", "чай"], ["бузина", "лимон"], ["базилик", "клубника"],
  ["базилик", "лимон"], ["имбирь", "лимон"], ["имбирь", "мёд"], ["перец", "грейпфрут"],
  ["чили", "манго"], ["чили", "шоколад"], ["кардамон", "кофе"], ["парфюм", "бергамот"],
  ["парфюм", "грейпфрут"], ["парфюм", "лимон"], ["юдзу", "мёд"], ["фейхоа", "киви"],
  ["киви", "клубника"], ["гуава", "лайм"], ["личи", "малина"], ["облепиха", "мёд"],
  ["облепиха", "апельсин"], ["эвкалипт", "ананас"], ["мохито", "малина"], ["виноград", "мята"],
  ["гранат", "лимон"], ["энергетик", "клюква"], ["лимонад", "клубника"], ["йогурт", "персик"],
  ["чизкейк", "черника"], ["печенье", "молоко"], ["пломбир", "вишня"], ["жвачка", "арбуз"],
  ["мармелад", "кола"],
];

const CLASH = [["сигара", "жвачка"], ["парфюм", "жвачка"], ["кола", "огурец"], ["йогурт", "лимон"],
               ["сливки", "грейпфрут"], ["сливки", "лайм"], ["энергетик", "сигара"], ["мармелад", "сигара"]];

const CLEAN_FOR_ING = [
  [/(?<![а-яёa-z])(?:без|вместо|никакого|нет)\s+(?:[а-яёa-z\-]+\s+){0,2}[а-яёa-z\-]+/gi, " "],
  [/pineapple|pinepas/gi, " ананас "],
  [/pineberry/gi, " земляника "],
  [/rosehip/gi, " шиповник "],
  [/роза\s+вкуса/gi, " профиль вкуса "],
  [/холодильник[а-яё]*/gi, " "],
  [/холодн[а-яё]+\s+(?:осен|зимн|утр|вечер|дн|ноч)[а-яё]*/gi, " "],
  [/энергетик[ауи]\s+[а-яё]+\s+мор[яе]/gi, " "],
  [/ромов[а-яё]+\s+баб[а-яё]*/gi, " выпечка "],
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripChars(s, chars) {
  const esc = escapeRegExp(chars).replace(/\-/g, "\\-");
  return s.replace(new RegExp("^(?:[" + esc + "])+|(?:[" + esc + "])+$", "g"), "");
}

function findIngredientsOrdered(text) {
  let t = " " + text.toLowerCase() + " ";
  for (const [rx, repl] of CLEAN_FOR_ING) t = t.replace(rx, repl);

  const found = []; // [ing, pos] в порядке обхода ING
  for (const [ing, stems] of Object.entries(ING)) {
    let pos = null;
    for (const s of stems) {
      let pat = "(?<![а-яёa-z])" + escapeRegExp(s);
      if (s === "лимон") pat += "(?!ад)";
      else if (s === "lemon") pat += "(?!ade)";
      else if (s === "кола") pat += "(?!д)";
      else if (s === "ром ") pat = "(?<![а-яёa-z])ром(?![а-яёa-z])";
      const m = new RegExp(pat).exec(t);
      if (m && (pos === null || m.index < pos)) pos = m.index;
    }
    if (pos !== null) found.push([ing, pos]);
  }

  let names = new Map(found);
  if (names.has("сливочное масло")) names.delete("сливки");
  if (names.has("виноград") && !/(?<![а-яё])вин(о|а|ом|ное|ный|ная)(?![а-яё])|wine/.test(t)) {
    names.delete("вино");
  }
  // Стабильная сортировка по позиции (при равенстве — порядок ING, как в Python sorted по dict)
  return Array.from(names.entries())
    .map(([ing, p], i) => [ing, p, i])
    .sort((a, b) => (a[1] - b[1]) || (a[2] - b[2]))
    .map((x) => x[0]);
}

function findIngredients(text) {
  return new Set(findIngredientsOrdered(text));
}

const CYR_RE = /[а-яё]/i;

function shortName(flavor) {
  let s = flavor.trim();
  const m = /^(.*?)\s*\((.*?)\)\s*(.*)$/.exec(s);
  if (m) {
    const inner = m[2].trim(), tail = m[3].trim();
    const out = stripChars(m[1].trim(), " —-");
    if (findIngredients(inner).size && !findIngredients(out).size) {
      s = inner;
    } else if (out && CYR_RE.test(out)) {
      s = (out + " " + tail).trim();
    } else if (CYR_RE.test(inner) && !CYR_RE.test(out)) {
      s = inner;
    } else if (!out) {
      s = inner;
    }
  }
  s = s.replace(/^[^0-9a-zа-яё]+/i, "");
  s = stripChars(s.replace(/\s+—\s+/g, "-"), " —-");
  s = stripChars(s.replace(/\s+/g, " "), " ,.-");
  return CYR_RE.test(s) ? s.toLowerCase() : s;
}

const MODIFIERS = `
спел сочн сладк кисл кисло лесн садов дик красн зел[её]н ч[её]рн бел ж[её]лт розов ледян холодн
свеж л[её]гк натурал классич медов молод домашн нежн ярк тёмн темн спелого спелой настоящ сицилийск
сок сочн цедр мякот без косточк
wild ripe sour sweet ice icy fresh green red black white yellow yelow golden juicy pink classic real bitter good
bomb shock juice garden burley terror cigarro aroma fruit dark light afzal brume adalya overdose sapphire
`;
const MODIFIER_RE = new RegExp("^(?:" + MODIFIERS.trim().split(/\s+/).join("|") + ")");
const WORD_RE = /[a-zа-яё]+/g;

const COMPOSITE_INGS = new Set(["мохито"]);
const COMPOSITE_WORDS = /(коктейл|пунш|микс|mix|купаж|ассорти|смузи|шейк|shake|сангри|глинтвейн|пина|колад|мультифрукт|тутти|фрутти|сад|лето|летн|зимн|тропическ|экзотик|фруктов|ягодн|цитрусов)/;

const STEMS = Array.from(new Set(Object.values(ING).flat()))
  .sort((a, b) => b.length - a.length)
  .map((st) => st.trim())
  .filter((st) => st.length >= 3);

function stemMatch(word, stem) {
  if (!word.startsWith(stem)) return word === stem;
  const tail = word.length - stem.length;
  return stem.length >= 5 || tail <= (stem.length === 4 ? 4 : 3);
}

function hasStem(w) {
  for (let i = 0; i < STEMS.length; i++) if (stemMatch(w, STEMS[i])) return true;
  return false;
}

function isSimpleFlavor(flavor, short, nameIngs, desc) {
  const main = nameIngs.filter((i) => i !== "холодок");
  if (main.length !== 1 || COMPOSITE_INGS.has(main[0])) return false;
  const text = short.toLowerCase();
  if (COMPOSITE_WORDS.test(text)) return false;
  const words = text.match(WORD_RE) || [];
  for (const w of words) {
    if (w.length <= 2 || MODIFIER_RE.test(w)) continue;
    if (hasStem(w)) continue;
    return false;
  }
  const d = desc || "";
  if (d.length < 350 && !/миксу|сочета|комбинир/.test(d.toLowerCase())) {
    const nameSet = new Set(nameIngs);
    const extra = findIngredientsOrdered(d).filter(
      (x) => !nameSet.has(x) && !["холодок", "сигара", "сливки", "мёд", "ваниль", "карамель"].includes(x)
    );
    if (extra.length >= 2) return false;
  }
  return true;
}

const MIX_LINES = /(shot|шот|гид|hit by blackburn|арктик микс|arctic|matchline|bartender|xperience|brilliant|aroma line|limited|perfume|парфюм)/i;

function countComponents(r, short, nameIngs, descIngs) {
  const mainArr = nameIngs.length ? nameIngs : descIngs.filter((i) => i !== "сигара").slice(0, 3);
  const main = new Set(mainArr.filter((i) => i !== "холодок"));
  let n = main.size;
  let extraWords = 0;
  const words = short.toLowerCase().match(WORD_RE) || [];
  for (const w of words) {
    if (w.length <= 2 || MODIFIER_RE.test(w) || hasStem(w)) continue;
    extraWords++;
  }
  if (extraWords && n) n += 1;
  if (MIX_LINES.test(r.line || "")) n = Math.max(n, 3);
  return n;
}

function displayName(short, nameIngs, descIngs, brand) {
  const hasCyr = CYR_RE.test(short);
  if (nameIngs.length === 1 && short.split(/\s+/).length <= 2 && !short.includes(nameIngs[0]) &&
      /(ы|а|и|я|ого|ей|ой)$/.test(short)) {
    return nameIngs[0];
  }
  if (nameIngs.length) {
    if (!hasCyr) return nameIngs.slice(0, 3).join(" ");
    if (short.length > 30 || short.split(",").length - 1 >= 2) {
      let head = short.split(/[,(]/)[0].trim();
      head = head.replace(/\s+(с|и|в|на|со)$/, "");
      for (const ing of nameIngs) {
        const m = new RegExp("(?<![а-яёa-z])" + escapeRegExp(ing.slice(0, 4))).exec(head);
        if (m && m.index > 3) {
          head = (head.slice(0, m.index).trim()).replace(/\s+(с|и|в|на|со)$/, "");
          break;
        }
      }
      const ings = nameIngs.slice(0, 4).join(", ");
      return head && !ings.includes(head) ? `${head} (${ings})` : ings;
    }
    return short;
  }
  const extra = descIngs.filter((i) => i !== "холодок" && i !== "сигара").slice(0, 3);
  if (extra.length) return `${short} (${extra.join(", ")})`;
  return `${short} [${brand}]`;
}

// Крепость по бренду/линейке по умолчанию
const LINE_STRENGTH = {
  "лёгкий": new Set(["starline", "brusko", "adalya", "afzal", "bliss", "joy", "swag", "blansh",
                     "sebero классика", "sebero арктик микс", "поп", "satyr aroma line", "banger", "burn black"]),
  "средний": new Set(["darkside", "darkside shot", "darkside xperience", "must have", "deus", "palitra", "limited",
                      "sebero", "sebero блэк", "sebero гид", "jent", "сарма", "хулиган", "satyr classic",
                      "satyr brilliant collection", "snobless", "matchline", "morpheus", "antagonist", "brume",
                      "marinage", "smoke angels", "kraken"]),
  "крепкий": new Set(["bonche", "bonche bartender", "bonshe select", "overdose", "tangiers original", "wto",
                      "dominicana", "nicaragua", "caribbean blend", "italy", "tanzania", "dogma моносорты",
                      "dogma парфюм", "dogma limited", "dogma вкусовая", "dogma (турусы)", "trofimoff’s",
                      "trofimoff's", "trofimoff’s terror", "trofimoff’s no aroma", "trofimoff’s cigarro",
                      "darkside sabotage", "jent cigar", "nаш cigar", "naш cigar", "северный", "hit by blackburn",
                      "sapphire", "palitra heavy", "deus perfume", "хyлиган hard", "хулиган зомби", "kraken strong"]),
};

function inferStrength(brand, line, strength) {
  if (strength) return strength;
  for (const key of [line.trim().toLowerCase(), brand.trim().toLowerCase()]) {
    for (const [level, names] of Object.entries(LINE_STRENGTH)) {
      if (names.has(key)) return level;
    }
  }
  return "средний";
}

const MIX_MARKER_RE = /\s(?:и|с|со|в|and|with)\s|[+\/,&]|микс|mix|коктейл|ассорти|сет\b/i;

// Мономикс — готовая сборка нескольких вкусов в одной позиции (название с 2+ ингредиентами или признаком смеси).
function isMonoMix(short, nameIngs) {
  return nameIngs.length >= 2 || MIX_MARKER_RE.test(" " + short + " ");
}

// Одиночный вкус без распознанных ингредиентов: короткое название без признаков смеси.
function isSingleFlavorName(short) {
  if (MIX_MARKER_RE.test(" " + short + " ")) return false;
  const words = short.match(WORD_RE) || [];
  return words.length >= 1 && words.length <= 3;
}

/**
 * Препроцессинг сырых строк tobacco_flavors.json.
 * Возвращает массив подготовленных объектов (аналог бывшего mixgen.load_db).
 */
function loadDb(rows) {
  const items = [];
  for (const r of rows) {
    const lineVal = r.line || r.brand;
    if (r.type === "капсула" || r.type === "сигара" || lineVal.toLowerCase().includes("hookah cigar")) continue;
    const tags = (r.tags || "").split(", ").filter(Boolean);
    const nameTags = new Set(tags);
    const desc = r.description || "";
    const text = r.flavor + " " + desc;
    const nameIngs = findIngredientsOrdered(r.flavor);
    const descIngs = findIngredientsOrdered(desc);
    const short = shortName(r.flavor);
    const alone = nameIngs.length === 0 && isSingleFlavorName(short);
    const row = Object.assign({}, r, { line: lineVal, strength: inferStrength(r.brand, lineVal, r.strength || "") });
    items.push(Object.assign({}, row, {
      tagset: nameTags,
      ings: findIngredients(text),
      name_ings: new Set(nameIngs.length ? nameIngs : alone ? [] : descIngs.slice(0, 2)),
      short,
      alone,
      display: alone ? short : displayName(short, nameIngs, descIngs, r.brand).replace(/\s*\[[^\]]+\]$/, ""),
      label: brandLabel(r.brand, lineVal),
      complexity: Math.max(1, nameIngs.length || descIngs.slice(0, 3).length),
      n_ings: countComponents(row, short, nameIngs, descIngs),
      composite: isMonoMix(short, nameIngs),
    }));
  }
  return items.filter((i) => i.tagset.size > 0);
}

module.exports = {
  G, PAIRS, ING, CLASSIC, CLASH,
  groupCompat, compatMatrix, loadDb, brandLabel,
  shortName, displayName, findIngredients, inferStrength, isSimpleFlavor, countComponents,
};
