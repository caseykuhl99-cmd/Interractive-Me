(() => {
  "use strict";
  const config = window.SURVEY_CONFIG;
  const live = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const storageKey = "manual-study-session-v1";
  const usernameKey = storageKey + "-username";
  const demoKey = "manual-study-demo-v1";
  const app = document.getElementById("app");
  const mode = document.getElementById("mode");
  const participantName = document.getElementById("participant-name");
  const tasks = [
    { scene: "purchase", duration: 14250, caption: "An excited customer buys a new green 6M 140, takes it home, and heads to the field, but the seat position is uncomfortable.", question: "Where do you find seat adjustment?" },
    { scene: "shed", duration: 10500, caption: "The customer walks to the tractor parked in the shed, climbs in, and turns the key, but the engine won't turn over.", question: "Where do you find help when the engine isn't starting?" },
    { scene: "night", duration: 10500, caption: "Out in the field, it's getting dark as the stars and moon appear.", question: "Where do you find how to turn the headlights on or off?" }
  ];
  const answers = [["90A-2", "691"], ["300A-3", "961"], ["90G-4", "708"], ["05-13", "62"], ["08-3", "441"], ["05-285", "334"]];
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let token = localStorage.getItem(storageKey);
  let username = token ? localStorage.getItem(usernameKey) : null;
  let state = null, timer = null, sceneTimer = null, busy = false, screen = "", interrupted = false, interruptRequest = null;
  mode.hidden = live;
  mode.textContent = "LOCAL PREVIEW ONLY · Responses stay in this browser and are not shared or centrally saved.";

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function showUsername(name) {
    username = name;
    participantName.textContent = name ? `Username: ${name}` : "";
    participantName.hidden = !name;
  }
  function randomUsername() {
    const equipment = ["Tractor", "Combine", "Loader", "Planter", "Sprayer", "Baler", "Seeder", "Dozer", "Grader", "Scraper", "Windrower", "Harvester", "Excavator", "Backhoe", "Spreader", "Mower", "Cultivator"];
    const characters = ["Kermit", "Piggy", "Fozzie", "Gonzo", "Animal", "Beaker", "Rizzo", "Rowlf", "Scooter", "Waldorf", "Statler", "Janice", "Pepe", "Bunsen", "Camilla", "Zoot", "Floyd", "DrTeeth", "Sam"];
    const pick = limit => {
      const value = new Uint32Array(1), ceiling = Math.floor(0x100000000 / limit) * limit;
      do { crypto.getRandomValues(value); } while (value[0] >= ceiling);
      return value[0] % limit;
    };
    return `${equipment[pick(equipment.length)]}-${characters[pick(characters.length)]}-${pick(99) + 1}`;
  }
  function localAction(action, name, answer) {
    const data = JSON.parse(localStorage.getItem(demoKey) || '{"sessions":{}}');
    let s = data.sessions[token];
    if (action === "join") {
      if (Object.values(data.sessions).some(item => item.name.toLowerCase() === name.toLowerCase())) throw Error("That username is already in use. Please choose another.");
      s = data.sessions[token] = { name, index: 0, started: null, results: [] };
    }
    if (!s) throw Error("This study session could not be found.");
    if ((action === "interrupt" || (action === "resume" && s.index < 6)) && (s.index > 0 || s.started)) {
      s.results.forEach(r => { if (r.status !== "interrupted") { r.elapsed = null; r.invalidated = true; } });
      s.results.push({ index: Math.min(s.index, 5), status: "interrupted" });
      s.index = 0; s.started = null;
    } else if (action === "start" && s.index < 6 && !s.started) {
      s.started = Date.now();
    } else if ((action === "answer" || action === "timeout") && s.started) {
      const elapsed = Date.now() - s.started;
      if (elapsed >= 120000) {
        s.results.push({ index: s.index, status: "timeout" }); s.index++; s.started = null;
      } else if (action === "answer" && answers[s.index].includes(answer.toUpperCase().replace(/\s/g, ""))) {
        s.results.push({ index: s.index, status: "correct", elapsed }); s.index++; s.started = null;
      } else if (action === "answer") {
        s.wrong = true;
      }
    }
    const summaries = [0, 1].map(round => {
      const correct = s.index >= (round + 1) * 3 ? s.results.filter(r => r.status === "correct" && !r.invalidated && Math.floor(r.index / 3) === round) : [];
      return { count: correct.length, average_ms: correct.length ? correct.reduce((sum, r) => sum + r.elapsed, 0) / correct.length : null, under_60: correct.filter(r => r.elapsed < 60000).length };
    });
    const result = { index: s.index, username: s.name, active: Boolean(s.started), remaining_ms: s.started ? Math.max(0, 120000 - (Date.now() - s.started)) : null, summaries, wrong: Boolean(s.wrong) };
    s.wrong = false;
    localStorage.setItem(demoKey, JSON.stringify(data));
    return result;
  }
  async function action(kind, name = null, answer = null, keepalive = false) {
    if (!live) return localAction(kind, name, answer);
    const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/study_action", {
      method: "POST", keepalive,
      headers: { "Content-Type": "application/json", apikey: config.supabaseAnonKey, Authorization: "Bearer " + config.supabaseAnonKey },
      body: JSON.stringify({ p_action: kind, p_token: token, p_name: name, p_answer: answer })
    });
    const payload = await response.json();
    if (!response.ok) throw Error(payload.message || "Could not reach the study server.");
    return payload;
  }
  function progress() {
    const round = state.index < 3 ? "01 / Large manual" : "02 / Small manual";
    return `<div class="progress-head"><span>${round}</span><span>Question ${state.index % 3 + 1} of 3</span></div><div class="progress"><span style="width:${(state.index % 3) / 3 * 100}%"></span></div>`;
  }
  function tractor(driver = "", facing = "left") {
    const right = facing === "right";
    return `<svg class="tractor-svg" viewBox="0 0 230 160" aria-hidden="true"><g class="tractor-body"><g${right ? ' transform="translate(230 0) scale(-1 1)"' : ""}><rect x="58" y="27" width="9" height="42" rx="3" fill="#2c2f2b"/><path d="M110 20h70l5 8v62h-75z" fill="#2e6d2a"/><path d="M118 29h58v38h-58z" fill="#b9e1ef" opacity=".75"/>${driver ? `<path class="seat" d="M158 49h11v25h-25v-7h14z" fill="#5c4434"/><g class="driver ${driver}"><circle cx="151" cy="45" r="11" fill="#e6b38e"/><path d="M139 40c3-11 21-12 25 0z" fill="#2f6b2c"/><circle cx="147" cy="45" r="1.4" fill="#1d2520"/><circle cx="155" cy="45" r="1.4" fill="#1d2520"/><path class="mouth" d="M146 50q5 4 10 0" stroke="#7d3d2c" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M138 62c2-7 24-7 26 0v9h-26z" fill="#4b6cb7"/><g class="sweat"><path d="M165 36q4 5 0 8q-4-3 0-8z" fill="#6fc8ff"/><path d="M169 47q3 4 0 6q-3-2 0-6z" fill="#6fc8ff"/></g></g>` : ""}<path d="M22 68h105l8 34H18z" fill="#367c2b"/><path d="M22 68h105v8H22z" fill="#2b6823"/><path d="M106 66h84v38h-84z" fill="#367c2b"/>${right ? "" : `<text x="34" y="93" class="tractor-label">6M 140</text>`}<path d="M10 92h14v13H10z" fill="#ffde00"/><g class="wheel"><circle cx="170" cy="113" r="39" fill="#252622"/><circle cx="170" cy="113" r="20" fill="#ffde00"/><circle cx="170" cy="113" r="7" fill="#7a7100"/></g><g class="wheel"><circle cx="52" cy="124" r="26" fill="#252622"/><circle cx="52" cy="124" r="12" fill="#ffde00"/><circle cx="52" cy="124" r="5" fill="#7a7100"/></g></g>${right ? `<text x="132" y="93" class="tractor-label">6M 140</text>` : ""}</g></svg>`;
  }
  function tractorRear(driver = "happy") {
    const tire = x => `<g class="rear-tire"><rect x="${x}" y="78" width="46" height="98" rx="14" fill="#252622"/>${[92, 108, 124, 140, 156].map(y => `<path d="M${x + 4} ${y}h38" stroke="#3a3b36" stroke-width="5"/>`).join("")}</g>`;
    return `<svg class="tractor-svg rear-svg" viewBox="0 0 200 180" aria-hidden="true"><g class="rear-body">${tire(6)}${tire(148)}<path d="M2 84q27-26 56 0v10H2zM142 84q29-26 56 0v10h-56z" fill="#367c2b"/><rect x="54" y="92" width="92" height="58" rx="4" fill="#367c2b"/><rect x="166" y="22" width="8" height="60" rx="3" fill="#2c2f2b"/><rect x="48" y="12" width="104" height="84" fill="#2e6d2a"/><rect x="42" y="5" width="116" height="12" rx="3" fill="#24561f"/><rect x="58" y="22" width="84" height="64" fill="#b9e1ef" opacity=".8"/><g class="driver ${driver}"><path d="M76 86c2-14 46-14 48 0z" fill="#4b6cb7"/><circle cx="100" cy="58" r="14" fill="#e6b38e"/><path d="M85 54c2-17 28-17 30 0z" fill="#2f6b2c"/></g><rect x="60" y="100" width="14" height="9" rx="2" fill="#d33d2f"/><rect x="126" y="100" width="14" height="9" rx="2" fill="#d33d2f"/><text x="100" y="134" text-anchor="middle" class="tractor-label">6M 140</text><rect x="88" y="150" width="24" height="16" rx="3" fill="#2c2f2b"/></g></svg>`;
  }
  function person(extra = "") {
    return `<svg class="person ${extra}" viewBox="0 0 70 130" aria-hidden="true"><circle cx="35" cy="20" r="13" fill="#e6b38e"/><path d="M21 15c4-14 25-14 29 0z" fill="#2f6b2c"/><path d="M47 15h12v3H47z" fill="#ffde00"/><circle cx="31" cy="21" r="1.5" fill="#1d2520"/><circle cx="40" cy="21" r="1.5" fill="#1d2520"/><path d="M29 26q6 6 13 0" stroke="#7d3d2c" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M20 38q15-8 30 0l4 45H16z" fill="#4b6cb7"/><path class="arm left" d="M21 43l-15 22" stroke="#e6b38e" stroke-width="7" stroke-linecap="round"/><path class="arm right" d="M49 43l15 22" stroke="#e6b38e" stroke-width="7" stroke-linecap="round"/><path class="leg left" d="M27 82l-5 40" stroke="#283a55" stroke-width="9" stroke-linecap="round"/><path class="leg right" d="M43 82l5 40" stroke="#283a55" stroke-width="9" stroke-linecap="round"/></svg>`;
  }
  function sceneMarkup(kind, message) {
    if (kind === "purchase") return `<div class="stage scene-purchase"><div class="phase phase-dealer"><div class="sun"></div><div class="dealer"><span>GREEN TRACTOR SALES</span></div><div class="ground"></div><div class="actor dealer-tractor">${tractor("", "right")}<span class="sold">SOLD!</span></div><div class="actor buyer">${person("excited")}<div class="bubble buy-bubble">?</div></div><i class="confetti c1"></i><i class="confetti c2"></i><i class="confetti c3"></i><i class="confetti c4"></i></div><div class="phase phase-field"><div class="sun"></div><div class="hills"></div><div class="farmhouse" aria-hidden="true"></div><div class="field-rows"></div><div class="actor field-tractor">${tractor("uncomfortable", "right")}<div class="bubble seat-bubble">?</div></div></div></div>`;
    if (kind === "shed") return `<div class="stage scene-shed"><div class="ground"></div><div class="shed"><div class="shed-roof"></div><div class="shed-door"></div></div><div class="actor shed-tractor">${tractor("climbed")}<div class="bubble click-bubble">?</div></div><div class="actor walker">${person("walking")}<span class="walker-question" aria-hidden="true">?</span></div><i class="smoke s1"></i><i class="smoke s2"></i></div>`;
    if (kind === "night") return `<div class="stage scene-night"><div class="sky"></div><div class="sunset"></div><div class="moon"></div>${Array.from({ length: 14 }, (_, i) => `<i class="star" style="--x:${(i * 37) % 96 + 2}%;--y:${(i * 23) % 44 + 5}%;--d:${(i % 5) * .5}s"></i>`).join("")}<div class="hills night-hills"></div><div class="actor night-tractor">${tractor("seated")}<div class="bubble dark-bubble">?</div></div></div>`;
    return `<div class="stage scene-final"><div class="sun"></div><div class="horizon"></div><div class="green-field"></div><div class="actor final-tractor">${tractorRear("happy")}<span class="rear-question" aria-hidden="true">?</span></div><div class="stage-message"><strong>${message}</strong></div></div>`;
  }
  function stageMarkup(kind, message = "") {
    return `<div class="stage-wrap${reducedMotion ? " reduce" : ""}">${sceneMarkup(kind, message)}</div>`;
  }
  function intro() {
    screen = "intro";
    showUsername(null);
    app.innerHTML = `<section class="hero"><div class="hero-copy"><div class="eyebrow">A hands-on classroom study</div><h1>Better manuals.<br>Better moments.</h1><p class="lead">Step into the shoes of a 6M 140 owner and help us understand how quickly you can find the information you need.</p><div class="steps"><span class="chip">01 &nbsp; Large manual</span><span class="chip">02 &nbsp; Small manual</span><span class="chip">⏱ &nbsp; 2 min each</span></div><form id="join"><p class="form-label username-label">Your username is assigned automatically.</p><p class="hint">It will appear at the top of the survey and be linked to your results. If you qualify, your username and small-manual average may appear on a public leaderboard.</p><p class="error" id="error" role="alert"></p><button class="button" type="submit">Let's get started &nbsp; →</button></form></div><div class="hero-art"><div class="art-content"><span class="tractor" aria-hidden="true">🚜</span><p>6M Tractor OM Comparison Survey</p></div></div></section>`;
    document.getElementById("join").onsubmit = async event => {
      event.preventDefault();
      await run(async () => {
        let name;
        for (let attempt = 0; attempt < 20; attempt++) {
          name = randomUsername();
          token = crypto.randomUUID();
          try {
            state = await action("join", name);
            break;
          } catch (error) {
            if (error.message !== "That username is already in use. Please choose another.") throw error;
            if (attempt === 19) throw Error("Unable to assign an available username. Please try again.");
          }
        }
        localStorage.setItem(storageKey, token);
        localStorage.setItem(usernameKey, name);
        showUsername(name);
        if (document.hidden || !navigator.onLine) { screen = "loading"; disconnected(); }
        else scenario();
      });
    };
  }
  function scenario() {
    clearInterval(timer); clearTimeout(sceneTimer); screen = "scenario"; localStorage.removeItem(storageKey + "-active");
    if (state.index >= 6) { results(true); return; }
    const task = tasks[state.index % 3];
    app.innerHTML = `<section class="panel animation-panel">${progress()}${stageMarkup(task.scene)}<p class="scene-caption"><span class="manual-pill">Use the ${state.index < 3 ? "large operator's manual" : "small manual"}</span>${task.caption}</p><div class="scene-actions"><span class="hint">The 2-minute timer starts when the question appears.</span><button class="button secondary" id="skip">Skip animation</button></div><p class="error" id="error" role="alert"></p></section>`;
    const start = () => run(async () => {
      if (screen !== "scenario") return;
      clearTimeout(sceneTimer);
      screen = "starting";
      localStorage.setItem(storageKey + "-active", String(state.index));
      try { state = await action("start"); }
      catch (error) { disconnected(); return; }
      if (!interrupted) question();
    });
    document.getElementById("skip").onclick = start;
    sceneTimer = setTimeout(start, reducedMotion ? 3500 : task.duration);
  }
  function question() {
    screen = "question"; interrupted = false;
    localStorage.setItem(storageKey + "-active", String(state.index));
    const q = tasks[state.index % 3];
    const deadline = Date.now() + state.remaining_ms;
    app.innerHTML = `<section class="panel question-pop">${progress()}<div class="timer" id="timer" aria-label="Time remaining"></div><div class="eyebrow" style="margin-top:30px">Find it in the ${state.index < 3 ? "large" : "small"} manual</div><h2>${q.question}</h2><p class="lead">Enter the section-block number or printed PDF page number. You can try again until time runs out.</p><form class="question-form" id="answer"><label class="form-label" for="answer-input">Section-block or page number</label><input id="answer-input" required autocomplete="off" placeholder="e.g. 00A-1 or 123"><p class="error" id="error" role="alert"></p><button class="button" type="submit">Check answer &nbsp; →</button></form></section>`;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      const el = document.getElementById("timer");
      if (el) el.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} remaining`;
      if (!seconds && !busy) { clearInterval(timer); run(async () => { state = await action("timeout"); if (interrupted) return; if (state.active) question(); else advance(); }); }
    };
    tick(); timer = setInterval(tick, 250);
    document.getElementById("answer").onsubmit = event => {
      event.preventDefault();
      const answer = document.getElementById("answer-input").value.trim();
      run(async () => {
        state = await action("answer", null, answer);
        if (interrupted) return;
        if (state.active) {
          if (state.wrong) showError("Not quite. Check the manual and try again.");
        } else { clearInterval(timer); advance(); }
      });
    };
  }
  function advance() {
    if (state.index === 3 || state.index === 6) results(state.index === 6);
    else scenario();
  }
  function metric(label, summary) {
    const avg = summary.average_ms == null ? "N/A" : (summary.average_ms / 1000).toFixed(1) + "s";
    return `<div class="metric"><span>${label}</span><strong>${avg}</strong><span>${summary.count} of 3 correct · ${summary.under_60} under 60s</span></div>`;
  }
  function results(final) {
    screen = "results"; clearInterval(timer); clearTimeout(sceneTimer); localStorage.removeItem(storageKey + "-active");
    const message = final ? "Survey OVER. Thank you for your participation!" : "Thank You! Now let's try the smaller manual!";
    app.innerHTML = `<section class="panel animation-panel"><h2 class="sr-only">${message}</h2><div class="result-grid">${metric("Large manual · average", state.summaries[0])}${final ? metric("Small manual · average", state.summaries[1]) : ""}</div>${stageMarkup("final", message)}<div class="round-results"><p class="lead">${final ? "Here's how the two manuals compared for your session." : "Get your small manual ready for the same three tasks."}</p><p class="hint">Averages include correct answers only. Timeouts and interrupted attempts are excluded. The small-manual goal is every correct answer under 60 seconds.</p>${final ? `<p class="notice">${state.summaries[1].count ? (state.summaries[1].under_60 === state.summaries[1].count ? "All correct small-manual answers were under 60 seconds." : "Not all correct small-manual answers were under 60 seconds.") : "The small-manual goal cannot be evaluated: no correct answers."}</p><button class="button secondary" id="finish">Finish</button>` : `<button class="button" id="next">Continue to small manual &nbsp; →</button>`}</div></section>`;
    if (final) document.getElementById("finish").onclick = () => { localStorage.removeItem(storageKey); localStorage.removeItem(usernameKey); token = null; intro(); };
    else document.getElementById("next").onclick = scenario;
  }
  function disconnected() {
    if (!token || screen === "intro" || (screen === "loading" && !state) || (screen === "results" && state && state.index >= 6)) return;
    if (interrupted) return;
    clearInterval(timer); clearTimeout(sceneTimer); interrupted = true; screen = "disconnected";
    localStorage.setItem(storageKey + "-active", "interrupted");
    if (navigator.onLine) {
      interruptRequest = action("interrupt").catch(() => null);
    }
    app.innerHTML = `<section class="panel"><div class="eyebrow">Connection interrupted</div><h2>Let's start over.</h2><p class="notice" role="alert">ERROR. DISCONNECTED. PLEASE START YOUR QUESTION OVER. CLICK NEXT TO PROCEED.</p><p class="hint">Reconnect first. Next restarts the entire study and clears the previous times.</p><p class="error" id="error" role="alert"></p><button class="button" id="reconnect">Next &nbsp; →</button></section>`;
    document.getElementById("reconnect").onclick = () => run(async () => {
      if (!navigator.onLine) throw Error("Still offline. Reconnect before continuing.");
      if (interruptRequest) await interruptRequest;
      state = await action("interrupt");
      if (state.username) {
        localStorage.setItem(usernameKey, state.username);
        showUsername(state.username);
      }
      interrupted = false;
      scenario();
    });
  }
  function showError(message) { const el = document.getElementById("error"); if (el) el.textContent = message; }
  async function run(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); }
    catch (error) {
      if (screen === "question") disconnected();
      else showError(error.message || "Something went wrong. Please try again.");
    } finally { busy = false; }
  }
  window.addEventListener("offline", disconnected);
  document.addEventListener("visibilitychange", () => { if (document.hidden) disconnected(); });
  window.addEventListener("pagehide", () => {
    if (token && screen !== "intro" && !(screen === "loading" && !state) && !(screen === "results" && state && state.index >= 6)) {
      localStorage.setItem(storageKey + "-active", "interrupted");
      action("interrupt", null, null, true).catch(() => {});
    }
  });
  if (token) {
    showUsername(username);
    screen = "loading";
    app.innerHTML = `<section class="panel"><p>Resuming your study…</p><p class="error" id="error" role="alert"></p><button class="button secondary" id="retry">Retry</button></section>`;
    const resume = () => run(async () => {
      const wasInterrupted = localStorage.getItem(storageKey + "-active") !== null;
      try {
        state = await action(wasInterrupted ? "interrupt" : "resume");
      } catch (error) {
        if (error.message !== "This study session could not be found.") throw error;
        localStorage.removeItem(storageKey);
        localStorage.removeItem(usernameKey);
        localStorage.removeItem(storageKey + "-active");
        token = null; interrupted = false;
        intro();
        return;
      }
      if (state.username) {
        localStorage.setItem(usernameKey, state.username);
        showUsername(state.username);
      }
      if (interrupted) return;
      if (state.index >= 6 && !wasInterrupted) results(true);
      else disconnected();
    });
    document.getElementById("retry").onclick = resume;
    resume();
  } else intro();
})();
