#!/usr/bin/env node
/*
 * Shibacco — обновление базы вкусов с hookahmarket.group (чистый Node.js, без зависимостей).
 *
 * Пайплайн запускается по желанию:  node update.js   (или npm run update)
 * Можно вызывать периодически внешним планировщиком — функция updateBase() экспортируется.
 *
 * 1. Забирает все товары категории «Табак для кальяна» через WooCommerce Store API.
 * 2. Извлекает бренд/линейку/вкус, сжимает описание до сухого вкусового описания
 *    (убирает веса, цены, маркетинг, повторы названия и длинные истории).
 * 3. Восстанавливает вкусовые теги по полному исходному тексту, убирает копии
 *    одного вкуса в разных весах и заменяет tobacco_flavors.json.
 * 4. Пересобирает data.json через build.js.
 *
 * Дополнительно: node update.js --dry-run — показать статистику и примеры, не меняя файлы.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { G, findIngredients } = require("./mixgen.js");

const HERE = __dirname;
const RAW_DB_PATH = path.join(HERE, "tobacco_flavors.json");
const CATALOG_URL = "https://hookahmarket.group/product-category/tabaki-dlya-kalyana/";
const API_ROOT = "https://hookahmarket.group/wp-json/wc/store/v1";
const CATEGORY_SLUG = "tabaki-dlya-kalyana";
const FALLBACK_CATEGORY_ID = 35103;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const MAX_DESC = 115;

// Канонические названия брендов (совместимы с brandLabel в generator.js и LINE_STRENGTH в mixgen.js).
const BRAND_ALIASES = [
  ["ХУЛИГАН", ["хулиган", "хyлиган", "хулигн"]],
  ["Burn BLACK", ["burn black", "blackburn", "black burn"]],
  ["DARKSIDE", ["darkside", "dark side", "дарксайд"]],
  ["SEBERO", ["sebero", "северо"]],
  ["MUST HAVE", ["must have", "musthave"]],
  ["BONCHE", ["bonche", "bonshe"]],
  ["Muassel", ["muassel"]],
  ["PALITRA", ["palitra", "палитра"]],
  ["DOGMA", ["dogma", "дгм"]],
  ["Overdose", ["overdose"]],
  ["DEUS", ["deus"]],
  ["САРМА", ["сарма", "sarma"]],
  ["TROFIMOFF'S", ["trofimoff"]],
  ["STARLINE", ["starline", "старлайн"]],
  ["BANGER", ["banger"]],
  ["WTO", ["wto", "world tobacco"]],
  ["KRAKEN", ["kraken"]],
  ["SATYR", ["satyr", "сатир"]],
  ["JENT", ["jent"]],
  ["Sapphire", ["sapphire"]],
  ["NAШ", ["наш", "nаш", "nash"]],
  ["JOY", ["joy"]],
  ["СЕВЕРНЫЙ", ["северный", "cеверный"]],
  ["БАЗА", ["база"]],
  ["BLISS", ["bliss"]],
  ["BRUSKO", ["brusko"]],
  ["SWAG", ["swag"]],
  ["ADALYA", ["adalya"]],
  ["BLANSH", ["blansh"]],
  ["Antagonist", ["antagonist"]],
  ["MORPHEUS", ["morpheus"]],
  ["AFZAL", ["afzal"]],
  ["MATCHLINE", ["matchline"]],
  ["BRUME", ["brume"]],
  ["Marinage", ["marinage"]],
  ["Smoke Angels", ["smoke angels"]],
  ["Snobless", ["snobless", "сноблесс"]],
  ["Tangiers", ["tangiers"]],
  ["Take", ["take"]],
  ["Original", ["original"]],
  ["Inca", ["inca"]],
].map(([brand, aliases]) => ({
  brand,
  re: new RegExp("(?<![а-яёa-z])(?:" + aliases.map(escapeRegExp).join("|") + ")", "i"),
}));

// Соответствие ингредиента вкусовой группе (выведено по существующей базе 2179 позиций).
const ING_GROUP = {
  "абрикос": "фрукты", "ананас": "тропики", "анис": "пряности", "апельсин": "цитрус",
  "арахис": "орехи", "арбуз": "фрукты", "базилик": "травы/хвоя", "банан": "тропики",
  "барбарис": "ягоды", "бергамот": "цитрус", "бузина": "ягоды", "ваниль": "десерты",
  "вино": "алкоголь", "виноград": "фрукты", "виски": "алкоголь", "вишня": "ягоды",
  "газировка": "напитки", "гвоздика": "пряности", "гранат": "фрукты", "грейпфрут": "цитрус",
  "груша": "фрукты", "гуава": "тропики", "джин": "алкоголь", "дыня": "фрукты",
  "ежевика": "ягоды", "жасмин": "цветы", "жвачка": "сладости/конфеты", "земляника": "ягоды",
  "имбирь": "пряности", "инжир": "фрукты", "йогурт": "десерты", "карамель": "десерты",
  "кардамон": "пряности", "киви": "тропики", "клубника": "ягоды", "клюква": "ягоды",
  "кокос": "тропики", "кола": "напитки", "конфеты": "сладости/конфеты", "коньяк": "алкоголь",
  "корица": "пряности", "кофе": "напитки", "крыжовник": "ягоды", "лаванда": "цветы",
  "лайм": "цитрус", "лимонад": "напитки", "лимон": "цитрус", "личи": "тропики",
  "малина": "ягоды", "мандарин": "цитрус", "манго": "тропики", "маракуйя": "тропики",
  "мармелад": "сладости/конфеты", "мёд": "десерты", "мохито": "алкоголь", "мята": "холод/мята",
  "облепиха": "ягоды", "огурец": "травы/хвоя", "орех": "орехи", "папайя": "тропики",
  "парфюм": "парфюм", "перец": "пряности", "персик": "фрукты", "печенье": "десерты",
  "пломбир": "десерты", "роза": "цветы", "розмарин": "травы/хвоя", "ром": "алкоголь",
  "сигара": "табачный/сигарный", "слива": "фрукты", "сливки": "десерты",
  "сливочное масло": "десерты", "смородина": "ягоды", "тоник": "напитки", "фейхоа": "тропики",
  "фисташка": "орехи", "хвоя": "травы/хвоя", "холодок": "холод/мята", "чабрец": "травы/хвоя",
  "чай": "чай", "черника": "ягоды", "чизкейк": "десерты", "чили": "пряности",
  "шампанское": "алкоголь", "шоколад": "десерты", "эвкалипт": "холод/мята",
  "энергетик": "напитки", "юдзу": "цитрус", "яблоко": "фрукты",
};

// Дополнительные слова для групп, которые не покрываются словарём ингредиентов.
const wordRe = (src) => new RegExp("(?<![а-яёa-z])(?:" + src + ")(?![а-яёa-z])", "i");
const EXTRA_TAG_RULES = [
  ["ягоды", wordRe("ягод[а-яё]*|малин[а-яё]*|клубник[а-яё]*|черник[а-яё]*|смородин[а-яё]*|брусник[а-яё]*|клюкв[а-яё]*|крыжовник[а-яё]*|ежевик[а-яё]*|голубик[а-яё]*|земляник[а-яё]*|барбарис[а-яё]*|облепих[а-яё]*")],
  ["фрукты", wordRe("фрукт[а-яё]*|мультифрукт[а-яё]*|яблок[а-яё]*|груш[а-яё]*|слив[а-яё]*|персик[а-яё]*|абрикос[а-яё]*|арбуз[а-яё]*|дын[яюеи][а-яё]*|гранат[а-яё]*|виноград[а-яё]*|инжир[а-яё]*|айв[а-яё]*")],
  ["тропики", wordRe("тропич[а-яё]*|экзотич[а-яё]*|манго|ананас[а-яё]*|папай[а-яё]*|кокос[а-яё]*|гуав[а-яё]*|личи|маракуй[а-яё]*|киви|банан[а-яё]*|драконий|фейхо[а-яё]*|мангустин[а-яё]*")],
  ["табачный/сигарный", wordRe("сигар[а-яё]*|cigar[а-яё]*|хабан[а-яё]*|берли|бёрли|burley|табачн[а-яё]*")],
  ["парфюм", wordRe("парфюм[а-яё]*|perfume|parfum|мускус[а-яё]*|одеколон[а-яё]*|духи")],
  ["цветы", wordRe("цветочн[а-яё]*|цветы|фиалк[а-яё]*|ирис|пион[а-яё]*|орхиде[а-яё]*|лили[яи]|хризантем[а-яё]*|ромашк[а-яё]*|лаванд[а-яё]*|жасмин[а-яё]*|роз[аыу]|бузин[а-яё]*|пачули")],
  ["чай", wordRe("чай[а-яё]*|tea|улун[а-яё]*|матча|пуэр|ройбуш")],
  ["холод/мята", wordRe("ментол[а-яё]*|холод[а-яё]*|арктик[а-яё]*|ледян[а-яё]*|лёд|ice|frost|wintergreen")],
  ["напитки", wordRe("коктейл[а-яё]*|милкшейк|молкшейк|шейк|смузи|сок|газировк[а-яё]*|газированн[а-яё]*|лимонад[а-яё]*|тоник|энергетик[а-яё]*|квас[а-яё]*|апероль|пиво|морс[а-яё]*|сидр[а-яё]*")],
  ["десерты", wordRe("десерт[а-яё]*|пирог[а-яё]*|торт[а-яё]*|печень[а-яё]*|вафл[а-яё]*|брауни|чизкейк[а-яё]*|пудинг[а-яё]*|зефир[а-яё]*|пастил[а-яё]*|маршмеллоу|пломбир[а-яё]*|мороженое|крем-брюле|тирамису|пахлав[а-яё]*|сливк[а-яё]*|сливочн[а-яё]*|ваниль[а-яё]*|карамел[а-яё]*|шоколад[а-яё]*|мёд[а-яё]*|мед[а-яё]*|йогурт[а-яё]*|сорбет[а-яё]*|варень[а-яё]*|молочк[а-яё]*")],
  ["сладости/конфеты", wordRe("конфет[а-яё]*|леденц[а-яё]*|жвачк[а-яё]*|мармелад[а-яё]*|драже|тик-так|баблгам|сладкая вата|желе")],
  ["пряности", wordRe("прян[а-яё]*|специ[а-яё]*|перец|перца|кориц[а-яё]*|кардамон[а-яё]*|имбир[а-яё]*|гвоздик[а-яё]*|анис[а-яё]*|бадьян|шафран[а-яё]*|куркум[а-яё]*|кориандр[а-яё]*|фенхел[а-яё]*")],
  ["травы/хвоя", wordRe("трав[а-яё]*|хво[яи][а-яё]*|сосн[а-яё]*|кедр[а-яё]*|ель|ели|ёлк[а-яё]*|пихт[а-яё]*|розмарин[а-яё]*|чабрец[а-яё]*|базилик[а-яё]*|шалфей|огурц[а-яё]*|огурец|ревен[а-яё]*|щавел[а-яё]*|крапив[а-яё]*|вербен[а-яё]*|тархун[а-яё]*")],
  ["алкоголь", wordRe("алкогол[а-яё]*|текил[а-яё]*|абсент[а-яё]*|виски|ром|джин|коньяк[а-яё]*|бренди|вино|вина|шампан[а-яё]*|просекко|мохито|байлис|сангри|глинтвейн|когнак[а-яё]*")],
];

const GENERIC_PREFIX = /^(?:\s*(?:SALE|NEW|ХИТ|МРК|CB\d+|[A-Z]{2,4}\d+)\s+)*(?:Кальянная смесь|Кальянный табак|Табак для кальяна|Кальянный табак для кальяна|Табак|Кальянная капсула|Капсула)\s+/i;
const WEIGHT_TAIL = /[,.\s]*(?:\(?\d+(?:[.,]\d+)?\s*(?:гр?|грамм\w*|g|кг|kg)\)?|\(\s*\d+\s*банки?\s*\)|(?<![а-яёa-z])\d+\s*банки?(?![а-яёa-z])|(?<![а-яёa-z])МРК(?![а-яёa-z])|(?<![а-яёa-z])TNG(?![а-яёa-z])|(?<![а-яёa-z])S\d+(?![а-яёa-z])|(?<![а-яёa-z])CB\d+(?![а-яёa-z])|\d+\/10)+\s*\.?\s*$/i;

const HTML_ENTITIES = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…",
};

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : " ";
    }
    return HTML_ENTITIES[e.toLowerCase()] ?? " ";
  });
}

function htmlToText(html) {
  return decodeEntities(String(html || "")
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function normalizeKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-zа-яё0-9]/g, "");
}

const BOILERPLATE_LINE = /^(?:масса нетто|вес|объём|объем|крепость|цена|стоимость|срок годности|производитель|страна|бренд|артикул|sku|группа|в тубусе|цена за|доставка|оплата|в избранное|удалить|поделиться|купить|добавить в корзину)\b/i;
const CATALOG_PREFIX = /^.{0,160}?(?:табак для кальяна|кальянная смесь|кальянный табак),?\s*\d+\s*(?:г|гр)\.?\s*[—–-]?\s*/i;
const FLUFF = /не оставит|равнодушн|идеален|идеально|отличный выбор|подарит|наслажд|погружа|атмосфер|для любител|любителям|для тех, кто|вдох|затяжк|попробуй|незабываем|уникальн|совершенн|лучший|топовый|почувствуй|впечатлен|украшен|вечеринк|времяпрепровожд|детств|воспоминан|вспомните|представьте|первый раз|как в первый|станет|созда(?:ёт|ет)|приносит радость|задаёт настроение|подходит для|неплохо курится|покупай|купить|заказ|скидк|акци|рубл|цена|вес|масса|нетто|кальян|табак для|вкусовые ноты по каталогу/i;
const TALE_START = /\s+(?:вспомните|представьте|когда[- ]то|как в детстве|задумайтесь|попробуйте|с первой затяжки|идеально|незабываем|этот табак|он offers|созда(?:ёт|ет)|подарит|для тех|для любител|очень сочный и выделяющийся)[\s\S]*$/i;
const DESCRIPTIVE = /сладк|кисл|терпк|освеж|сочн|нежн|прян|дымн|кремов|прохлад|ягодн|фруктов|цитрусов|десертн|аромат|вкус|нот[аыи]|послевкуси|мякоть|цедр|свежест|горчинк|бархат|насыщен|мягк|л[её]гк|т[её]пл|тих|тонк|глубин|оттенк|акцент|профиль/i;

