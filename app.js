(() => {
  // Компактная база собирается офлайн (node build.js) из tobacco_flavors.json
  const DATA_URL = "data.json";
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTG = !!(tg && tg.initData);
  const $ = (s) => document.querySelector(s);
  const state = { size: "", style: "", strength: "", tag: "", brands: new Set() };
  const COLORS = ["#ff7a3d", "#ffb067", "#c58cff", "#7fd1a3"];
  let gen = null, busy = false, last = [], view = "gen";

  if (inTG) {
    document.body.classList.add("tg");
    tg.ready(); tg.expand();
    try { tg.setHeaderColor("#141012"); tg.setBackgroundColor("#141012"); } catch (e) {}
    tg.MainButton.setParams({ text: "Подготовка…", color: "#ff7a3d", text_color: "#1a0f0a" });
    tg.MainButton.show(); tg.MainButton.disable();
    tg.MainButton.onClick(generate);
  }

  const haptic = (t) => { try { inTG && tg.HapticFeedback.impactOccurred(t || "light"); } catch (e) {} };
  const toast = (m) => { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 1800); };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // оверлей загрузки: спиннер + прогресс, UI показываем только после готовности
  const PHRASES = [
    "Фаннел или турка — вот в чём вопрос",
    "Уголь дышит, табак молчит",
    "Где-то томится идеальный микс",
    "Калауд греется, судьба решается",
    "Дым знает больше, чем мы",
    "Шахта помнит каждый затяг",
    "Мята шепчет, цитрус спорит",
    "Табак ещё не решил, кем станет",
    "Жар угля — дело тонкое",
    "Вкус собирается по крупицам",
    "Пока грузится — раскуривай терпение",
    "Дым рассеется, микс останется",
    "Совместимость вкусов — как химия людей",
    "Не торопи уголь, не торопи микс",
    "Где-то между ягодой и холодом",
    "Пропорции важнее слов",
    "Нет дыма без угля",
    "Уголь лёг — мысли потянулись",
    "Дым не врёт, он намекает",
    "Турка молчит, но всё понимает",
    "Фаннел выбирает тебя, не ты его",
    "Калауд — маленький костёр судьбы",
    "Затяг длиннее, чем разговор",
    "Вкус приходит к тем, кто ждёт",
    "Ягода спорит с холодом, судья — дым",
    "Табак любит терпеливых",
    "Жар углей — характер микса",
    "Дым пишет письма без чернил",
    "Мята остывает, цитрус зажигает",
    "В каждом угле — чья-то история",
    "Микс как погода: непредсказуем, но приятен",
    "Шахта — портал в настроение",
    "Уголь краснеет, вкус раскрывается",
    "Дым знает дорогу к дому",
    "Табак шепчет рецептами",
    "Совместимость — это когда дым не спорит",
    "Пока угли греются, душа отдыхает",
    "Вкус — это дым, ставший словом",
    "Не считай затяги, считай моменты",
    "Дым рассеивает сомнения",
    "Уголь и табак — старый добрый союз",
    "В миксе, как в жизни: баланс решает",
  ];

  const loader = {
    box: $("#loader"), bar: $("#loadBar"), pct: $("#loadPct"), stage: $("#loadStage"),
    err: $("#loadError"), errText: $("#loadErrorText"), value: 0, _pt: null, _pi: -1,
    set(v, text) {
      this.value = Math.max(this.value, Math.min(100, v));
      this.bar.style.width = this.value + "%";
      this.pct.textContent = Math.round(this.value) + "%";
      if (text) this.stage.textContent = text;
    },
    startPhrases() {
      this.stopPhrases();
      const pick = () => {
        let i;
        do { i = Math.floor(Math.random() * PHRASES.length); } while (PHRASES.length > 1 && i === this._pi);
        this._pi = i;
        this.stage.textContent = PHRASES[i];
      };
      pick();
      this._pt = setInterval(pick, 2600);
    },
    stopPhrases() { if (this._pt) { clearInterval(this._pt); this._pt = null; } },
    fail(msg) {
      this.stopPhrases();
      this.box.classList.add("is-error");
      this.stage.textContent = "Не удалось загрузить генератор";
      this.errText.textContent = msg;
      this.err.hidden = false;
    },
    done() {
      this.stopPhrases();
      this.set(100, "Готово");
      document.body.classList.remove("is-loading");
      setTimeout(() => this.box.remove(), 400);
    },
  };
  $("#loadRetry").addEventListener("click", () => location.reload());

  function setReady(text, enabled) {
    document.querySelectorAll(".cta-text").forEach((e) => { e.textContent = text; });
    $("#go").disabled = !enabled;
    const gb = $("#goBottom"); if (gb) gb.disabled = !enabled;
    if (inTG) { tg.MainButton.setText(text); enabled ? tg.MainButton.enable() : tg.MainButton.disable(); }
  }

  // segmented controls
  document.querySelectorAll(".seg").forEach((seg) => {
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      state[seg.dataset.key] = b.dataset.v; haptic("soft");
    });
  });

  function updateBadge() {
    const n = (state.tag ? 1 : 0) + state.brands.size;
    const b = $("#filtersBadge"); b.hidden = !n; b.textContent = n;
    $("#clearBrands").hidden = !state.brands.size;
  }

  function buildChips(meta) {
    const tags = $("#tags");
    tags.innerHTML = ['<button class="chip on" data-v="">любая</button>', ...meta.tags.map((t) => `<button class="chip" data-v="${esc(t)}">${esc(t)}</button>`)].join("");
    tags.addEventListener("click", (e) => {
      const b = e.target.closest(".chip"); if (!b) return;
      tags.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b));
      state.tag = b.dataset.v; updateBadge(); haptic("soft");
    });
    const br = $("#brands");
    br.innerHTML = meta.brands.map((t) => `<button class="chip" data-v="${esc(t)}">${esc(t)}</button>`).join("");
    br.addEventListener("click", (e) => {
      const b = e.target.closest(".chip"); if (!b) return;
      const v = b.dataset.v;
      state.brands.has(v) ? state.brands.delete(v) : state.brands.add(v);
      b.classList.toggle("on", state.brands.has(v)); updateBadge(); haptic("soft");
    });
    $("#clearBrands").addEventListener("click", (e) => {
      e.preventDefault(); state.brands.clear();
      br.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); updateBadge();
    });
  }

  // Сохранённые миксы: localStorage + Set ключей для O(1) проверок + кэш mixKey на объекте
  const SAVED_KEY = "shibacco-saved-v1";
  const HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
  const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const COPY_SVG = `<svg ${SVG_ATTRS}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const CHECK_SVG = `<svg ${SVG_ATTRS}><path d="M20 6 9 17l-5-5"/></svg>`;
  const SIMILAR_SVG = `<svg ${SVG_ATTRS}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/></svg>`;
  const mixKey = (m) => {
    if (m._key) return m._key;
    const k = m.items.map((it) => it.label + " " + it.flavor + "#" + it.percent).join("|");
    Object.defineProperty(m, "_key", { value: k, writable: true, configurable: true, enumerable: false });
    return k;
  };
  let saved = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  })();
  let savedKeys = new Set(saved.map(mixKey));
  const isSaved = (m) => savedKeys.has(mixKey(m));
  const persistSaved = () => { try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch (e) {} };
  function updateSavedCount() { const b = $("#savedCount"); b.hidden = !saved.length; b.textContent = saved.length; updatePrefToggle(); }

  const PREF_MIN = 5;
  const PREF_KEY = "shibacco-prefs-on";
  let prefWish = (() => { try { return localStorage.getItem(PREF_KEY) === "1"; } catch (e) { return false; } })();
  function updatePrefToggle() {
    const row = $("#prefRow"), box = $("#prefToggle"), hint = $("#prefHint");
    row.hidden = !saved.length;
    const need = PREF_MIN - saved.length;
    const ready = need <= 0;
    box.disabled = !ready;
    box.checked = ready && prefWish;
    hint.textContent = ready ? "" : `сохранено ${saved.length} из ${PREF_MIN}`;
  }
  $("#prefToggle").addEventListener("change", (e) => {
    prefWish = e.target.checked;
    try { localStorage.setItem(PREF_KEY, prefWish ? "1" : "0"); } catch (err) {}
    haptic("soft");
  });

  const STRENGTH_NUM = { "лёгкий": 1, "средний": 2, "крепкий": 3 };
  const NUM_STRENGTH = { 1: "лёгкий", 2: "средний", 3: "крепкий" };
  function mixStrength(m) {
    if (m.strength) return m.strength;
    let sum = 0, w = 0;
    for (const it of m.items) {
      const n = STRENGTH_NUM[it.strength];
      if (n) { const p = it.percent || 1; sum += n * p; w += p; }
    }
    return w ? NUM_STRENGTH[Math.round(sum / w)] : "";
  }

  function cardHTML(m, v) {
    const key = mixKey(m);
    const name = m.items.map((it) => esc(it.display)).join('<span class="sep">\\</span>');
    const bar = m.items.map((it, i) => `<span style="width:${it.percent}%;background:${COLORS[i]}"></span>`).join("");
    const comps = m.items.map((it, i) => `
      <div class="comp">
        <div class="pct" style="color:${COLORS[i]}">${it.percent}%</div>
        <div>
          <div class="comp-t">${esc(it.label)}</div>
          <div class="comp-l">${esc(it.flavor)}${it.strength ? ` · ${esc(it.strength)}` : ""}</div>
          ${it.description ? `<div class="comp-d">${esc(it.description)}</div>` : ""}
        </div>
      </div>`).join("");
    const pills = m.items.length === 1 ? '<span class="pill solo">соло</span>' : "";
    const stylePill = m.bold ? '<span class="pill bold">смелый</span>' : '<span class="pill classic">классика</span>';
    const str = mixStrength(m);
    const strPill = str ? `<span class="pill">${esc(str)}</span>` : "";
    const meta = `<div class="tags">${stylePill}${strPill}</div>`;
    const filled = v === "saved" || isSaved(m);
    const heartLabel = filled ? "Убрать из сохранённых" : "Сохранить микс";
    const heart = `<button class="heart${filled ? " on" : ""}" data-key="${esc(key)}" aria-label="${heartLabel}" title="${heartLabel}">${HEART_SVG}</button>`;
    const similar = `<button class="similar" data-key="${esc(key)}" data-view="${v}" aria-label="Похожие миксы" title="Похожие миксы">${SIMILAR_SVG}</button>`;
    const copyLabel = inTG ? "Поделиться" : "Скопировать микс";
    const copyBtn = `<button class="copy" data-key="${esc(key)}" data-view="${v}" aria-label="${copyLabel}" title="${copyLabel}">${COPY_SVG}</button>`;
    return `<article class="card${m.bold ? " isbold" : ""}" data-key="${esc(key)}">
      <div class="card-h"><h2 class="mixname">${name}</h2><div class="tags">${pills}${copyBtn}</div></div>
      <div class="bar">${bar}</div>
      ${comps}
      <div class="card-f">${meta}<span class="card-actions">${similar}${heart}</span></div>
    </article>`;
  }

  function renderGen(res) {
    const box = $("#results");
    if (res.error) { box.innerHTML = `<div class="err">${esc(res.error)}</div>`; last = []; updateBottomCta(); return; }
    if (!res.mixes.length) { box.innerHTML = `<div class="empty">Не удалось собрать микс с такими условиями. Попробуйте убрать часть фильтров.</div>`; last = []; updateBottomCta(); return; }
    last = res.mixes;
    box.innerHTML = last.map((m) => cardHTML(m, "gen")).join("");
    updateBottomCta();
  }

  function updateBottomCta() { const b = $("#goBottom"); if (b) b.hidden = !(view === "gen" && last.length > 0); }

  function scrollToListTop() {
    const el = document.querySelector(".tabs");
    if (!el) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }));
  }

  function renderSaved() {
    const box = $("#saved");
    if (!saved.length) { box.innerHTML = '<div class="empty">Пока нет сохранённых миксов. Нажмите на сердечко на карточке после генерации.</div>'; return; }
    box.innerHTML = saved.map((m) => cardHTML(m, "saved")).join("");
  }

  function refreshGenHearts() {
    document.querySelectorAll("#results .heart").forEach((h) => {
      const on = savedKeys.has(h.dataset.key);
      h.classList.toggle("on", on);
      const label = on ? "Убрать из сохранённых" : "Сохранить микс";
      h.setAttribute("aria-label", label); h.title = label;
    });
  }

  function toggleSave(key) {
    const idx = saved.findIndex((s) => mixKey(s) === key);
    const savedBox = $("#saved");
    if (idx >= 0) {
      saved.splice(idx, 1);
      savedKeys.delete(key);
      persistSaved(); updateSavedCount();
      toast("Микс удалён из сохранённых"); haptic("soft");
      if (view === "saved") {
        if (!saved.length) renderSaved();
        else {
          for (const el of savedBox.querySelectorAll("article.card")) {
            if (el.dataset.key === key) { el.remove(); break; }
          }
        }
      }
      refreshGenHearts();
    } else {
      const m = last.find((x) => mixKey(x) === key); if (!m) return;
      saved.unshift(m);
      if (saved.length > 200) savedKeys.delete(mixKey(saved.pop()));
      savedKeys.add(key);
      persistSaved(); updateSavedCount();
      toast("Микс сохранён"); haptic("medium");
      if (view === "saved") {
        if (!savedBox.querySelector("article.card")) renderSaved();
        else {
          savedBox.insertAdjacentHTML("afterbegin", cardHTML(m, "saved"));
          const cards = savedBox.querySelectorAll("article.card");
          for (let i = saved.length; i < cards.length; i++) cards[i].remove();
        }
      }
      refreshGenHearts();
    }
  }

  function setView(v) {
    view = v;
    $("#tabGen").classList.toggle("on", v === "gen");
    $("#tabSaved").classList.toggle("on", v === "saved");
    $("#tabGen").setAttribute("aria-selected", v === "gen");
    $("#tabSaved").setAttribute("aria-selected", v === "saved");
    $("#results").hidden = v !== "gen";
    $("#saved").hidden = v !== "saved";
    if (v === "saved") renderSaved();
    updateBottomCta();
  }
  $("#tabGen").addEventListener("click", () => { setView("gen"); haptic("soft"); });
  $("#tabSaved").addEventListener("click", () => { setView("saved"); haptic("soft"); });

  function mixText(m) {
    return m.items.map((it) => `${it.percent}% ${it.label} — ${it.flavor}`).join("\n");
  }

  function flashCopied(b) {
    clearTimeout(b._copyTimer);
    b.classList.add("ok");
    b.innerHTML = CHECK_SVG;
    b._copyTimer = setTimeout(() => {
      b.classList.remove("ok");
      b.innerHTML = COPY_SVG;
      b._copyTimer = null;
    }, 1200);
  }

  function findSimilar(key, view) {
    if (!gen || busy) return;
    const src = (view === "saved" ? saved : last).find((x) => mixKey(x) === key);
    if (!src) return;
    const profile = gen.profileFromMixes([src]);
    if (!profile) { toast("Не удалось найти признаки микса"); return; }
    busy = true; haptic("medium");
    try {
      const opts = currentOpts();
      opts.profile = profile;
      const res = gen.run(opts);
      if (res.mixes) res.mixes = res.mixes.filter((m) => mixKey(m) !== key);
      setView("gen");
      renderGen(res);
      if (last.length) scrollToListTop();
      toast("Подобрали похожие миксы");
    } catch (err) {
      console.error(err);
      toast("Не удалось подобрать похожие миксы");
    } finally {
      busy = false;
      setReady("Ещё миксы", true);
    }
  }

  async function onCardClick(e) {
    const h = e.target.closest(".heart");
    if (h) { toggleSave(h.dataset.key); return; }
    const sim = e.target.closest(".similar");
    if (sim) { findSimilar(sim.dataset.key, sim.dataset.view); return; }
    const b = e.target.closest(".copy"); if (!b) return;
    const key = b.dataset.key;
    const list = b.dataset.view === "saved" ? saved : last;
    const m = list.find((x) => mixKey(x) === key); if (!m) return;
    const txt = `Микс Shibacco: ${m.line}\n${mixText(m)}`;
    if (inTG) { tg.openTelegramLink("https://t.me/share/url?url=" + encodeURIComponent(" ") + "&text=" + encodeURIComponent(txt)); return; }
    try { await navigator.clipboard.writeText(txt); flashCopied(b); toast("Микс скопирован"); }
    catch (err) {
      const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); flashCopied(b); toast("Микс скопирован"); } catch (e2) { toast("Не удалось скопировать"); }
      ta.remove();
    }
  }
  $("#results").addEventListener("click", onCardClick);
  $("#saved").addEventListener("click", onCardClick);

  function currentOpts() {
    return {
      size: state.size ? +state.size : null,
      style: state.style,
      strength: state.strength,
      tag: state.tag,
      brands: [...state.brands],
      count: 25,
    };
  }

  function generate() {
    if (!gen || busy) return;
    busy = true; haptic("medium");
    try {
      const opts = currentOpts();
      if (prefWish && saved.length >= PREF_MIN) opts.profile = gen.profileFromMixes(saved);
      const res = gen.run(opts);
      setView("gen");
      renderGen(res);
      if (last.length) scrollToListTop();
      try { inTG && tg.HapticFeedback.notificationOccurred("success"); } catch (e) {}
    } catch (err) {
      console.error(err);
      $("#results").innerHTML = `<div class="err">Ошибка генерации: ${esc(err.message || err)}</div>`;
    } finally {
      busy = false;
      setReady("Ещё миксы", true);
    }
  }
  $("#go").addEventListener("click", generate);
  $("#goBottom").addEventListener("click", generate);

  async function boot() {
    try {
      loader.startPhrases();
      loader.set(10);
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error("HTTP " + res.status);
      loader.set(45);
      const doc = await res.json();
      loader.set(70);
      // Даём браузеру кадр отрисовать прогресс перед синхронной гидрацией базы
      await new Promise((r) => requestAnimationFrame(() => r()));
      gen = new ShibaccoGen.MixGenerator(doc);
      const meta = gen.meta;
      loader.set(95);
      $("#dbinfo").textContent = `${meta.total.toLocaleString("ru-RU")} вкусов · ${meta.brands.length} брендов`;
      buildChips(meta);
      $("#results").innerHTML = '<div class="empty">Выберите параметры и нажмите «Собрать микс».</div>';
      updateBottomCta();
      updateSavedCount();
      setReady("Собрать микс", true);
      loader.done();
    } catch (err) {
      console.error(err);
      loader.fail(err.message || String(err));
    }
  }
  boot();
})();
