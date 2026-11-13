/* AI assistant panel, on every page (server/assistant_api.py behind /api/assistant/). It only shows when the server
   says a model is configured: on the static preview without the API nothing appears; once the budgets are spent, the
   question box gives way to a message and the donation link (Tipeee). While the server is busy the question waits in
   line and the panel shows its place.
   Before a question goes to a model the server wants a « human » check (server/assistant/humain.py), invisible: this
   file solves a small computation in the background and reads how the question was written (rhythm of the typing,
   pointer, touches; never the keys). Only when that is too thin does a box ask the reader to draw a loop.
   Conversations are kept in this browser (localStorage, « Historique ») and sent with each question; the server keeps
   nothing. Test the animations without spending a token: assistant_demo.bat (or assistant_api.py --fake).
   The model button shows the models' logos from dist/img/ai/ (gemini.svg, claude.svg: Icons8, credited in mentions.html). */
(() => {
  const API = 'api/assistant/';
  const STORE = 'frl-assistant-v2', UI = 'frl-assistant-ui';
  const MAX_CONVS = 30, MAX_MSGS = 40;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const PROVIDERS = { gemini: { label: 'Gemini', img: './img/ai/gemini.svg' }, claude: { label: 'Claude', img: './img/ai/claude.svg' } };
  /* each one is answered from server/assistant/faq.json (scripts/loupe-faq.py): no credit spent */
  const EXAMPLES = [
    'Combien nous a coûté Bruno Le Maire ?',
    'À combien s’élève la dette publique par Français ?',
    'Quand je paie 100 € d’impôts, comment sont-ils dépensés ?',
    'Quelles associations reçoivent le plus de subventions de l’État ?',
  ];
  let status = null, busy = null, provider = 'auto', store = { v: 1, convs: [], current: null };
  const logoOK = {};

  // ------------------------------------------------------------------------------------------------ helpers
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (s, k, d) => { try { return JSON.parse(s.getItem(k)) ?? d; } catch { return d; } };
  const write = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const label = p => PROVIDERS[p]?.label || p;
  const when = t => {
    const d = (Date.now() - t) / 1000;
    if (d < 60) return 'à l’instant';
    if (d < 3600) return `il y a ${Math.round(d / 60)} min`;
    if (d < 86400) return `il y a ${Math.round(d / 3600)} h`;
    return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  };

  /* The logo: a hexagonal speech bubble drawn in one stroke, a magnifying glass, a spark in the lens. Its parts are
     animated by assistant.css (thinking, writing, idle). Colours come from the shared gradient defined below. */
  const LOGO = (cls = '') => `<svg class="ai-logo ${cls}" viewBox="0 0 48 48" fill="none" aria-hidden="true"><path class="l-bubble" pathLength="100" d="M24 4L41 14V34L24 44L16.5 39.6L6 45.5L10.8 36.2L7 34V14Z"/><g class="l-lens"><circle cx="22" cy="21" r="8.5"/><path d="M28.3 27.3L33.3 32.3"/></g><path class="l-spark" d="M22 15.6Q22.8 20.2 27.4 21Q22.8 21.8 22 26.4Q21.2 21.8 16.6 21Q21.2 20.2 22 15.6Z"/></svg>`;
  const DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs><linearGradient id="ai-grad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop stop-color="#0e7490"/><stop offset="1" stop-color="#2563eb"/></linearGradient><linearGradient id="ai-grad-dark" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop stop-color="#2cc2dc"/><stop offset="1" stop-color="#5b8ef7"/></linearGradient></defs></svg>';
  const ICON = {
    history: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h14M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  /* answers built without a model (saved answers, places): the Loupe's lens alone, without its bubble */
  const LENS = '<svg class="ai-prov__lens" viewBox="12 10.5 23 23" width="15" height="15" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="22" cy="21" r="8.5"/><path d="M28.3 27.3L33.3 32.3"/><path class="ai-prov__spark" d="M22 15.6Q22.8 20.2 27.4 21Q22.8 21.8 22 26.4Q21.2 21.8 16.6 21Q21.2 20.2 22 15.6Z"/></svg>';
  const provBadge = (p, text = label(p)) => p ? `<span class="ai-prov ai-prov--${esc(p)}">${p === 'faq' || p === 'demo' ? LENS : logoOK[p] ? `<img src="${PROVIDERS[p].img}" alt="">` : '<i aria-hidden="true"></i>'}<span>${esc(text)}</span></span>` : '';

  /* Answers use a small subset of Markdown: paragraphs, lists, **bold**, *italic*, [links](https://…). Everything is
     escaped first, and only http(s) or site-relative links become anchors. */
  function inline(text) {
    let s = esc(text);
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|\.\/)?[^\s)]+)\)/g, (m, text, url) => {
      if (/^(javascript|data|vbscript):/i.test(url.replace(/&amp;/g, '&'))) return text;
      const ext = /^https?:/i.test(url) && !/^https?:\/\/(www\.)?francerouelibre\.fr/i.test(url);
      return `<a href="${url}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}</a>`;
    });
    return s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  }
  function markdown(text) {
    const out = [];
    let list = null, para = [];
    const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      const bullet = /^[-*•]\s+(.*)$/.exec(line), num = /^\d+[.)]\s+(.*)$/.exec(line), head = /^#{1,4}\s+(.*)$/.exec(line);
      if (bullet || num) {
        flushPara();
        const tag = bullet ? 'ul' : 'ol';
        if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
        list.items.push((bullet || num)[1]);
      } else if (!line) { flushPara(); flushList(); }
      else if (head) { flushPara(); flushList(); out.push(`<p class="ai-h">${inline(head[1])}</p>`); }
      else { flushList(); para.push(line); }
    }
    flushPara(); flushList();
    return out.join('');
  }

  // ------------------------------------------------------------------------------------------------ storage
  function loadStore() {
    const s = read(localStorage, STORE, null);
    if (s && Array.isArray(s.convs)) store = { v: 1, convs: s.convs.filter(c => c && Array.isArray(c.messages)), current: s.current || null };
    provider = read(localStorage, UI, {}).provider || 'auto';
  }
  function saveStore() {
    store.convs = store.convs.filter(c => c.messages.length).sort((a, b) => b.updated - a.updated).slice(0, MAX_CONVS);
    store.convs.forEach(c => { c.messages = c.messages.slice(-MAX_MSGS); });
    if (!write(localStorage, STORE, store) && store.convs.length > 1) { store.convs.pop(); saveStore(); }
  }
  const current = () => store.convs.find(c => c.id === store.current) || null;
  function startConv(question) {
    const c = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: question.slice(0, 90), updated: Date.now(), messages: [] };
    store.convs.unshift(c); store.current = c.id;
    return c;
  }

  // ------------------------------------------------------------------------------------------------ elements
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = './assistant.css';
  const defs = document.createElement('div');
  defs.innerHTML = DEFS;
  const fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'ai-fab'; fab.hidden = true;
  fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-expanded', 'false');
  fab.innerHTML = `<span class="ai-fab__icon">${LOGO('ai-logo--mono')}</span><span class="ai-fab__text"><strong>Poser une question</strong><small>La Loupe · données publiques et web</small></span>`;
  const panel = document.createElement('section');
  panel.className = 'ai-panel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'La Loupe, agent IA de FranceRoueLibre');
  panel.innerHTML = `
    <header class="ai-head">
      <div class="ai-head__brand">${LOGO('ai-logo--head')}<div><strong>La Loupe</strong><small>Fouille les données et le web</small></div><span class="ai-demo" hidden>Démo</span></div>
      <button type="button" class="ai-icon" data-act="history" title="Historique" aria-label="Historique">${ICON.history}</button>
      <button type="button" class="ai-icon" data-act="new" title="Nouvelle discussion" aria-label="Nouvelle discussion">${ICON.plus}</button>
      <button type="button" class="ai-icon" data-act="close" title="Fermer" aria-label="Fermer">${ICON.close}</button>
    </header>
    <div class="ai-body">
      <div class="ai-log"></div>
      <aside class="ai-hist" aria-label="Historique des discussions" hidden>
        <div class="ai-hist__head"><button type="button" class="ai-icon" data-act="hist-close" aria-label="Retour">${ICON.back}</button><strong>Historique</strong><button type="button" class="ai-link" data-act="hist-clear">Tout effacer</button></div>
        <p class="ai-hist__note">Gardé dans ce navigateur seulement.</p>
        <ul class="ai-hist__list"></ul>
      </aside>
    </div>
    <form class="ai-form">
      <div class="ai-row">
        <button type="button" class="ai-model"><span class="ai-model__icon"></span><span class="ai-model__swap" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2 4.5h7.5L7.5 2.5M10 7.5H2.5l2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="ai-model__tip" aria-hidden="true"></span></button>
        <textarea rows="1" placeholder="Votre question sur l’argent public…" aria-label="Votre question"></textarea>
        <button type="submit" class="ai-send" aria-label="Envoyer">${ICON.send}</button>
      </div>
      <p class="ai-note">Réponses rédigées par une IA, à vérifier avec les sources. Vos questions sont envoyées à Google ou à Anthropic : n’y mettez pas d’informations personnelles. <a href="mentions.html#assistant">En savoir plus</a></p>
    </form>
    <p class="ai-sr" aria-live="polite"></p>`;
  const $ = s => panel.querySelector(s);
  const log = $('.ai-log'), form = $('.ai-form'), input = $('textarea'), send = $('.ai-send'), modelBtn = $('.ai-model');
  const hist = $('.ai-hist'), histList = $('.ai-hist__list'), live = $('.ai-sr'), headLogo = $('.ai-logo--head');

  // ------------------------------------------------------------------------------------------------ model switch
  /* One small button cycles Auto (the Loupe's logo: the first model available answers, the other takes over if it
     fails) → Gemini → Claude, skipping a model that cannot answer now. */
  const modes = () => ['auto', ...status.providers.filter(p => p.available).map(p => p.id)];
  const modeIcon = p => p === 'auto' || !logoOK[p] ? (p === 'auto' ? LOGO() : `<i class="ai-model__dot ai-model__dot--${esc(p)}"></i>`) : `<img src="${PROVIDERS[p].img}" alt="">`;
  function syncModel(animate) {
    if (!modes().includes(provider)) provider = 'auto';
    const name = provider === 'auto' ? 'Auto' : label(provider);
    const info = status.providers.find(p => p.id === provider);
    const help = provider === 'auto' ? 'le premier modèle disponible répond, l’autre prend le relais en cas de panne'
      : `${name} répond seul${info?.until ? ` (disponible jusqu’au ${new Date(info.until).toLocaleDateString('fr-FR')})` : ''}`;
    modelBtn.querySelector('.ai-model__icon').innerHTML = modeIcon(provider);
    modelBtn.querySelector('.ai-model__tip').textContent = name;
    modelBtn.dataset.p = provider;
    modelBtn.title = `Modèle : ${name}, ${help}. Cliquer pour changer.`;
    modelBtn.setAttribute('aria-label', `Modèle : ${name}. Changer de modèle`);
    modelBtn.hidden = modes().length < 2;
    if (animate) { modelBtn.classList.remove('is-switch'); void modelBtn.offsetWidth; modelBtn.classList.add('is-switch'); }
  }
  modelBtn.addEventListener('click', () => {
    const list = modes();
    provider = list[(list.indexOf(provider) + 1) % list.length];
    write(localStorage, UI, { provider });
    syncModel(true);
    live.textContent = `Modèle : ${provider === 'auto' ? 'Auto' : label(provider)}`;
  });

  // ------------------------------------------------------------------------------------------------ messages
  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  const stick = was => { if (was) log.scrollTop = log.scrollHeight; };

  function introHtml() {
    return `<div class="ai-intro">${LOGO('ai-logo--intro')}<p><strong>Une question sur l’argent public ?</strong><br>Je fouille les données publiées sur ce site (comptes des collectivités, budget de l’État, impôts, subventions, marchés publics…) et sur le web, puis je réponds avec mes sources.</p><div class="ai-examples">${EXAMPLES.map((e, i) => `<button type="button" style="--i:${i}">${esc(e)}</button>`).join('')}</div><p class="ai-support">La Loupe vit de vos dons : <a href="https://fr.tipeee.com/francerouelibre/" target="_blank" rel="noopener">la soutenir sur Tipeee</a></p></div>`;
  }
  function userEl(m) {
    const el = document.createElement('div');
    el.className = 'ai-msg ai-msg--user';
    el.innerHTML = `<div class="ai-bubble">${esc(m.shown || m.text).replace(/\n/g, '<br>')}</div>`;
    return el;
  }
  /* One answer. Built once, then updated piece by piece while it runs, so the animations are not restarted. */
  function botView(m) {
    const el = document.createElement('div');
    el.className = 'ai-msg ai-msg--bot';
    el.innerHTML = `<div class="ai-av">${LOGO()}<span class="ai-av__p" title=""></span></div><div class="ai-card"><div class="ai-notes"></div><details class="ai-steps" hidden><summary></summary><ol></ol></details><div class="ai-think" hidden></div><div class="ai-text"></div><div class="ai-extra"></div><div class="ai-foot"></div></div>`;
    const q = s => el.querySelector(s);
    const v = {
      el,
      setRunning(on) { el.classList.toggle('is-running', on); },
      think(text) {
        const t = q('.ai-think');
        el.classList.toggle('is-thinking', !!text);
        if (!text) { t.hidden = true; return; }
        t.hidden = false;
        t.innerHTML = `<span class="ai-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="ai-shimmer">${esc(text)}</span>`;
      },
      step(s, fresh) {
        const d = q('.ai-steps');
        d.hidden = false;
        const li = document.createElement('li');
        li.className = s.done ? (s.ok ? 'is-ok' : 'is-bad') : 'is-run';
        if (!fresh) li.classList.add('no-anim');
        li.innerHTML = `<span class="ai-step__label">${esc(s.label)}</span>${s.summary ? `<small>${esc(s.summary)}</small>` : ''}`;
        q('.ai-steps ol').appendChild(li);
        v.summary(m.running);
      },
      stepDone(s) {
        const li = q('.ai-steps ol li:last-child');
        if (!li) return;
        li.className = s.ok ? 'is-ok' : 'is-bad';
        if (s.summary) li.insertAdjacentHTML('beforeend', `<small>${esc(s.summary)}</small>`);
      },
      summary(running) {
        const n = m.steps.length, d = q('.ai-steps');
        d.querySelector('summary').textContent = running ? 'Recherches en cours' : `${n} étape${n > 1 ? 's' : ''} de recherche`;
        d.open = !!running;
      },
      note(n) {
        if (!n || !PROVIDERS[n.from] || !PROVIDERS[n.to]) return;
        q('.ai-notes').insertAdjacentHTML('beforeend', `<p class="ai-switch"><strong>${esc(label(n.from))}</strong> n’a pas pu répondre. <strong>${esc(label(n.to))}</strong> prend le relais.</p>`);
      },
      provider(p) {
        const av = q('.ai-av'), b = q('.ai-av__p');
        if (b.dataset.p === p) return;
        b.dataset.p = p || ''; b.title = p ? label(p) : '';
        b.innerHTML = p && logoOK[p] ? `<img src="${PROVIDERS[p].img}" alt="">` : '';
        av.classList.remove('is-flip'); void av.offsetWidth; av.classList.add('is-flip');
      },
      text(html) { q('.ai-text').innerHTML = html; },
      async type(text, instant) {   // instant: an answer built without a model, or one prepared with the panel closed
        const box = q('.ai-text');
        if (reduce.matches || !text || instant) { box.innerHTML = markdown(text); return; }
        el.classList.add('is-writing');
        const total = text.length, dur = Math.min(4200, Math.max(700, total * 10)), t0 = performance.now();
        await new Promise(done => {
          const tick = now => {
            const k = Math.min(1, (now - t0) / dur), was = nearBottom();
            let n = Math.ceil(total * (1 - Math.pow(1 - k, 1.6)));
            const space = text.indexOf(' ', n);
            if (k < 1 && space > 0 && space - n < 12) n = space;  // whole words only
            box.innerHTML = markdown(text.slice(0, n));
            if (k < 1) {
              const last = box.querySelector('p:last-child, li:last-child') || box;
              last.insertAdjacentHTML('beforeend', '<span class="ai-caret" aria-hidden="true"></span>');
              stick(was);
              requestAnimationFrame(tick);
            } else { stick(was); done(); }
          };
          requestAnimationFrame(tick);
        });
        el.classList.remove('is-writing');
      },
      finish() {
        v.think(null); v.setRunning(false);
        if (m.steps.length) v.summary(false);
        const parts = [];
        if (m.sources?.length) parts.push(`<div class="ai-chips"><span>${m.provider === 'faq' ? 'Sources' : 'Sources web'}</span>${m.sources.filter(s => /^https?:\/\//i.test(s?.url || '')).map((s, i) => `<a style="--i:${i}" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join('')}</div>`);
        if (m.searches?.length) parts.push(`<div class="ai-chips ai-chips--search"><span>Recherches Google</span>${m.searches.map((s, i) => `<a style="--i:${i + 2}" href="https://www.google.com/search?q=${encodeURIComponent(s)}" target="_blank" rel="noopener noreferrer">${esc(s)}</a>`).join('')}</div>`);
        if (m.liens?.liens?.length) parts.push(liensHtml(m.liens));
        if (m.demande) parts.push(demandeHtml(m));
        q('.ai-extra').innerHTML = parts.join('');
        nextQuestions(q('.ai-text'));
        window.FRLPlaces?.wire(q('.ai-extra'));
        const req = q('.ai-req');
        if (req) req.addEventListener('click', e => demandeClick(m, e, req));
        q('.ai-foot').innerHTML = m.provider ? `${provBadge(m.provider, m.provider === 'faq' ? 'Réponse sourcée automatique' : (m.label || label(m.provider)))}${m.s ? `<span>${Math.round(m.s)} s</span>` : ''}${voteHtml(m)}` : '';
        const vote = q('.ai-vote');
        if (vote) vote.addEventListener('click', e => { const b = e.target.closest('button[data-vote]'); if (b) sendVote(m, +b.dataset.vote, vote); });
        if (m.error) q('.ai-text').innerHTML = `<p class="ai-error">${esc(m.error)}</p>${m.donate ? donateLink(m.donate) : ''}`;
      },
    };
    if (m.provider) v.provider(m.provider);
    return v;
  }
  /* « Pour aller plus loin : » followed by a list of questions (asked by the system prompt for broad or unclear
     questions): each question becomes a button that asks it. */
  function nextQuestions(box) {
    if (!box || box.querySelector('.ai-next')) return;
    /* « Résultat après correction automatique : **Christine Lavarde** » then « - Je cherchais vraiment « Christine
       lagarde » » (an answer given for a corrected spelling: personnes.py, fiche.py): the notice stays above the
       answer, as a search engine shows it, and the line under it becomes a button that asks for the words as typed */
    const fix = [...box.querySelectorAll('p')].find(p => /^résultat après correction automatique/i.test(p.textContent.trim()));
    const meant = fix?.nextElementSibling;
    if (fix) fix.classList.add('ai-fix');
    if (fix && meant && /^(UL|OL)$/.test(meant.tagName) && /^je cherchais vraiment/i.test(meant.textContent.trim())) {
      const typed = [...meant.querySelectorAll('li')].map(li => li.textContent.trim()).filter(t => t.length > 3 && t.length < 160).slice(0, 1);
      const div = document.createElement('div');
      div.className = 'ai-next ai-next--fix';
      div.innerHTML = typed.map(t => `<button type="button">${esc(t)}</button>`).join('');
      div.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !busy) ask(b.textContent); });
      meant.replaceWith(div);
    }
    const head = [...box.querySelectorAll('p')].find(p => /^pour aller plus loin/i.test(p.textContent.trim()));
    const list = head?.nextElementSibling;
    if (!list || !/^(UL|OL)$/.test(list.tagName)) return;
    const items = [...list.querySelectorAll('li')].map(li => li.textContent.trim()).filter(t => t.length > 3 && t.length < 220);
    if (!items.length) return;
    const div = document.createElement('div');
    div.className = 'ai-next';
    div.innerHTML = `<span>${esc(head.textContent.trim().replace(/\s*:$/, ''))}</span>` +
      items.map((t, i) => `<button type="button" style="--i:${i}">${esc(t)}</button>`).join('');
    div.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !busy) ask(b.textContent); });
    head.remove(); list.replaceWith(div);
  }
  /* 👍 / 👎 under an answer: sent once to the server journal (server/assistant/journal.py), within the hour */
  const VOTE_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/></svg>';
  const VOTE_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 14V3h4v11zM17 14l-4 8a3 3 0 0 1-3-3v-4H4a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.4 3H17"/></svg>';
  function voteHtml(m) {
    if (!m.job || m.error || !m.text) return '';
    if (m.vote) return `<span class="ai-vote is-done">${m.vote > 0 ? 'Merci !' : 'Merci, la réponse sera relue.'}</span>`;
    if (Date.now() - (m.at || 0) > 55 * 60 * 1000) return '';
    return `<span class="ai-vote" title="Cette réponse est-elle utile ?"><button type="button" data-vote="1" aria-label="Réponse utile">${VOTE_UP}</button><button type="button" data-vote="-1" aria-label="Réponse fausse ou inutile">${VOTE_DOWN}</button></span>`;
  }
  /* A word about the donations, said by the Loupe as a short message after an answer: when the reader found an answer
     useful (👍), or after the third answer written by a model. Once a day at most in this browser, whatever the
     reason, and never kept in the discussion (it is not sent back to the model, nor shown again from the history). */
  const DON = 'frl-loupe-don', PAID = 'frl-loupe-payantes';
  const CENTIMES = 'Chaque réponse coûte quelques centimes. ';
  const DON_TEXT = { merci: ['Utile ? La Loupe ne tient que par les dons.'],
                     centimes: [CENTIMES + 'Zéro pub, zéro subvention. Et ici, on n’emprunte pas pour boucler le mois.',
                                CENTIMES + 'Pas de pub, pas de subvention, pas de déficit autorisé.',
                                CENTIMES + 'Pour une fois, c’est vous qui décidez où va votre argent.',
                                CENTIMES + 'Le seul budget public que vous pouvez voter vous-même.',
                                'dette'] };
  /* The debt counter of the « dette » message: the estimate of horloge-de-la-dette-publique.com, whose four parameters
     are downloaded by scripts/dette-horloge.py (data/horloge-dette.json) and computed here at the instant shown.
     A straight line between a start and a projected end: an estimate, credited as such under the figure. */
  async function debtClock() {
    try {
      const r = await fetch(siteUrl('data/horloge-dette.json'));
      const d = await r.json();
      const t0 = new Date(d.debut).getTime(), t1 = new Date(d.fin).getTime();
      if (!r.ok || !(t1 > t0) || !(d.valeur_fin_eur > d.valeur_debut_eur)) return null;
      const now = () => d.valeur_debut_eur + (d.valeur_fin_eur - d.valeur_debut_eur) * Math.min(1, Math.max(0, (Date.now() - t0) / (t1 - t0)));
      return { now, url: d.url, source: d.source };
    } catch (e) { return null; }
  }
  const euros = v => Math.round(v).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, '\u00a0') + '\u00a0€';
  async function donNote(kind) {
    const d = new Date(), today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    if (!status?.donate || status.credits === false || read(localStorage, DON, '') === today) return;
    if (!write(localStorage, DON, today)) return;   // no storage (private mode): never shown rather than at every answer
    const texts = DON_TEXT[kind];
    let text = texts[Math.floor(Math.random() * texts.length)], clock = null;
    if (text === 'dette') {
      clock = await debtClock();
      if (!clock) text = texts[Math.floor(Math.random() * (texts.length - 1))];   // no figure: one of the sentences
    }
    const el = document.createElement('div');
    el.className = 'ai-msg ai-msg--bot ai-msg--don';
    const body = clock
      ? `<p>Faites un don pour ralentir la dette nationale :</p><p class="ai-don__clock" aria-hidden="true">${euros(clock.now())}</p><p class="ai-don__src">Estimation en direct : <a href="${esc(clock.url)}" target="_blank" rel="noopener">${esc(clock.source)}</a></p>`
      : `<p>${esc(text)}</p>`;
    el.innerHTML = `<div class="ai-av">${LOGO()}</div><div class="ai-card"><div class="ai-text">${body}<a class="ai-don" href="${esc(status.donate)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M12 21s-7.5-4.6-10-9.3C.3 8.3 2 4.5 5.6 4.500c2 0 3.400 1 4.400 2.300 1-1.300 2.400-2.300 4.400-2.300 3.600 0 5.300 3.800 3.600 7.200C19.500 16.400 12 21 12 21z"/></svg>Soutenir sur Tipeee</a></div></div>`;
    const was = nearBottom();
    log.appendChild(el);
    if (clock && !reduce.matches) {   // the figure runs while the message is on screen
      const num = el.querySelector('.ai-don__clock');
      const tick = setInterval(() => { if (!el.isConnected) return clearInterval(tick); num.textContent = euros(clock.now()); }, 100);
    }
    if (was) el.scrollIntoView({ block: 'end', behavior: reduce.matches ? 'auto' : 'smooth' });
  }
  function sendVote(m, vote, el) {
    if (vote > 0) setTimeout(() => donNote('merci'), 500);
    m.vote = vote; saveStore();
    el.classList.add('is-done');
    el.innerHTML = vote > 0 ? 'Merci !' : 'Merci, la réponse sera relue.';
    fetch(API + 'feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job: m.job, vote }) }).catch(() => {});
  }
  /* Request for administrative documents drafted by the Loupe (server/assistant/demandes.py): the reader has it sent by
     the site (within the hour of the answer) or copies it and sends it from his own mailbox. */
  /* The levels of the commune the answer is about (server: places.links), as the same buttons as the search boxes */
  const siteUrl = path => new URL(path, document.querySelector('script[src*="assistant.js"]')?.src || location.href).href;
  if (!window.FRLPlaces && !document.querySelector('script[src*="places.js"]')) document.head.appendChild(Object.assign(document.createElement('script'), { src: siteUrl('places.js'), defer: true }));
  function liensHtml(l) {
    if (window.FRLPlaces) return `<div class="ai-links"><p>${esc(l.commune)} sur le site</p>${FRLPlaces.chips(l.liens, { rows: 2 })}</div>`;
    return `<div class="ai-links"><p>${esc(l.commune)} sur le site</p><div class="frl-chips">${l.liens.map(x => `<a class="frl-chip frl-chip--${esc(x.cle)}" href="${esc(siteUrl(x.url))}"><span>${esc(x.libelle)}</span></a>`).join('')}</div></div>`;
  }
  const REQ_ICON = {
    letter: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/></svg>',
    form: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  };
  /* The letter shown as a mail (À, Objet, start of the text) with a send bar: « Faire envoyer par nous » when the site
     can send it, else copy it or open the reader's own mail app or the body's contact form. */
  function demandeHtml(m) {
    const d = m.demande;
    const fresh = Date.now() - (m.at || 0) < 55 * 60 * 1000;
    const bySite = d.envoi_par_le_site && fresh && !d.envoyee;
    const form = !d.email && formOf(d);   // no address, only a contact form: « Copier » also opens it
    const own = d.email ? `<a class="ai-req__ico" href="mailto:${esc(d.email)}?subject=${encodeURIComponent(d.objet)}&body=${encodeURIComponent(d.texte)}" title="Ouvrir dans ma messagerie" aria-label="Ouvrir dans ma messagerie">${REQ_ICON.mail}</a>`
      : d.formulaire ? `<a class="ai-req__ico" href="${esc(d.formulaire)}" target="_blank" rel="noopener noreferrer" title="Ouvrir le formulaire de contact" aria-label="Ouvrir le formulaire de contact">${REQ_ICON.form}</a>` : '';
    const copyIco = `<button type="button" class="ai-req__ico" data-req="copy" title="Copier la lettre" aria-label="Copier la lettre">${REQ_ICON.copy}</button>`;
    const links = `<a href="demandes.html">la page Demandes</a>${d.fiche ? ` · <a href="${esc(d.fiche)}" target="_blank" rel="noopener noreferrer">fiche officielle</a>` : ''}`;
    let bar;
    if (d.envoyee) bar = sentHtml(d.envoyee, links, form);
    else if (bySite) bar = `<div class="ai-req__bar"><button type="button" class="ai-req__send" data-req="send">${REQ_ICON.send}<span>${form ? 'Faire déposer' : 'Faire envoyer'}<span class="ai-req__long"> par nous</span></span></button>${copyIco}${own}</div>`
      + `<p class="ai-req__note">${form ? 'Déposée par FranceRoueLibre dans le formulaire de l’organisme' : 'Envoyée par FranceRoueLibre'} après relecture, sans votre nom. Réponse sous un mois, publiée sur ${links}.</p>`;
    else bar = `<div class="ai-req__bar"><button type="button" class="ai-req__send is-ghost" data-req="copy">${REQ_ICON.copy}<span>Copier la lettre</span></button>${own}</div>`
      + `<p class="ai-req__note">À envoyer vous-même${d.email ? '' : d.formulaire ? ' par le formulaire de l’organisme' : ''} : remplacez « [Votre nom] ». Réponse sous un mois. Suivi : ${links}.</p>`;
    return `<div class="ai-req"><div class="ai-req__hd"><span>À</span><span><b>${esc(d.destinataire)}</b><small>${esc(d.email || (d.formulaire ? 'formulaire de contact' : 'pas d’adresse publiée'))}</small></span>`
      + `<span>Objet</span><span><b>${esc(d.objet)}</b></span></div>`
      + `<div class="ai-req__paper">${esc(d.texte)}</div><button type="button" class="ai-req__more" data-req="read" aria-expanded="false">Lire toute la lettre</button>`
      + `<p class="ai-req__msg" role="status"></p>`
      + (form && !d.envoyee ? `<p class="ai-req__warn">Cet organisme ne publie pas d’adresse électronique, seulement un formulaire de contact : « Copier » copie la lettre et ouvre ce formulaire.</p>` : '')
      + `${bar}</div>`;
  }
  const formOf = d => String(d.formulaire || '').split(';')[0].trim();
  function sentHtml(ref, links, form) {
    return `<div class="ai-req__sent"><span class="ai-req__ok">${REQ_ICON.ok}</span><span><b>Demande ${esc(ref)} enregistrée</b>`
      + `FranceRoueLibre la relit puis ${form ? 'la dépose dans le formulaire de l’organisme' : 'l’envoie'}. Réponse sous un mois, publiée sur ${links}.</span></div>`;
  }
  async function demandeClick(m, e, box) {
    const b = e.target.closest('button[data-req]');
    if (!b) return;
    const msg = box.querySelector('.ai-req__msg');
    const paper = box.querySelector('.ai-req__paper');
    const d = m.demande;
    if (b.dataset.req === 'read') {
      const open = !box.classList.contains('is-open');
      box.classList.toggle('is-open', open); b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Réduire la lettre' : 'Lire toute la lettre';
      return;
    }
    if (b.dataset.req === 'copy') {
      try {
        await navigator.clipboard.writeText(`${d.objet}\n\n${d.texte}`);
        const url = !d.email && formOf(d);
        if (url && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener');
        msg.textContent = url ? 'Lettre copiée et formulaire ouvert dans un nouvel onglet : collez-la (Ctrl+V) et remplacez « [Votre nom] ».'
          : 'Lettre copiée : remplacez « [Votre nom] » avant de l’envoyer.';
        if (b.classList.contains('ai-req__ico')) { b.innerHTML = REQ_ICON.ok; setTimeout(() => { b.innerHTML = REQ_ICON.copy; }, 1800); }
      } catch (err) { box.classList.add('is-open'); getSelection().selectAllChildren(paper); msg.textContent = 'Lettre sélectionnée : copiez-la (Ctrl+C).'; }
      return;
    }
    b.disabled = true; msg.textContent = 'Envoi…';
    try {
      const r = await fetch(API + 'demande', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job: m.job, id: d.id }) });
      const res = await r.json();
      if (!r.ok || !res.ok) { msg.textContent = res.error || 'Envoi impossible.'; b.disabled = false; return; }
      d.envoyee = res.ref; saveStore();
      msg.textContent = '';
      box.querySelector('.ai-req__bar')?.remove();
      box.querySelector('.ai-req__note')?.remove();
      box.querySelector('.ai-req__warn')?.remove();
      box.insertAdjacentHTML('beforeend', sentHtml(res.ref, `<a href="demandes.html">la page Demandes</a>${d.fiche ? ` · <a href="${esc(d.fiche)}" target="_blank" rel="noopener noreferrer">fiche officielle</a>` : ''}`, !d.email && formOf(d)));
    } catch (err) { msg.textContent = 'Envoi impossible : réessayez.'; b.disabled = false; }
  }
  function staticBot(m) {
    const v = botView(m);
    v.el.classList.add('no-anim');
    (m.notes || []).forEach(n => v.note(n));
    (m.steps || []).forEach(s => v.step({ ...s, done: true }, false));
    v.text(markdown(m.text));
    v.finish();
    return v.el;
  }
  function renderLog() {
    const c = current();
    log.innerHTML = '';
    if (!c || !c.messages.length) { log.innerHTML = introHtml(); return; }
    for (const m of c.messages) log.appendChild(m.role === 'user' ? userEl(m) : staticBot(m));
    log.querySelectorAll('.ai-msg').forEach(e => e.classList.add('no-anim'));
    log.style.scrollBehavior = 'auto';
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; log.style.scrollBehavior = ''; });
  }

  // ------------------------------------------------------------------------------------------------ asking
  /* No more credits (spending caps reached): the question box gives way to the message and the donation link. */
  const donateLink = url => `<a class="ai-donate" href="${esc(url)}" target="_blank" rel="noopener">Soutenir FranceRoueLibre sur Tipeee</a>`;
  function noCredits(info) {
    if (status) Object.assign(status, { credits: false, credits_message: info.error, donate: info.donate || status.donate });
    let box = panel.querySelector('.ai-credits');
    if (!box) { box = document.createElement('div'); box.className = 'ai-credits'; form.before(box); }
    const url = info.donate || status?.donate;
    box.innerHTML = `<p>${esc(info.error)}</p>${url ? donateLink(url) : ''}`;
    form.hidden = true;
  }
  function setBusy(on) {
    panel.classList.toggle('is-busy', on);
    fab.classList.toggle('is-busy', on);
    send.classList.toggle('is-stop', on);
    send.setAttribute('aria-label', on ? 'Arrêter' : 'Envoyer');
    send.innerHTML = on ? ICON.stop : ICON.send;
    modelBtn.disabled = on;
  }
  /* hooks (FRLLoupe.ask from a page, e.g. signalements.js): shown, the text shown instead of the question sent;
     onEvent(ev) for each event of the job, onDone(message) once it is over (also on an error); script: a scripted
     job played here, never sent to the server ({ steps: [[ms, event], …], result }), for a demonstration */
  async function ask(text, pre, hooks = null) {   // pre: the reply of an ask already sent (FRLLoupe.ask with free)
    text = text.trim();
    if (!text || busy) return;
    // a page can follow every question asked in the panel (signalements.html: the dossier on screen goes with it)
    if (!hooks && !pre) try { hooks = window.FRLLoupePage?.wrap?.(text) || null; } catch (e) { hooks = null; }
    const limit = status?.limits?.question_chars || 1500;
    if (text.length > limit) text = text.slice(0, limit);
    const c = current() || startConv(text);
    const intro = log.querySelector('.ai-intro');
    if (intro) intro.remove();
    const history = c.messages.filter(m => !m.error && m.text).map(m => ({ role: m.role, text: m.text }));
    history.push({ role: 'user', text });
    const shown = hooks?.shown ? String(hooks.shown) : undefined;
    c.messages.push({ role: 'user', text, shown }); c.updated = Date.now(); saveStore();
    log.appendChild(userEl({ text, shown }));
    send.classList.add('is-sent');
    setTimeout(() => send.classList.remove('is-sent'), 450);
    input.value = ''; autosize();
    const m = { role: 'assistant', text: '', steps: [], notes: [], running: true, provider: null }, started = performance.now();
    const v = botView(m);
    v.setRunning(true); v.think('Réflexion');
    log.appendChild(v.el); log.scrollTop = log.scrollHeight;
    busy = { job: null };
    setBusy(true);
    try {
      const script = hooks?.script || null;
      /* The question goes with the pass or the proof at hand. A free answer needs neither; for the others the server
         may ask to check (again): « defi », a new challenge to solve, or « boucle », the loop drawn by the reader. */
      let r = { ok: true, status: 202 }, data = script ? { job: 'demo' } : pre, loop = null;
      for (let tries = 0; !pre && !script; tries++) {
        r = await fetch(API + 'ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history.slice(-11), provider, ...(hooks?.form ? { signalement: hooks.form } : {}), ...(hooks?.piste ? { piste: hooks.piste } : {}), ...humanFields(loop) }) });
        data = await r.json().catch(() => ({}));
        if (data.passe) { human.passe = data.passe; human.challenge = null; write(sessionStorage, PASSE, data.passe); }
        if (r.status !== 403 || !data.verifier || tries >= 4 || !crypto?.subtle) break;
        human.passe = null; try { sessionStorage.removeItem(PASSE); } catch (e) { /* private mode */ }
        v.think('Vérification');
        if (data.defi) setChallenge(data.defi); else if (!human.challenge || human.challenge.pending) await prepare();
        if (data.verifier === 'boucle') {
          v.think(null);
          loop = await drawLoop(data.error);
          if (!loop) throw new Error('Question annulée : la vérification n’a pas été faite.');
          v.think('Vérification');
        }
        for (let i = 0; i < 400 && !proofReady() && !busy.stopped; i++) await sleep(50);   // 20 s at most
        if (busy.stopped) throw new Error('Question annulée.');
        v.think('Réflexion');
      }
      if (data.credits === false) { m.donate = data.donate; noCredits(data); }
      if (!r.ok || !data.job) throw new Error(data.error || (r.status === 503 || r.status === 502 || r.status === 504
        ? 'La Loupe est très demandée en ce moment : réessayez dans quelques minutes.' : `Erreur ${r.status}`));
      busy.job = script ? null : data.job; m.job = script ? null : data.job; m.at = Date.now();
      let after = 0, fails = 0, queued = '', first = true;
      for (;;) {
        // the first look is at once: a saved or templated answer (faq.py, fiche.py) is already done on the server
        if (!first && !script) await sleep(650);
        first = false;
        let j;
        if (script) {   // a demonstration: the next scripted event after its delay, nothing asked to the server
          const step = script.steps[after];
          if (step) await sleep(reduce.matches ? Math.min(step[0], 150) : step[0]);
          const over = after + 1 >= script.steps.length || busy.stopped;
          j = { events: step && !busy.stopped ? [step[1]] : [], next: after + 1, done: over, queue: 0,
                result: over ? (busy.stopped ? { reply: 'Arrêté à votre demande.', provider: 'demo', label: script.result?.label } : script.result) : null };
        } else try {
          const res = await fetch(`${API}job/${data.job}?after=${after}`);
          j = await res.json();
          if (!res.ok) throw new Error(j.error || `Erreur ${res.status}`);
          fails = 0;
        } catch (e) { if (++fails > 6) throw e; continue; }
        after = j.next;
        const line = j.queue ? `File d’attente : vous êtes ${j.queue}${j.queue === 1 ? 'er' : 'e'} sur ${Math.max(j.queue, j.queue_total || 0)}` : '';
        if (line !== queued) { if (line || queued) v.think(line || 'Réflexion'); queued = line; }
        const was = nearBottom();
        if (j.queue) hooks?.onEvent?.({ type: 'queue', place: j.queue, total: j.queue_total });
        for (const ev of j.events) {
          try { hooks?.onEvent?.(ev); } catch (e) { /* the page's own problem */ }
          if (ev.type === 'model') { m.provider = ev.provider; m.label = ev.label; v.provider(ev.provider); }
          if (ev.type === 'think') v.think(m.steps.length ? 'Analyse des résultats' : 'Réflexion');
          if (ev.type === 'tool_start') { const s = { label: ev.label }; m.steps.push(s); v.think(null); v.step(s, true); }
          if (ev.type === 'tool_done') { const s = m.steps[m.steps.length - 1]; if (s) { Object.assign(s, { ok: ev.ok, summary: ev.summary, done: true }); v.stepDone(s); } }
          if (ev.type === 'switch') {
            const note = { from: ev.from, to: ev.to };
            m.notes.push(note); v.note(note);
          }
        }
        stick(was);
        if (j.done) {
          const res = j.result || {};
          if (res.credits === false) { m.donate = res.donate; noCredits(res); }
          Object.assign(m, { text: res.reply || '', error: res.error || '', sources: res.sources || [], searches: res.searches || [], demande: res.demande || null, liens: res.liens || null, signalement: res.signalement || null,
            label: res.label || m.label, provider: res.provider || m.provider, s: res.s });
          break;
        }
      }
    } catch (e) {
      m.error = e.message || 'La Loupe est injoignable.';
    }
    m.running = false;
    m.steps.forEach(s => { if (!s.done) Object.assign(s, { done: true, ok: false }); });
    v.think(null);
    try { hooks?.onDone?.(m); } catch (e) { /* the page's own problem */ }
    // a live demo (FRLLoupe.ask with typing): even a saved answer waits half a second, dots moving, then writes itself
    if (theatre && !m.error) { const wait = 500 - (performance.now() - started); v.think('Réflexion'); if (wait > 0) await sleep(wait); v.think(null); }
    if (!m.error) await v.type(m.text, !theatre && (m.provider === 'faq' || panel.hidden));
    theatre = false;
    v.finish();
    if (m.error) v.el.classList.add('has-error');
    live.textContent = m.error ? `Erreur : ${m.error}` : `Réponse : ${m.text.replace(/[*#[\]]/g, '').slice(0, 600)}`;
    delete m.running;
    c.messages.push(m); c.updated = Date.now(); saveStore();
    if (!m.error && m.text && m.provider && m.provider !== 'faq' && m.provider !== 'demo') {   // an answer written by a model
      const n = (read(sessionStorage, PAID, 0) || 0) + 1;
      write(sessionStorage, PAID, n);
      if (n >= 3) setTimeout(() => donNote('centimes'), 700);
    }
    busy = null;
    setBusy(false);
    if (panel.hidden) fab.classList.add('has-news');
    if (panel.hidden && quietAsk && !m.error) notifyAnswer();
    quietAsk = false;
  }

  // ------------------------------------------------------------------------------------------------ human check
  const PASSE = 'frl-loupe-passe';
  const human = { challenge: null, at: 0, counter: null, passe: read(sessionStorage, PASSE, null),
                  frappe: [], lastKey: 0, pointeur: [], lastMove: 0, touches: 0, defilements: 0, lastScroll: 0 };
  const zeroBits = bytes => { let n = 0; for (const b of bytes) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; } return n; };
  /* the proof of work: the number whose SHA-256 with the challenge starts with enough zero bits */
  async function work(c) {
    if (!crypto?.subtle) return;
    const enc = new TextEncoder();
    for (let i = 0; ; i++) {
      if (human.challenge !== c) return;           // a newer challenge replaced it
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${c.nonce}:${i}`)));
      if (zeroBits(h) >= c.difficulty) { human.counter = i; return; }
    }
  }
  function setChallenge(c) { human.challenge = c; human.counter = null; human.at = performance.now(); work(c); }
  /* asked as soon as the Loupe opens, so the work is done long before the question is written */
  async function prepare() {
    if (!status?.human || human.passe || (human.challenge && performance.now() - human.at < 15 * 60e3)) return;
    human.challenge = { pending: true }; human.at = performance.now();
    try {
      const r = await fetch(API + 'defi', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      setChallenge(await r.json());
    } catch (e) { human.challenge = null; }
  }
  const proofReady = () => human.challenge && human.counter !== null && performance.now() - human.at > 1100;
  const signals = () => ({ frappe: human.frappe.slice(-40), pointeur: human.pointeur.slice(-60), touches: human.touches, defilements: human.defilements });
  function humanFields(loop) {
    if (!status?.human) return {};
    if (human.passe && !loop) return { passe: human.passe };
    if (!proofReady()) return {};
    const c = human.challenge;
    return { preuve: { nonce: c.nonce, ts: c.ts, sig: c.sig, counter: human.counter, signaux: signals(), ...(loop ? { boucle: loop } : {}) } };
  }
  /* how the question was written, no content: gaps between inputs, a thin trace of the pointer, touches, scrolls */
  function watch() {
    input.addEventListener('input', () => {
      const t = performance.now();
      if (human.lastKey) human.frappe.push(Math.round(t - human.lastKey));
      if (human.frappe.length > 80) human.frappe.shift();
      human.lastKey = t;
    });
    addEventListener('pointermove', e => {
      const t = performance.now();
      if (e.pointerType === 'touch' || t - human.lastMove < 40) return;
      human.lastMove = t;
      human.pointeur.push([Math.round(1000 * e.clientX / innerWidth), Math.round(1000 * e.clientY / innerHeight), Math.round(t)]);
      if (human.pointeur.length > 120) human.pointeur.shift();
    }, { passive: true });
    addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') human.touches++; }, { passive: true });
    addEventListener('scroll', () => { const t = performance.now(); if (t - human.lastScroll > 300) { human.lastScroll = t; human.defilements++; } }, { passive: true, capture: true });
  }
  /* The visible check, only when the signals were too thin: a box where the reader draws a loop, with the mouse or
     the finger. Resolves with the trace ([x, y, ms] on a 0–1000 grid), or null if the reader gives up. */
  function drawLoop(message) {
    return new Promise(done => {
      const box = document.createElement('div');
      box.className = 'ai-human';
      box.innerHTML = `
        <div class="ai-human__head"><strong>Une petite vérification</strong><span>${esc(message || 'Tracez une boucle dans le cadre, à la souris ou au doigt.')}</span></div>
        <div class="ai-human__pad" role="img" aria-label="Zone de vérification : tracez une boucle">
          <canvas width="1000" height="360"></canvas>
          <svg class="ai-human__hint" viewBox="0 0 200 72" aria-hidden="true"><path pathLength="100" d="M22 50C40 12 78 8 96 34S150 66 172 28"/><circle r="5"><animateMotion dur="2.6s" repeatCount="indefinite" path="M22 50C40 12 78 8 96 34S150 66 172 28"/></circle></svg>
          <div class="ai-human__ring" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5"/><circle cx="18" cy="18" r="15.5" class="ai-human__fg"/></svg><span>0 %</span></div>
        </div>
        <p class="ai-human__foot">Sans Google ni cookie : seul ce tracé est envoyé, pour écarter les robots. Une question tapée au clavier passe aussi. <button type="button" class="ai-link">Annuler</button></p>`;
      form.before(box);
      const pad = box.querySelector('.ai-human__pad'), cv = box.querySelector('canvas'), ctx = cv.getContext('2d');
      const ring = box.querySelector('.ai-human__fg'), txt = box.querySelector('.ai-human__ring span');
      let trace = [], t0 = 0, over = false;
      const end = result => {
        if (over) return;
        over = true; clearInterval(poll);
        box.classList.add('is-leaving');
        setTimeout(() => { box.remove(); done(result); }, reduce.matches ? 0 : result ? 520 : 180);
      };
      const poll = setInterval(() => { if (!busy || busy.stopped) end(null); }, 200);   // the stop button gives up too
      box.querySelector('.ai-link').addEventListener('click', () => end(null));
      function score() {   // the same measures as the server (signalements._trace_ok), with a margin
        if (trace.length < 2) return 0;
        let len = 0, turns = 0, prev = null;
        for (let i = 1; i < trace.length; i++) {
          const dx = trace[i][0] - trace[i - 1][0], dy = trace[i][1] - trace[i - 1][1];
          len += Math.hypot(dx, dy);
          if (Math.abs(dx) + Math.abs(dy) < 4) continue;
          const s = `${dx > 0}${dy > 0}`;
          if (prev !== null && s !== prev) turns++;
          prev = s;
        }
        const dur = trace[trace.length - 1][2] - trace[0][2];
        return Math.min(1, Math.min(len / 1400, 1) * .5 + Math.min(turns / 6, 1) * .3 + Math.min(trace.length / 40, 1) * .1 + Math.min(dur / 900, 1) * .1);
      }
      function paint() {
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const g = ctx.createLinearGradient(0, 0, cv.width, cv.height);
        g.addColorStop(0, '#0e7490'); g.addColorStop(1, '#2563eb');
        ctx.strokeStyle = g;
        ctx.beginPath();
        trace.forEach(([x, y], i) => { const X = x * cv.width / 1000, Y = y * cv.height / 1000; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
        ctx.stroke();
      }
      function move(e) {
        if (over) return;
        const r = cv.getBoundingClientRect();
        if (!trace.length) t0 = performance.now();
        const p = [Math.round(1000 * (e.clientX - r.left) / r.width), Math.round(1000 * (e.clientY - r.top) / r.height), Math.round(performance.now() - t0)];
        if (p[0] < 0 || p[1] < 0 || p[0] > 1000 || p[1] > 1000) return;
        const last = trace[trace.length - 1];
        if (last && Math.abs(last[0] - p[0]) + Math.abs(last[1] - p[1]) < 3) return;
        trace.push(p);
        if (trace.length > 1500) trace.shift();
        pad.classList.add('is-drawing');
        paint();
        const s = score();
        ring.style.strokeDashoffset = String(97.4 * (1 - s));
        txt.textContent = s >= 1 ? '✓' : `${Math.round(100 * s)} %`;
        if (s >= 1) { pad.classList.add('is-ok'); live.textContent = 'Vérification réussie.'; end(trace); }
      }
      pad.addEventListener('pointermove', move);
      pad.addEventListener('pointerdown', e => { pad.setPointerCapture?.(e.pointerId); move(e); });
      /* fingers again through touch events: some browsers send no pointermove for a finger that draws (points seen
         twice are dropped by move) */
      const finger = e => { const t = e.touches[0]; if (t) move(t); if (e.cancelable) e.preventDefault(); };
      pad.addEventListener('touchstart', finger, { passive: false });
      pad.addEventListener('touchmove', finger, { passive: false });
      live.textContent = 'Vérification : tracez une boucle dans le cadre, ou annulez et tapez votre question au clavier.';
      log.scrollTop = log.scrollHeight;
    });
  }

  /* An answer prepared while the panel stays closed (a commune or a SIREN searched on a phone): a notification on
     the Loupe's logo, a red « 1 », and the button says it, until the panel is opened. */
  let quietAsk = false, theatre = false;
  function notifyAnswer() {
    fab.classList.add('has-answer');
    fab.classList.remove('is-compact');
    const t = fab.querySelector('.ai-fab__text');
    if (t && !t.dataset.was) t.dataset.was = t.innerHTML;
    if (t) t.innerHTML = '<strong>Réponse prête</strong><small>Touchez pour lire le résumé</small>';
    fab.setAttribute('aria-label', 'La Loupe : une réponse à lire');
  }
  function clearAnswer() {
    fab.classList.remove('has-answer');
    const t = fab.querySelector('.ai-fab__text');
    if (t && t.dataset.was) { t.innerHTML = t.dataset.was; delete t.dataset.was; }
    fab.removeAttribute('aria-label');
  }

  // ------------------------------------------------------------------------------------------------ history
  function renderHistory() {
    histList.innerHTML = store.convs.length ? store.convs.map((c, i) => `<li style="--i:${i}"><button type="button" class="ai-hist__open" data-id="${esc(c.id)}"${c.id === store.current ? ' aria-current="true"' : ''}><span>${esc(c.title)}</span><small>${when(c.updated)} · ${c.messages.filter(m => m.role === 'user').length} question(s)</small></button><button type="button" class="ai-icon" data-del="${esc(c.id)}" aria-label="Supprimer cette discussion">${ICON.trash}</button></li>`).join('')
      : '<li class="ai-hist__empty">Aucune discussion pour l’instant.</li>';
  }
  function showHistory(on) {
    if (busy && on) return;
    hist.hidden = !on;
    panel.classList.toggle('has-hist', on);
    if (on) { renderHistory(); hist.querySelector('button')?.focus(); }
  }

  // ------------------------------------------------------------------------------------------------ open / close
  /* Phones: the panel fills the screen under the site header, the page behind no longer scrolls nor reacts, and the
     panel follows the visible area when the keyboard opens (iOS scrolls the visual viewport, not the layout one). */
  const phone = matchMedia('(max-width: 680px)');
  let savedY = 0;
  function lockPage(on) {
    const root = document.documentElement;
    if (on && phone.matches && !root.classList.contains('ai-locked')) {
      savedY = scrollY;
      root.classList.add('ai-locked');
      document.body.style.top = `-${savedY}px`;
    } else if (!on && root.classList.contains('ai-locked')) {
      root.classList.remove('ai-locked');
      document.body.style.top = '';
      scrollTo(0, savedY);
    }
  }
  function fit() {
    if (panel.hidden || !phone.matches) { panel.style.removeProperty('--ai-top'); panel.style.removeProperty('--ai-h'); return; }
    const vv = window.visualViewport;
    const offset = vv ? vv.offsetTop : 0, visible = vv ? vv.height : innerHeight;
    // phones: the menu is a second row that can overflow the header box, so take the lowest of the two
    const headBottom = Math.max(0, ...[...document.querySelectorAll('.site-header, .site-header .nav__links')]
      .map(e => e.getBoundingClientRect()).filter(r => r.height && r.top < 200).map(r => r.bottom));
    const top = Math.max(headBottom, offset);               // under the header, or the top of what is visible
    panel.style.setProperty('--ai-top', `${Math.round(top)}px`);
    panel.style.setProperty('--ai-h', `${Math.max(180, Math.round(offset + visible - top))}px`);
    panel.classList.toggle('is-short', visible < 600);  // keyboard open: hide the small print under the field
    if (document.activeElement === input) log.scrollTop = log.scrollHeight;
  }
  window.visualViewport?.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('scroll', fit);
  addEventListener('resize', fit);
  phone.addEventListener?.('change', () => { if (!panel.hidden) { lockPage(phone.matches); fit(); } });

  function openPanel(open) {
    if (open === !panel.hidden) return;
    write(sessionStorage, UI, { open });
    if (open) {
      panel.hidden = false; fab.hidden = true; fab.classList.remove('has-news'); clearAnswer(); prepare();
      panel.classList.remove('is-closing');
      headLogo.classList.remove('is-drawn'); void headLogo.offsetWidth; headLogo.classList.add('is-drawn');
      lockPage(true); fit();
      if (!phone.matches) setTimeout(() => input.focus(), 60);  // phones: no keyboard popping up on its own
    } else {
      showHistory(false);
      panel.classList.add('is-closing');
      lockPage(false);
      setTimeout(() => { panel.hidden = true; panel.classList.remove('is-closing'); fab.hidden = false; fab.focus({ preventScroll: true }); fit(); }, reduce.matches ? 0 : 180);
    }
    fab.setAttribute('aria-expanded', String(open));
  }
  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; }

  input.addEventListener('focus', prepare);
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (busy) { busy.stopped = true; if (busy.job) fetch(`${API}job/${busy.job}/cancel`, { method: 'POST' }).catch(() => {}); return; }
    ask(input.value);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  input.addEventListener('input', autosize);
  log.addEventListener('click', e => { const b = e.target.closest('.ai-examples button'); if (b) ask(b.textContent); });
  panel.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') openPanel(false);
    if (act === 'new' && !busy) { store.current = null; showHistory(false); renderLog(); input.focus(); }
    if (act === 'history') showHistory(hist.hidden);
    if (act === 'hist-close') showHistory(false);
    if (act === 'hist-clear' && store.convs.length && confirm('Effacer toutes les discussions gardées dans ce navigateur ?')) {
      store = { v: 1, convs: [], current: null }; saveStore(); renderHistory(); renderLog();
    }
    const open = e.target.closest('.ai-hist__open');
    if (open) { store.current = open.dataset.id; write(localStorage, STORE, store); showHistory(false); renderLog(); }
    const del = e.target.closest('[data-del]');
    if (del) {
      const li = del.closest('li');
      li.classList.add('is-leaving');
      setTimeout(() => {
        store.convs = store.convs.filter(c => c.id !== del.dataset.del);
        if (store.current === del.dataset.del) { store.current = null; renderLog(); }
        saveStore(); renderHistory();
      }, reduce.matches ? 0 : 220);
    }
  });
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!hist.hidden) showHistory(false); else openPanel(false); } });
  fab.addEventListener('click', () => openPanel(true));

  /* The open button folds to its icon while the reader scrolls down a page, and unfolds when they scroll back up. */
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - lastY) > 24) { fab.classList.toggle('is-compact', y > lastY && y > 300); lastY = y; }
  }, { passive: true });

  // ------------------------------------------------------------------------------------------------ start
  const probe = p => new Promise(done => { const i = new Image(); i.onload = () => done(logoOK[p] = true); i.onerror = () => done(false); i.src = PROVIDERS[p].img; });
  async function start() {
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(API + 'status', { signal: ctrl.signal });
      if (!r.ok) return;
      status = await r.json();
    } catch { return; }
    if (!status?.enabled) return;
    await Promise.all(Object.keys(PROVIDERS).map(probe));
    loadStore();
    document.head.appendChild(css);
    document.body.append(defs, fab, panel);
    $('.ai-demo').hidden = !status.demo;
    input.maxLength = status.limits?.question_chars || 1500;
    if (matchMedia('(max-width: 680px)').matches) input.placeholder = 'Votre question…';
    syncModel(false);
    renderLog();
    if (status.human) watch();
    if (status.credits === false) noCredits({ error: status.credits_message, donate: status.donate });
    /* other parts of the page (the site search box) can open the Loupe with a question already asked */
    window.FRLLoupe = { ready: true,
      // a new conversation, so a saved answer can match. free: only when the answer costs nothing (a commune, a SIREN
      // answered from the data): the server is asked first with auto, and the panel opens only if it has one
      async ask(text, opts = {}) {
        const t = String(text || '').trim();
        if (!t || busy) { if (!opts.free) openPanel(true); return false; }
        let pre = null;
        if (opts.free) {
          try {
            const r = await fetch(API + 'ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ messages: [{ role: 'user', text: t }], auto: true }) });
            pre = await r.json();
          } catch (e) { pre = null; }
          if (!pre || !pre.job || busy) return false;
        }
        // background: the answer is prepared with the panel closed, and announced on the logo (notifyAnswer)
        if (opts.background) quietAsk = true; else openPanel(true);
        theatre = !!opts.typing;
        store.current = null; showHistory(false); renderLog(); ask(t, pre, opts.hooks || null); return true;
      },
      busy: () => !!busy,
      stop() { if (busy) busy.stopped = true; if (busy?.job) fetch(`${API}job/${busy.job}/cancel`, { method: 'POST' }).catch(() => {}); },
      /* the summary a page opens by itself (a commune, a département, a SIREN searched): once per question and tab,
         never over a conversation already open; on a phone it is prepared closed and announced by the badge */
      auto(text) {
        const key = `frl-loupe-auto:${text}`;
        try { if (sessionStorage.getItem(key)) return Promise.resolve(false); sessionStorage.setItem(key, '1'); } catch (e) { /* private mode */ }
        if (!panel.hidden) return Promise.resolve(false);
        return this.ask(text, { free: true, background: !matchMedia('(min-width: 1000px)').matches });
      } };
    (window.FRLLoupeQueue || []).splice(0).forEach(t => window.FRLLoupe.ask(t));
    if (read(sessionStorage, UI, {}).open) openPanel(true);
    else { fab.hidden = false; fab.classList.add('is-intro'); setTimeout(() => fab.classList.remove('is-intro'), 4000); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