/**
 * Сжимает описание товара до короткой вкусовой характеристики.
 * Убирает техническую информацию, маркетинг, повтор названия и длинные истории.
 */
function compressDescription(rawHtml, flavor) {
  let text = htmlToText(rawHtml);
  const wishlist = text.search(/в избранное|добавить в избранное|удалить из избранного|поделиться/i);
  if (wishlist >= 0) text = text.slice(0, wishlist);

  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const flavorKey = normalizeKey(flavor);
  const candidates = [];

  for (let rawLine of lines) {
    rawLine = rawLine.replace(/^\s*(?:•|▪|–|-)\s*/, "").trim();
    if (!rawLine) continue;
    rawLine = rawLine.replace(CATALOG_PREFIX, "").trim();
    if (!rawLine || BOILERPLATE_LINE.test(rawLine)) continue;

    let body = rawLine
      .replace(/^Ароматический профиль\s*[—–-]\s*/i, "")
      .replace(/^Вкусовые ноты(?:\s+по каталогу производителя)?\s*[—–-]\s*/i, "")
      .replace(/^Крепость\s*[—–:]\s*.*$/i, "")
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:г|гр|грамм\w*|кг|рублей?|₽)\b\.?/gi, " ")
      .replace(/^[\s—–\-:.,]+|[\s—–\-:.,]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!body || FLUFF.test(body)) continue;

    // Отсечь второстепенные предложения и истории, оставив первую вкусовую мысль.
    const sentences = body.split(/(?<=[.!?])\s+/);
    for (const sent of sentences) {
      let s = sent.replace(TALE_START, "").trim();
      if (!s || FLUFF.test(s)) continue;
      if (s.length > MAX_DESC) {
        const clause = s.split(/,\s+|;\s+|\s+—\s+/)[0].trim();
        if (clause.length < 12 || clause.length > MAX_DESC) continue;
        s = clause;
      }
      s = s.replace(/^[\s—–\-:.,]+|[\s—–\-:.,]+$/g, "").trim();
      if (s.length < 6) continue;
      // Не хранить описание, которое просто дублирует название вкуса.
      const key = normalizeKey(s);
      if (!key || key === flavorKey || (key.length < 24 && flavorKey.includes(key))) continue;
      if (!findIngredients(s).size && !DESCRIPTIVE.test(s)) continue;
      candidates.push(s);
      if (candidates.length >= 2) break;
    }
    if (candidates.length >= 2) break;
  }

  if (!candidates.length) return "";
  let out = "";
  for (const c of candidates) {
    const next = out ? out + ". " + c : c;
    if (next.length > MAX_DESC) break;
    out = next;
  }
  if (!out) return "";
  out = out.replace(/[.\s]+$/, "");
  return out[0].toLowerCase() + out.slice(1);
}

/**
 * Восстанавливает вкусовые группы (G) по полному исходному тексту товара.
 */
function tagsOf(text) {
  const tags = new Set();
  for (const ing of findIngredients(text)) {
    const group = ING_GROUP[ing];
    if (group) tags.add(group);
  }
  for (const [group, re] of EXTRA_TAG_RULES) {
    if (re.test(text)) tags.add(group);
  }
  return G.filter((g) => tags.has(g));
}

function inferTags(flavor, descHtml) {
  const byName = tagsOf(flavor);
  if (byName.length) return byName;
  const desc = htmlToText(descHtml).slice(0, 160);
  const tags = new Set();
  for (const ing of Array.from(findIngredients(desc)).slice(0, 2)) {
    if (ING_GROUP[ing]) tags.add(ING_GROUP[ing]);
  }
  return G.filter((g) => tags.has(g));
}

function cleanName(s) {
  return decodeEntities(String(s || ""))
    .replace(/\s+/g, " ")
    .replace(/[«»"'`]/g, "")
    .trim();
}

function cleanFlavor(s) {
  let f = cleanName(s)
    .replace(/^[\s—–\-:,.]+|[\s—–\-:,.]+$/g, "")
    .replace(/^(?:SALE|NEW|ХИТ)\s+/i, "")
    .replace(/^\(\s*(?:покрепче|полегче|лёгкий|легкий|крепкий|средний)\s*\)\s*/i, "")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:гр?|г)\.?(?=\s|$)/gi, " ")
    .replace(/\s*\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Убрать примечания про вес/код в конце названия
  let prev;
  do {
    prev = f;
    f = f.replace(WEIGHT_TAIL, "").trim();
  } while (f !== prev);
  f = f.replace(/^[\s—–\-:,.]+|[\s—–\-:,.]+$/g, "").replace(/\s+/g, " ").trim();
  return f;
}

/**
 * Разбирает название товара на бренд, линейку и вкус.
 */
function parseProduct(p) {
  const name = cleanName(p.name);
  let rest = name.replace(/^(?:SALE|NEW|ХИТ)\s+/i, "").replace(GENERIC_PREFIX, "").trim();
  if (!rest) return null;
  // Отбросить не-вкусовые позиции (наборы, аксессуары, сигары без аромата)
  if (/набор|аксессуар|кальян|мундштук|чаша|уголь|щипцы|футляр/i.test(rest) && !/с ароматом/i.test(rest)) return null;

  let brand = null;
  let body = rest;
  for (const b of BRAND_ALIASES) {
    const m = b.re.exec(rest);
    if (m && m[0].length === 0) continue;
    if (m) {
      brand = b.brand;
      body = (rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length)).trim();
      break;
    }
  }
  if (!brand) {
    // Новый бренд: первое слово названия (без кавычек), остальное — линейка и вкус.
    const m = /^(\S+)\s+([\s\S]*)$/.exec(rest.replace(/[«»"]/g, ""));
    if (!m) return null;
    const token = m[1].replace(/[^\p{L}\p{N}&'’.-]+$/u, "");
    const looksLikeBrand = /^[A-Za-z]/.test(token) || (token === token.toUpperCase() && /\p{L}/u.test(token));
    if (!looksLikeBrand && !/с ароматом/i.test(m[2])) return null;
    brand = token;
    body = m[2];
  }
  body = body.replace(/^[\s—–\-:,.]+|[\s—–\-:,.]+$/g, "").trim();

  let line = "";
  let flavor;
  const aromaIdx = body.search(/с ароматом/i);
  if (aromaIdx >= 0) {
    line = cleanFlavor(body.slice(0, aromaIdx));
    flavor = cleanFlavor(body.slice(aromaIdx + "с ароматом".length));
  } else {
    // Форматы: «Brand «Line» Flavor 25гр», «Brand Flavor (English) 25гр»
    const quoted = /«([^»]+)»\s*(.*)$/.exec(body) || /^([^«]+?)\s*«([^»]+)»/.exec(body);
    if (quoted) {
      if (quoted[1] && /^«/.test(body)) {
        line = cleanFlavor(quoted[1]);
        flavor = cleanFlavor(quoted[2]);
      } else {
        line = cleanFlavor(quoted[1]);
        flavor = cleanFlavor(quoted[2]);
      }
    } else {
      flavor = cleanFlavor(body);
    }
  }

  if (!flavor || flavor.length < 2 || /^\d+$/.test(flavor) || /^[a-zа-яё]{1,2}\b/.test(flavor) && flavor.length < 4) return null;
  const tags = inferTags(flavor, p.description);
  if (!tags.length) return null;

  const description = compressDescription(p.description, flavor) || flavor;
  return {
    brand,
    ...(line && line.toLowerCase() !== brand.toLowerCase() ? { line } : {}),
    flavor,
    description,
    tags: tags.join(", "),
  };
}

async function fetchJson(url, retries = 4) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status} для ${url}`);
      const text = await r.text();
      // На некоторых страницах WooCommerce выводит PHP-warning до JSON — отбрасываем преамбулу.
      const start = text.search(/[\[{]/);
      if (start < 0) throw new Error("Ответ не содержит JSON");
      return { data: JSON.parse(text.slice(start)), headers: r.headers };
    } catch (e) {
      lastErr = e;
      if (i < retries - 1) await new Promise((res) => setTimeout(res, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

async function resolveCategoryId() {
  try {
    const { data } = await fetchJson(`${API_ROOT}/products/categories?search=${encodeURIComponent("табаки для кальяна")}&per_page=100`);
    const hit = data.find((c) => c.slug === CATEGORY_SLUG);
    if (hit) return hit.id;
  } catch (e) {
    console.warn(`Не удалоcь уточнить id категории: ${e.message}; используем ${FALLBACK_CATEGORY_ID}`);
  }
  return FALLBACK_CATEGORY_ID;
}

async function fetchCatalog() {
  const catId = await resolveCategoryId();
  const firstUrl = `${API_ROOT}/products?category=${catId}&per_page=100&page=1`;
  const first = await fetchJson(firstUrl);
  const pages = Number(first.headers.get("x-wp-totalpages") || 1);
  const total = Number(first.headers.get("x-wp-total") || first.data.length);
  const products = first.data.slice();
  let nextPage = 2;
  const workers = Array.from({ length: 4 }, async () => {
    while (nextPage <= pages) {
      const p = nextPage++;
      const { data } = await fetchJson(`${API_ROOT}/products?category=${catId}&per_page=100&page=${p}`);
      products.push(...data);
    }
  });
  await Promise.all(workers);
  return { products, pages, total, catId };
}

function buildRows(products) {
  const byKey = new Map();
  let skipped = 0;
  for (const p of products) {
    const row = parseProduct(p);
    if (!row) { skipped++; continue; }
    const key = [row.brand, row.line || "", normalizeKey(row.flavor)].join("|");
    const old = byKey.get(key);
    if (!old || row.description.length > old.description.length) byKey.set(key, row);
  }
  // Стабильная сортировка по бренду и вкусу, как в исходной базе.
  return Array.from(byKey.values()).sort((a, b) =>
    a.brand.localeCompare(b.brand, "ru") || a.flavor.localeCompare(b.flavor, "ru"));
}

/**
 * Запускает весь пайплайн обновления базы. Возвращает статистику.
 * @param {{dryRun?: boolean, silent?: boolean}} [opts]
 */
async function updateBase(opts = {}) {
  const { dryRun = false, silent = false } = opts;
  const log = (...args) => { if (!silent) console.log(...args); };
  log(`Загрузка каталога: ${CATALOG_URL}`);
  const { products, pages, total, catId } = await fetchCatalog();
  log(`Получено ${products.length} товаров (${pages} стр., всего ${total}, категория ${catId})`);

  const rows = buildRows(products);
  const withDesc = rows.filter((r) => r.description).length;
  const avgDesc = Math.round(rows.reduce((s, r) => s + r.description.length, 0) / (rows.length || 1));
  const report = {
    source: CATALOG_URL,
    fetched: products.length,
    unique: rows.length,
    withDescription: withDesc,
    avgDescriptionLength: avgDesc,
    brands: new Set(rows.map((r) => r.brand)).size,
    dryRun,
  };
  log(`После разбора и дедупликации: ${rows.length} вкусов, ${report.brands} брендов, описаний ${withDesc}, средняя длина ${avgDesc} симв.`);

  if (!dryRun) {
    const text = JSON.stringify(rows);
    const prev = fs.existsSync(RAW_DB_PATH) ? fs.readFileSync(RAW_DB_PATH, "utf8") : null;
    if (prev !== text) {
      fs.writeFileSync(RAW_DB_PATH, text);
      log(`tobacco_flavors.json обновлён (${Math.floor(text.length / 1024)} КБ)`);
      execFileSync(process.execPath, [path.join(HERE, "build.js")], { stdio: "inherit" });
    } else {
      log("tobacco_flavors.json не изменился, пересборка не нужна");
    }
    report.written = prev !== text;
  }
  return report;
}

if (require.main === module) {
  updateBase({ dryRun: process.argv.includes("--dry-run") })
    .catch((e) => { console.error("Обновление базы не удалось:", e); process.exit(1); });
}

module.exports = { updateBase, fetchCatalog, parseProduct, compressDescription, inferTags, buildRows };
