(function () {
  "use strict";

  // ---------- 저장소 ----------
  var KEY = "wordPractice.v1";
  var INTERVALS = [0, 1, 2, 4, 7, 14, 30]; // 칸(box)별 다음 복습까지 일수
  var LEARNED_BOX = 3;

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }
  var S = load() || {};
  S.cards = S.cards || {};
  S.custom = S.custom || [];
  S.settings = Object.assign({ newPerDay: 5, rate: 0.85, voice: "", mic: "auto", filter: "all" }, S.settings || {});
  S.daily = S.daily || { date: "", newDone: 0 };
  S.streak = S.streak || { last: "", count: 0 };
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }

  // ---------- 날짜 ----------
  function dayStr(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return dayStr(d); }
  function today() { return dayStr(); }
  function ensureDaily() {
    if (S.daily.date !== today()) { S.daily = { date: today(), newDone: 0 }; save(); }
  }
  function touchStreak() {
    var t = today();
    if (S.streak.last === t) return;
    S.streak.count = S.streak.last === addDays(-1) ? S.streak.count + 1 : 1;
    S.streak.last = t;
    save();
  }
  function streakNow() {
    return (S.streak.last === today() || S.streak.last === addDays(-1)) ? S.streak.count : 0;
  }

  // ---------- 단어 ----------
  var EXTRA = window.VERB_EXTRA || {};
  var BASE = window.WORDS.map(function (w) {
    var o = Object.assign({ id: w.p + ":" + w.e }, w);
    if (w.p === "v" && EXTRA[w.e]) { o.f = EXTRA[w.e].f; o.u = EXTRA[w.e].u; }
    return o;
  }).concat((window.TRAVEL || []).map(function (t) {
    return Object.assign({ id: "t:" + t.e, p: "t" }, t);
  }));
  function allWords() { return S.custom.concat(BASE); }
  var PRON = window.PRON || {}, FORM_PRON = window.FORM_PRON || {};
  function pr(text) { return PRON[text] || ""; }
  function setPron(el, text) { var p = pr(text); el.textContent = p; el.classList.toggle("hide", !p); }
  function inFilter(w) {
    var f = S.settings.filter;
    if (f === "all") return w.p !== "t";
    return w.p === f || (f === "t" && w.custom && w.p === "x");
  }
  function cardOf(w) { return S.cards[w.id]; }
  function posLabel(p) { return p === "v" ? "동사" : p === "n" ? "명사" : p === "t" ? "여행" : "표현"; }
  function tagLabel(w) { return w.p === "t" && w.s ? "여행 · " + w.s : posLabel(w.p); }
  function tagClass(w) { return "tag" + (w.p === "n" ? " n" : w.p === "t" ? " t" : ""); }

  // ---------- 동사 변화 ----------
  var DOUBLE = { get: 1, put: 1, stop: 1, plan: 1, sit: 1, shop: 1, run: 1, begin: 1, swim: 1 };
  function ingOf(b) {
    if (DOUBLE[b]) return b + b.slice(-1) + "ing";
    if (/ie$/.test(b)) return b.slice(0, -2) + "ying";
    if (/[^e]e$/.test(b)) return b.slice(0, -1) + "ing";
    return b + "ing";
  }
  function sOf(b) {
    if (b === "have") return "has";
    if (/(s|sh|ch|x|o)$/.test(b)) return b + "es";
    if (/[^aeiou]y$/.test(b)) return b.slice(0, -1) + "ies";
    return b + "s";
  }
  function edOf(b) {
    if (DOUBLE[b]) return b + b.slice(-1) + "ed";
    if (/e$/.test(b)) return b + "d";
    if (/[^aeiou]y$/.test(b)) return b.slice(0, -1) + "ied";
    return b + "ed";
  }
  function head(s) { return String(s).split(" ")[0]; }
  // 문장 속에서 쓰일 수 있는 동사 머리 형태들
  function verbShapes(w) {
    var b = head(w.e), f = w.f || [edOf(b), edOf(b)];
    return { base: b, s: sOf(b), ing: ingOf(b), past: head(f[0]), pp: head(f[1]) };
  }
  function isIrregular(w) {
    if (!w.f) return false;
    var b = head(w.e);
    return head(w.f[0]) !== edOf(b) || head(w.f[1]) !== edOf(b);
  }
  function formsPron(w) {
    return [w.e, w.f[0], w.f[1]].map(function (x, i) { return i === 0 ? (PRON[x] || "") : (FORM_PRON[x] || ""); }).join(" · ");
  }

  // ---------- 화면 전환 ----------
  var $ = function (id) { return document.getElementById(id); };
  var views = ["home", "study", "quiz", "shadow", "blank", "irr", "list", "settings"];
  function go(v) {
    stopListening();
    if (typeof stopRecording === "function") stopRecording();
    try { speechSynthesis.cancel(); } catch (e) {}
    views.forEach(function (name) { $("v-" + name).classList.toggle("hide", name !== v); });
    window.scrollTo(0, 0);
    if (v === "home") renderHome();
    if (v === "study") startStudy();
    if (v === "quiz") startQuiz();
    if (v === "shadow") startShadow();
    if (v === "blank") startBlank();
    if (v === "irr") startIrr();
    if (v === "list") renderList();
    if (v === "settings") renderSettings();
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-go]");
    if (t) go(t.getAttribute("data-go"));
  });

  // ---------- 음성 출력 (TTS) ----------
  var voices = [];
  function loadVoices() {
    try {
      voices = speechSynthesis.getVoices().filter(function (v) { return /^en[-_]/i.test(v.lang); });
    } catch (e) { voices = []; }
  }
  if ("speechSynthesis" in window) {
    loadVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", loadVoices);
  }
  // 사용자가 직접 고른 목소리만 지정한다. 자동으로 고르면 아이폰에서 설치되지 않은 목소리가 걸려 소리가 안 날 수 있다.
  function pickVoice() {
    if (!S.settings.voice) return null;
    if (!voices.length) loadVoices();
    return voices.find(function (v) { return v.voiceURI === S.settings.voice; }) || null;
  }
  var keepAlive = [];       // 사파리가 재생 중인 문장을 지워 버리지 않게 붙잡아 둔다
  var heardOnce = false, warnTimer = null, warned = false;
  function speakNow(text, rate) {
    var u = new SpeechSynthesisUtterance(text);
    var v = pickVoice();
    if (v) u.voice = v;
    u.lang = v ? v.lang : "en-US";
    u.rate = rate || Number(S.settings.rate) || 0.85;
    u.volume = 1;
    u.onstart = function () { heardOnce = true; if (warnTimer) { clearTimeout(warnTimer); warnTimer = null; } };
    u.onend = u.onerror = function () { keepAlive = keepAlive.filter(function (x) { return x !== u; }); };
    keepAlive.push(u);
    try { speechSynthesis.resume(); } catch (e) {}
    speechSynthesis.speak(u);
    // 처음 몇 번 안에 재생이 시작되지 않으면 무음 모드 안내
    if (!heardOnce && !warned) {
      if (warnTimer) clearTimeout(warnTimer);
      warnTimer = setTimeout(function () { if (!heardOnce) { warned = true; showSoundHelp(); } }, 2500);
    }
  }
  function say(text, rate) {
    if (!("speechSynthesis" in window)) { showSoundHelp(true); return; }
    try {
      if (speechSynthesis.speaking || speechSynthesis.pending) {
        speechSynthesis.cancel();
        // 아이폰은 멈추자마자 바로 말하게 하면 소리를 건너뛰는 경우가 있어 잠깐 쉬었다가 말한다
        setTimeout(function () { try { speakNow(text, rate); } catch (e) {} }, 120);
      } else {
        speakNow(text, rate);
      }
    } catch (e) {}
  }
  // 아이폰은 첫 터치 때 소리를 한 번 열어 줘야 이후 자동 재생이 된다
  function unlockAudio() {
    document.removeEventListener("touchend", unlockAudio, true);
    document.removeEventListener("click", unlockAudio, true);
    try {
      var u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  if ("speechSynthesis" in window) {
    document.addEventListener("touchend", unlockAudio, true);
    document.addEventListener("click", unlockAudio, true);
  }
  function showSoundHelp(unsupported) {
    var el = $("sound-help");
    if (!el) return;
    $("sound-help-msg").innerHTML = unsupported
      ? "이 브라우저는 읽어 주기 기능을 지원하지 않아요. 아이폰은 Safari로 열어 주세요."
      : "소리가 안 들리나요?<br>① 아이폰 왼쪽 옆의 <b>무음 스위치</b>를 꺼 주세요 (주황색이 보이면 무음이에요).<br>② 볼륨 버튼으로 소리를 키워 주세요.<br>③ 그래도 안 되면 설정에서 목소리를 바꿔 보세요.";
    el.classList.remove("hide");
  }

  // ---------- 음성 인식 ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var micBroken = false;
  var rec = null, recTimer = null;
  function micUsable() { return !!SR && !micBroken && S.settings.mic !== "self"; }
  function stopListening() {
    if (recTimer) { clearTimeout(recTimer); recTimer = null; }
    if (rec) { try { rec.abort(); } catch (e) {} rec = null; }
    document.querySelectorAll(".mic.on").forEach(function (m) { m.classList.remove("on"); });
  }
  var MIC_HELP = {
    "not-allowed": "마이크 권한이 꺼져 있어요.<br>Safari 주소창 왼쪽 <b>가가(aA)</b> → 웹사이트 설정 → <b>마이크: 허용</b>으로 바꿔 주세요. 아이폰 설정 → 앱 → Safari → 마이크도 확인해 주세요.",
    "service-not-allowed": "아이폰 <b>받아쓰기</b>가 꺼져 있으면 음성 인식이 안 돼요.<br>설정 → 일반 → 키보드 → <b>받아쓰기 켜기</b>. 홈 화면 앱에서 계속 안 되면 Safari에서 주소를 열어 해 보세요.",
    "audio-capture": "마이크를 찾지 못했어요. 통화 중이거나 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.",
    "network": "음성 인식에는 인터넷 연결이 필요해요.",
    "no-speech": "소리가 안 들렸어요. 마이크를 누르고 1초 뒤에 또박또박 말해 보세요.",
    "start-failed": "이 기기에서는 음성 인식을 시작하지 못했어요."
  };
  // 아이폰은 최종 결과를 늦게 주거나 안 주는 경우가 있어, 중간 결과도 받아 두었다가 말이 멈추면 판정한다.
  // onDone(alternatives: string[]) / onFail(htmlMessage, code) / onLive(text)
  function listen(btn, onDone, onFail, onLive) {
    if (rec) { try { rec.stop(); } catch (e) {} return; } // 다시 누르면 멈춤
    try { speechSynthesis.cancel(); } catch (e) {}
    var r;
    try { r = new SR(); } catch (e) { onFail(MIC_HELP["start-failed"], "start-failed"); return; }
    rec = r;
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 5;
    var finalAlts = null, lastText = "", quietTimer = null, done = false;
    btn.classList.add("on");
    if (onLive) onLive("듣고 있어요… 말해 보세요");
    function deliver() {
      if (done) return;
      done = true;
      finish();
      try { r.stop(); } catch (e) {}
      var alts = finalAlts && finalAlts.length ? finalAlts : (lastText ? [lastText] : []);
      if (alts.length) onDone(alts);
      else onFail(MIC_HELP["no-speech"], "no-speech");
    }
    r.onresult = function (ev) {
      var alts = [], text = "", isFinal = false;
      for (var i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript;
        if (ev.results[i].isFinal) {
          isFinal = true;
          for (var j = 0; j < ev.results[i].length; j++) alts.push(ev.results[i][j].transcript);
        }
      }
      lastText = text.trim();
      if (onLive && lastText) onLive("들린 말: “" + lastText + "”");
      if (isFinal) { finalAlts = alts; deliver(); return; }
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(deliver, 1300); // 1.3초 동안 말이 없으면 끝난 것으로 본다
    };
    r.onerror = function (ev) {
      var code = (ev && ev.error) || "unknown";
      if (code === "aborted" || done) return;
      if (code === "no-speech" && lastText) { deliver(); return; }
      done = true;
      finish();
      onFail(MIC_HELP[code] || ("인식이 잘 안 됐어요. 다시 해 볼까요? (" + esc(code) + ")"), code);
    };
    r.onend = function () { if (!done) deliver(); };
    function finish() {
      if (recTimer) { clearTimeout(recTimer); recTimer = null; }
      if (quietTimer) { clearTimeout(quietTimer); quietTimer = null; }
      btn.classList.remove("on");
      if (rec === r) rec = null;
    }
    try { r.start(); } catch (e) { done = true; finish(); onFail(MIC_HELP["start-failed"], "start-failed"); return; }
    recTimer = setTimeout(function () { try { r.stop(); } catch (e) {} }, 10000);
  }

  // ---------- 내 목소리 녹음 (음성 인식이 안 될 때도 쓸 수 있다) ----------
  var canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  var recState = null; // { mr, stream, chunks, ui, timer }
  var recUrls = {};
  function recUI(key) {
    return { btn: $(key + "-rec"), play: $(key + "-play"), status: $(key + "-recst"), row: $(key + "-recrow") };
  }
  function resetRecorder(key) {
    stopRecording();
    var ui = recUI(key);
    if (!ui.row) return;
    ui.row.classList.toggle("hide", !canRecord);
    ui.play.classList.add("hide");
    ui.status.textContent = "";
    if (recUrls[key]) { URL.revokeObjectURL(recUrls[key]); delete recUrls[key]; }
  }
  function stopRecording() {
    if (recState && recState.mr && recState.mr.state !== "inactive") { try { recState.mr.stop(); } catch (e) {} }
  }
  function toggleRecord(key) {
    if (recState) { stopRecording(); return; }
    var ui = recUI(key);
    try { speechSynthesis.cancel(); } catch (e) {}
    stopListening();
    ui.status.textContent = "마이크 준비 중…";
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var type = ["audio/mp4", "audio/webm", "audio/ogg"].find(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); });
      var mr = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
      var chunks = [];
      recState = { mr: mr, stream: stream };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); }); // 마이크를 바로 놓아 줘야 이후 소리가 정상으로 나온다
        if (recState && recState.timer) clearTimeout(recState.timer);
        recState = null;
        ui.btn.classList.remove("on");
        ui.btn.textContent = "⏺ 녹음";
        if (!chunks.length) { ui.status.textContent = "녹음된 소리가 없어요. 다시 해 볼까요?"; return; }
        if (recUrls[key]) URL.revokeObjectURL(recUrls[key]);
        recUrls[key] = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || type || "audio/mp4" }));
        ui.play.classList.remove("hide");
        ui.status.textContent = "▶ 를 눌러 내 목소리를 듣고, 🔊 원어민 발음과 비교해 보세요.";
      };
      mr.start();
      ui.btn.classList.add("on");
      ui.btn.textContent = "⏹ 멈추기";
      ui.status.textContent = "녹음 중… 다 말하면 멈추기를 누르세요";
      recState.timer = setTimeout(stopRecording, 10000);
    }).catch(function (err) {
      recState = null;
      var name = err && err.name;
      ui.status.innerHTML = name === "NotAllowedError"
        ? MIC_HELP["not-allowed"]
        : "마이크를 켜지 못했어요. (" + esc(name || "오류") + ")";
    });
  }
  function playRecording(key) {
    if (!recUrls[key]) return;
    try { speechSynthesis.cancel(); } catch (e) {}
    var a = new Audio(recUrls[key]);
    a.play().catch(function () { recUI(key).status.textContent = "재생하지 못했어요. 무음 모드를 끄고 다시 눌러 보세요."; });
  }
  ["st", "sh"].forEach(function (key) {
    var ui = recUI(key);
    if (!ui.row) return;
    ui.btn.addEventListener("click", function () { toggleRecord(key); });
    ui.play.addEventListener("click", function () { playRecording(key); });
  });

  // ---------- 비교 ----------
  var NUM = { "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten", "11": "eleven", "12": "twelve", "20": "twenty" };
  function tokens(s) {
    return String(s).toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9' ]+/g, " ")
      .split(/\s+/).filter(Boolean)
      .map(function (t) { return NUM[t] || t; });
  }
  function sameWord(target, heard) {
    if (target === heard) return true;
    var stem = target.replace(/e$/, "");
    return ["s", "es", "ed", "d", "ing"].some(function (suf) {
      return heard === target + suf || heard === stem + suf;
    });
  }
  function containsPhrase(alts, phrase) {
    var tw = tokens(phrase);
    return alts.some(function (a) {
      var hw = tokens(a);
      for (var i = 0; i + tw.length <= hw.length; i++) {
        var ok = true;
        for (var j = 0; j < tw.length; j++) if (!sameWord(tw[j], hw[i + j])) { ok = false; break; }
        if (ok) return true;
      }
      return false;
    });
  }
  // 예문 단어 하나하나가 들렸는지
  function compareSentence(target, alts) {
    var tw = String(target).split(/\s+/);
    var best = null;
    alts.forEach(function (a) {
      var heard = tokens(a);
      var marks = tw.map(function (w) {
        var t = tokens(w)[0];
        if (!t) return true;
        return heard.some(function (h) { return sameWord(t, h) || sameWord(h, t); });
      });
      var score = marks.filter(Boolean).length / marks.length;
      if (!best || score > best.score) best = { score: score, marks: marks, heard: a };
    });
    if (!best) best = { score: 0, marks: tw.map(function () { return false; }), heard: "" };
    return { words: tw, marks: best.marks, score: best.score, heard: best.heard };
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // ---------- 홈 ----------
  function dueList() {
    var t = today();
    return allWords().filter(function (w) { var c = cardOf(w); return inFilter(w) && c && c.due <= t; });
  }
  function newList() {
    return allWords().filter(function (w) { return inFilter(w) && !cardOf(w); });
  }
  function newLeft() { ensureDaily(); return Math.max(0, Number(S.settings.newPerDay) - S.daily.newDone); }
  function renderHome() {
    ensureDaily();
    var due = dueList().length;
    var learned = allWords().filter(function (w) { var c = cardOf(w); return c && c.box >= LEARNED_BOX; }).length;
    $("s-due").textContent = due;
    $("s-learned").textContent = learned;
    $("s-streak").textContent = streakNow();
    document.querySelectorAll("#filter .chip").forEach(function (c) {
      c.setAttribute("aria-pressed", String(c.getAttribute("data-f") === S.settings.filter));
    });
    var nn = Math.min(newLeft(), newList().length);
    $("study-sub").textContent = (due || nn) ? "복습 " + due + "개 · 새 단어 " + nn + "개" : "오늘 할 단어를 다 했어요. 더 하려면 설정에서 새 단어 수를 늘려요.";
    var standalone = window.navigator.standalone || window.matchMedia("(display-mode: standalone)").matches;
    $("install-tip").classList.toggle("hide", !!standalone);
  }
  $("filter").addEventListener("click", function (e) {
    var c = e.target.closest(".chip");
    if (!c) return;
    S.settings.filter = c.getAttribute("data-f");
    save();
    renderHome();
  });
  $("b-study").addEventListener("click", function () { go("study"); });

  // ---------- 오늘의 학습 ----------
  var st = null;
  function startStudy() {
    ensureDaily();
    var due = shuffle(dueList()).slice(0, 30);
    var fresh = newList().slice(0, newLeft());
    st = { queue: due.concat(fresh), total: due.length + fresh.length, done: 0, again: {}, stats: [0, 0, 0] };
    $("st-done").classList.add("hide");
    $("st-card").classList.remove("hide");
    if (!st.queue.length) return finishStudy();
    showStudyCard();
  }
  function showStudyCard() {
    var w = st.queue[0];
    resetRecorder("st");
    st.cur = w;
    $("st-count").textContent = (st.done + 1) + " / " + st.total;
    $("st-bar").style.width = (st.done / st.total * 100) + "%";
    var tag = $("st-tag");
    tag.textContent = tagLabel(w) + (cardOf(w) ? "" : " · 새로 배워요");
    tag.className = tagClass(w);
    $("st-ko").textContent = w.k;
    $("st-en").textContent = w.e;
    $("st-en").classList.toggle("phrase", w.e.indexOf(" ") > 0 && w.e.length > 14);
    setPron($("st-enp"), w.e);
    $("st-ex").textContent = w.x || "";
    setPron($("st-exp"), w.x || "");
    $("st-exko").textContent = w.xk || "";
    $("st-exrow").classList.toggle("hide", !w.x);
    // 과거형
    var fr = $("st-forms");
    if (w.f) {
      fr.classList.remove("hide");
      $("st-f0").textContent = w.e; $("st-f1").textContent = w.f[0]; $("st-f2").textContent = w.f[1];
      $("st-fp").textContent = formsPron(w);
      $("st-firr").classList.toggle("hide", !isIrregular(w));
    } else fr.classList.add("hide");
    // 쓰임별 예문
    var ub = $("st-uses");
    ub.innerHTML = (w.u || []).map(function (u) {
      return '<div class="line use"><div class="grow"><span class="ulabel">' + esc(u[0]) + "</span>" +
        '<p class="ex">' + esc(u[1]) + '</p><p class="pron">' + esc(pr(u[1])) + '</p><p class="exko">' + esc(u[2]) + "</p></div>" +
        '<button class="speak" data-say="' + esc(u[1]) + '" aria-label="듣기">🔊</button></div>';
    }).join("");
    ub.classList.toggle("hide", !(w.u && w.u.length));
    $("st-useshead").classList.toggle("hide", !(w.u && w.u.length));
    var useMic = micUsable();
    $("st-mic").classList.toggle("hide", !useMic);
    $("st-q").textContent = useMic ? "영어로 말해 보세요. 마이크를 누르고 말하면 돼요." : "영어로 소리 내어 말해 본 다음 정답을 확인해요.";
    $("st-heard").classList.add("hide");
    $("st-ask").classList.remove("hide");
    $("st-ans").classList.add("hide");
    var c = cardOf(w);
    var nextBox = Math.min((c ? c.box : 0) + 1, INTERVALS.length - 1);
    $("st-next").textContent = INTERVALS[nextBox] + "일 뒤";
  }
  function revealStudy() {
    stopListening();
    $("st-ask").classList.add("hide");
    $("st-ans").classList.remove("hide");
    say(st.cur.e);
  }
  $("st-reveal").addEventListener("click", revealStudy);
  $("st-say").addEventListener("click", function () { say(st.cur.e); });
  $("st-sayx").addEventListener("click", function () { say(st.cur.x); });
  $("st-sayf").addEventListener("click", function () { var w = st.cur; say(w.e + ", " + w.f[0] + ", " + w.f[1], 0.75); });
  // 동적으로 만든 듣기 버튼 공통 처리
  document.addEventListener("click", function (e) {
    var s = e.target.closest("[data-say]");
    if (s && !s.closest("#ls-items")) say(s.getAttribute("data-say"));
  });
  $("st-mic").addEventListener("click", function () {
    var box = $("st-heard");
    listen($("st-mic"), function (alts) {
      var ok = tokens(st.cur.e).length >= 3
        ? compareSentence(st.cur.e, alts).score >= 0.75
        : containsPhrase(alts, st.cur.e);
      box.className = "result " + (ok ? "ok" : "no");
      box.innerHTML = ok
        ? "정답이에요! <b>" + esc(st.cur.e) + "</b>"
        : "들린 말: “" + esc(alts[0] || "") + "” 한 번 더 해 보거나 정답을 확인해요.";
      if (ok) setTimeout(revealStudy, 700);
    }, function (msg) {
      box.className = "result mid";
      box.innerHTML = msg + (canRecord ? "<br>정답 보기 화면의 <b>⏺ 녹음</b>으로 내 발음을 들어 볼 수도 있어요." : "");
    }, function (live) {
      box.className = "result mid";
      box.textContent = live;
    });
  });
  document.querySelector("#st-ans .grade").addEventListener("click", function (e) {
    var b = e.target.closest("[data-g]");
    if (!b) return;
    grade(Number(b.getAttribute("data-g")));
  });
  function grade(g) {
    var w = st.queue.shift();
    var c = cardOf(w);
    if (!c) {
      c = S.cards[w.id] = { box: 0, due: today(), right: 0, wrong: 0 };
      ensureDaily();
      S.daily.newDone++;
    }
    if (g === 2) {
      c.box = Math.min(c.box + 1, INTERVALS.length - 1);
      c.due = addDays(INTERVALS[c.box]);
      c.right++;
    } else if (g === 1) {
      c.box = Math.max(1, c.box);
      c.due = addDays(1);
    } else {
      c.box = 1;
      c.due = today();
      c.wrong++;
      if (!st.again[w.id]) {            // 이번 학습 안에서 한 번 더
        st.again[w.id] = true;
        st.queue.splice(Math.min(3, st.queue.length), 0, w);
        st.total++;
      }
    }
    st.stats[g]++;
    st.done++;
    touchStreak();
    save();
    if (st.queue.length) showStudyCard(); else finishStudy();
  }
  function finishStudy() {
    $("st-card").classList.add("hide");
    $("st-done").classList.remove("hide");
    $("st-bar").style.width = "100%";
    $("st-count").textContent = "";
    $("st-summary").textContent = st.total
      ? "알았어요 " + st.stats[2] + " · 헷갈려요 " + st.stats[1] + " · 몰랐어요 " + st.stats[0]
      : "지금은 복습할 단어가 없어요. 듣기 퀴즈나 문장 따라 말하기를 해 보세요.";
  }

  // ---------- 듣기 퀴즈 ----------
  var qz = null;
  function startQuiz() {
    var words = allWords().filter(inFilter);
    var seen = words.filter(function (w) { return cardOf(w); });
    var pool = seen.length >= 8 ? seen : words.slice(0, Math.max(20, seen.length));
    qz = { items: shuffle(pool).slice(0, 10), i: 0, right: 0 };
    $("qz-done").classList.add("hide");
    $("qz-card").classList.remove("hide");
    showQuiz();
  }
  function showQuiz() {
    var w = qz.items[qz.i];
    $("qz-count").textContent = (qz.i + 1) + " / " + qz.items.length;
    $("qz-bar").style.width = (qz.i / qz.items.length * 100) + "%";
    $("qz-word").classList.add("hide");
    $("qz-word").textContent = w.e;
    $("qz-pron").textContent = pr(w.e);
    $("qz-pron").classList.add("hide");
    $("qz-next").classList.add("hide");
    var others = shuffle(allWords().filter(function (o) { return o.k !== w.k && (o.p === w.p || w.p === "x"); })).slice(0, 3);
    var opts = shuffle([w].concat(others));
    var box = $("qz-choices");
    box.innerHTML = "";
    opts.forEach(function (o) {
      var b = document.createElement("button");
      b.className = "btn";
      b.textContent = o.k;
      b.addEventListener("click", function () { answerQuiz(b, o === w); });
      box.appendChild(b);
    });
    say(w.e);
  }
  function answerQuiz(btn, ok) {
    var w = qz.items[qz.i];
    var btns = $("qz-choices").querySelectorAll(".btn");
    btns.forEach(function (b) {
      b.disabled = true;
      if (b.textContent === w.k) b.classList.add("right");
    });
    if (!ok) {
      btn.classList.add("wrong");
      var c = cardOf(w);
      if (c) { c.box = Math.max(1, c.box - 1); c.due = today(); c.wrong++; }
    } else {
      qz.right++;
    }
    touchStreak();
    save();
    $("qz-word").classList.remove("hide");
    $("qz-pron").classList.toggle("hide", !pr(w.e));
    $("qz-next").classList.remove("hide");
  }
  $("qz-play").addEventListener("click", function () { say(qz.items[qz.i].e); });
  $("qz-next").addEventListener("click", function () {
    qz.i++;
    if (qz.i < qz.items.length) return showQuiz();
    $("qz-card").classList.add("hide");
    $("qz-done").classList.remove("hide");
    $("qz-bar").style.width = "100%";
    $("qz-count").textContent = "";
    $("qz-score").textContent = qz.items.length + "문제 중 " + qz.right + "개 맞았어요";
  });
  $("qz-again").addEventListener("click", startQuiz);

  // ---------- 문장 따라 말하기 ----------
  var sh = null;
  function startShadow() {
    var words = allWords().filter(function (w) { return inFilter(w) && w.x; });
    var seen = words.filter(function (w) { return cardOf(w); });
    // 최근에 공부한(복습일이 가까운) 단어의 예문을 우선
    seen.sort(function (a, b) { return cardOf(a).due < cardOf(b).due ? -1 : 1; });
    var pool = seen.length >= 5 ? seen.slice(0, 20) : words.slice(0, 15);
    sh = { items: shuffle(pool).slice(0, 6), i: 0, good: 0, hidden: false };
    $("sh-done").classList.add("hide");
    $("sh-card").classList.remove("hide");
    showShadow();
  }
  function showShadow() {
    var w = sh.items[sh.i];
    resetRecorder("sh");
    $("sh-count").textContent = (sh.i + 1) + " / " + sh.items.length;
    $("sh-bar").style.width = (sh.i / sh.items.length * 100) + "%";
    $("sh-ex").textContent = w.x;
    $("sh-ex").style.visibility = sh.hidden ? "hidden" : "visible";
    $("sh-exp").textContent = pr(w.x);
    $("sh-exp").style.visibility = sh.hidden ? "hidden" : "visible";
    $("sh-exko").textContent = w.xk || "";
    $("sh-res").classList.add("hide");
    var useMic = micUsable();
    $("sh-mic").classList.toggle("hide", !useMic);
    $("sh-hint").textContent = useMic
      ? "듣고 나서 마이크를 누르고 따라 말해요"
      : "듣고 나서 소리 내어 세 번 따라 말해 보세요";
    $("sh-retry").classList.toggle("hide", !useMic);
    say(w.x);
  }
  $("sh-say").addEventListener("click", function () { say(sh.items[sh.i].x); });
  $("sh-slow").addEventListener("click", function () { say(sh.items[sh.i].x, 0.6); });
  $("sh-hide").addEventListener("click", function () {
    sh.hidden = !sh.hidden;
    $("sh-hide").setAttribute("aria-pressed", String(sh.hidden));
    $("sh-ex").style.visibility = sh.hidden ? "hidden" : "visible";
    $("sh-exp").style.visibility = sh.hidden ? "hidden" : "visible";
  });
  $("sh-mic").addEventListener("click", function () {
    var box = $("sh-res");
    var w = sh.items[sh.i];
    listen($("sh-mic"), function (alts) {
      var r = compareSentence(w.x, alts);
      var pct = Math.round(r.score * 100);
      var html = r.words.map(function (word, i) {
        return '<span class="' + (r.marks[i] ? "w-ok" : "w-no") + '">' + esc(word) + "</span>";
      }).join(" ");
      var msg = pct >= 90 ? "완벽해요!" : pct >= 60 ? "좋아요! 밑줄 친 단어만 한 번 더." : "한 번 더 들어 보고 따라 해요.";
      box.className = "result " + (pct >= 90 ? "ok" : pct >= 60 ? "mid" : "no");
      box.innerHTML = "<b>" + msg + "</b> (" + pct + "%)<br>" + html;
      $("sh-ex").style.visibility = "visible";
      $("sh-exp").style.visibility = "visible";
      if (pct >= 60 && !sh.items[sh.i].counted) { sh.items[sh.i].counted = true; sh.good++; }
      touchStreak();
    }, function (msg) {
      box.className = "result mid";
      box.innerHTML = msg + (canRecord ? "<br>아래 <b>⏺ 녹음</b>으로 내 목소리를 녹음해서 들어 볼 수 있어요." : "");
    }, function (live) {
      box.className = "result mid";
      box.textContent = live;
    });
  });
  $("sh-retry").addEventListener("click", function () { $("sh-res").classList.add("hide"); say(sh.items[sh.i].x); });
  $("sh-next").addEventListener("click", function () {
    stopListening();
    if (!micUsable()) touchStreak();
    sh.i++;
    if (sh.i < sh.items.length) return showShadow();
    $("sh-card").classList.add("hide");
    $("sh-done").classList.remove("hide");
    $("sh-bar").style.width = "100%";
    $("sh-count").textContent = "";
    $("sh-summary").textContent = micUsable()
      ? sh.items.length + "문장 중 " + sh.good + "문장을 잘 따라 했어요."
      : sh.items.length + "문장을 따라 말했어요.";
  });
  $("sh-again").addEventListener("click", startShadow);

  // ---------- 빈칸 채우기 (동사) ----------
  var SHAPE_NAMES = ["base", "s", "ing", "past", "pp"];
  // 예문에서 동사가 들어간 자리를 찾는다
  function findBlank(w, sentence) {
    var sh = verbShapes(w);
    var parts = sentence.split(" ");
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i].match(/^([^A-Za-z']*)([A-Za-z']+)(.*)$/);
      if (!m) continue;
      var word = m[2], low = word.toLowerCase();
      for (var k = 0; k < SHAPE_NAMES.length; k++) {
        if (low === sh[SHAPE_NAMES[k]]) {
          return { before: parts.slice(0, i).join(" ") + (i ? " " : "") + m[1], answer: word, after: m[3] + (i < parts.length - 1 ? " " + parts.slice(i + 1).join(" ") : ""), shape: SHAPE_NAMES[k] };
        }
      }
    }
    return null;
  }
  var bl = null;
  function startBlank() {
    var verbs = allWords().filter(function (w) { return w.p === "v" && w.f; });
    var seen = verbs.filter(function (w) { return cardOf(w); });
    var pool = seen.length >= 6 ? seen : verbs.slice(0, Math.max(25, seen.length));
    var qs = [];
    pool.forEach(function (w) {
      var sents = [[w.x, w.xk]].concat((w.u || []).map(function (u) { return [u[1], u[2]]; }));
      sents.forEach(function (s) {
        if (!s[0]) return;
        var b = findBlank(w, s[0]);
        if (b) qs.push({ w: w, s: s[0], ko: s[1], b: b });
      });
    });
    // 한 동사에서 너무 많이 나오지 않게 섞어서 10문제
    var used = {}, items = [];
    shuffle(qs).forEach(function (q) {
      if (items.length < 10 && (used[q.w.id] || 0) < 2) { items.push(q); used[q.w.id] = (used[q.w.id] || 0) + 1; }
    });
    bl = { items: items, i: 0, right: 0, verbs: verbs };
    $("bl-done").classList.add("hide");
    $("bl-card").classList.remove("hide");
    showBlank();
  }
  function matchCase(src, word) { return /^[A-Z]/.test(src) ? word.charAt(0).toUpperCase() + word.slice(1) : word; }
  function showBlank() {
    var q = bl.items[bl.i];
    $("bl-count").textContent = (bl.i + 1) + " / " + bl.items.length;
    $("bl-bar").style.width = (bl.i / bl.items.length * 100) + "%";
    $("bl-q").innerHTML = esc(q.b.before) + '<span class="blank">' + "　　　" + "</span>" + esc(q.b.after);
    $("bl-ko").textContent = q.ko;
    $("bl-hint").textContent = "힌트: " + q.w.k;
    $("bl-pron").classList.add("hide");
    $("bl-next").classList.add("hide");
    var others = shuffle(bl.verbs.filter(function (o) { return head(o.e) !== head(q.w.e); })).slice(0, 3);
    var opts = [q.b.answer].concat(others.map(function (o) { return matchCase(q.b.answer, verbShapes(o)[q.b.shape]); }));
    var box = $("bl-choices");
    box.innerHTML = "";
    shuffle(opts).forEach(function (o) {
      var b = document.createElement("button");
      b.className = "btn";
      b.textContent = o;
      b.addEventListener("click", function () { answerBlank(b, o === q.b.answer); });
      box.appendChild(b);
    });
  }
  function answerBlank(btn, ok) {
    var q = bl.items[bl.i];
    $("bl-choices").querySelectorAll(".btn").forEach(function (b) {
      b.disabled = true;
      if (b.textContent === q.b.answer) b.classList.add("right");
    });
    if (ok) bl.right++;
    else {
      btn.classList.add("wrong");
      var c = cardOf(q.w);
      if (c) { c.box = Math.max(1, c.box - 1); c.due = today(); c.wrong++; }
    }
    $("bl-q").innerHTML = esc(q.b.before) + '<span class="filled">' + esc(q.b.answer) + "</span>" + esc(q.b.after);
    setPron($("bl-pron"), q.s);
    touchStreak();
    save();
    say(q.s);
    $("bl-next").classList.remove("hide");
  }
  $("bl-say").addEventListener("click", function () { var q = bl.items[bl.i]; say(q.s); });
  $("bl-next").addEventListener("click", function () {
    bl.i++;
    if (bl.i < bl.items.length) return showBlank();
    $("bl-card").classList.add("hide");
    $("bl-done").classList.remove("hide");
    $("bl-bar").style.width = "100%";
    $("bl-count").textContent = "";
    $("bl-score").textContent = bl.items.length + "문제 중 " + bl.right + "개 맞았어요";
  });
  $("bl-again").addEventListener("click", startBlank);

  // ---------- 불규칙 동사 ----------
  var ir = null;
  function startIrr() {
    var verbs = allWords().filter(isIrregular);
    var seen = verbs.filter(function (w) { return cardOf(w); });
    var pool = seen.length >= 6 ? seen : verbs.slice(0, Math.max(20, seen.length));
    ir = { items: shuffle(pool).slice(0, 10).map(function (w) {
      var same = w.f[0] === w.f[1];
      return { w: w, ask: same ? 0 : (Math.random() < 0.5 ? 0 : 1) };
    }), i: 0, right: 0 };
    $("ir-done").classList.add("hide");
    $("ir-card").classList.remove("hide");
    showIrr();
  }
  function showIrr() {
    var q = ir.items[ir.i], w = q.w;
    $("ir-count").textContent = (ir.i + 1) + " / " + ir.items.length;
    $("ir-bar").style.width = (ir.i / ir.items.length * 100) + "%";
    $("ir-base").textContent = w.e;
    setPron($("ir-basep"), w.e);
    $("ir-ko").textContent = w.k;
    var same = w.f[0] === w.f[1];
    $("ir-ask").textContent = q.ask === 0 ? (same ? "과거형(= 과거분사)은?" : "과거형은?") : "과거분사(have + ___)는?";
    $("ir-ans").classList.add("hide");
    $("ir-next").classList.add("hide");
    var right = w.f[q.ask];
    var parts = w.e.split(" "), tail = parts.slice(1).join(" ");
    function withTail(h) { return tail ? h + " " + tail : h; }
    var wrongs = [withTail(edOf(parts[0])), w.f[1 - q.ask], w.e, withTail(head(w.f[q.ask]) + (q.ask === 0 ? "en" : "ed"))];
    var opts = [right];
    wrongs.forEach(function (x) { if (opts.length < 4 && opts.indexOf(x) < 0) opts.push(x); });
    var box = $("ir-choices");
    box.innerHTML = "";
    shuffle(opts).forEach(function (o) {
      var b = document.createElement("button");
      b.className = "btn";
      b.textContent = o;
      b.addEventListener("click", function () { answerIrr(b, o === right, right); });
      box.appendChild(b);
    });
  }
  function answerIrr(btn, ok, right) {
    var w = ir.items[ir.i].w;
    $("ir-choices").querySelectorAll(".btn").forEach(function (b) {
      b.disabled = true;
      if (b.textContent === right) b.classList.add("right");
    });
    if (ok) ir.right++;
    else {
      btn.classList.add("wrong");
      var c = cardOf(w);
      if (c) { c.box = Math.max(1, c.box - 1); c.due = today(); c.wrong++; }
    }
    $("ir-forms").textContent = w.e + " – " + w.f[0] + " – " + w.f[1];
    $("ir-fp").textContent = formsPron(w);
    $("ir-ans").classList.remove("hide");
    $("ir-next").classList.remove("hide");
    touchStreak();
    save();
    say(w.e + ", " + w.f[0] + ", " + w.f[1], 0.75);
  }
  $("ir-say").addEventListener("click", function () { var w = ir.items[ir.i].w; say(w.e + ", " + w.f[0] + ", " + w.f[1], 0.75); });
  $("ir-next").addEventListener("click", function () {
    ir.i++;
    if (ir.i < ir.items.length) return showIrr();
    $("ir-card").classList.add("hide");
    $("ir-done").classList.remove("hide");
    $("ir-bar").style.width = "100%";
    $("ir-count").textContent = "";
    $("ir-score").textContent = ir.items.length + "문제 중 " + ir.right + "개 맞았어요";
  });
  $("ir-again").addEventListener("click", startIrr);

  // ---------- 단어장 ----------
  function renderList() {
    var q = $("ls-q").value.trim().toLowerCase();
    var items = allWords().filter(function (w) {
      return !q || w.e.toLowerCase().indexOf(q) >= 0 || w.k.indexOf(q) >= 0;
    });
    var html = items.map(function (w) {
      var c = cardOf(w);
      var box = c ? c.box : 0;
      var dots = "";
      for (var i = 1; i <= 5; i++) dots += '<i class="' + (box >= i ? "f" : "") + '"></i>';
      return '<div class="item">' +
        '<button class="speak" data-say="' + esc(w.e) + '" aria-label="듣기">🔊</button>' +
        '<div class="grow" style="flex:1;min-width:0"><b>' + esc(w.e) + '</b> <span class="' + tagClass(w) + '">' + esc(tagLabel(w)) + "</span>" +
        (pr(w.e) ? '<div class="pron">' + esc(pr(w.e)) + "</div>" : "") +
        (w.f ? '<div class="muted small">' + esc(w.e + " – " + w.f[0] + " – " + w.f[1]) + "</div>" : "") +
        '<div class="muted small">' + esc(w.k) + "</div></div>" +
        '<div class="dots" title="익힘 정도">' + dots + "</div>" +
        (w.custom ? '<button class="del" data-del="' + esc(w.id) + '">삭제</button>' : "") +
        "</div>";
    }).join("");
    $("ls-items").innerHTML = html || '<p class="muted center">찾는 단어가 없어요.</p>';
  }
  $("ls-q").addEventListener("input", renderList);
  $("ls-items").addEventListener("click", function (e) {
    var s = e.target.closest("[data-say]");
    if (s) return say(s.getAttribute("data-say"));
    var d = e.target.closest("[data-del]");
    if (d && confirm("이 단어를 지울까요?")) {
      var id = d.getAttribute("data-del");
      S.custom = S.custom.filter(function (w) { return w.id !== id; });
      delete S.cards[id];
      save();
      renderList();
    }
  });
  $("ad-save").addEventListener("click", function () {
    var e = $("ad-e").value.trim(), k = $("ad-k").value.trim();
    if (!e || !k) { alert("영어와 뜻을 입력해 주세요."); return; }
    S.custom.unshift({
      id: "c:" + Date.now(), custom: true, e: e, k: k, p: $("ad-p").value,
      x: $("ad-x").value.trim(), xk: $("ad-xk").value.trim()
    });
    save();
    ["ad-e", "ad-k", "ad-x", "ad-xk"].forEach(function (id) { $(id).value = ""; });
    renderList();
    alert("추가했어요. 오늘의 학습에 새 단어로 나와요.");
  });

  // ---------- 설정 ----------
  function renderSettings() {
    $("se-new").value = String(S.settings.newPerDay);
    $("se-rate").value = String(S.settings.rate);
    $("se-mic").value = S.settings.mic;
    loadVoices();
    var sel = $("se-voice");
    var cur = pickVoice();
    sel.innerHTML = '<option value="">기본 목소리 (추천)</option>' + voices.map(function (v) {
      return '<option value="' + esc(v.voiceURI) + '"' + (cur && cur.voiceURI === v.voiceURI ? " selected" : "") + ">" + esc(v.name) + " (" + esc(v.lang) + ")</option>";
    }).join("");
    $("se-micinfo").innerHTML = (!SR
      ? "이 브라우저는 말하기 확인을 지원하지 않아요. 소리 내어 말한 뒤 스스로 확인해 주세요."
      : "마이크를 누르고 말하면 맞게 말했는지 확인해 줘요. 아이폰은 <b>받아쓰기</b>가 켜져 있어야 해요 (설정 → 일반 → 키보드 → 받아쓰기).")
      + (canRecord ? "<br>말하기 확인이 안 되면 <b>⏺ 녹음</b>으로 내 목소리를 녹음해 들어 볼 수 있어요." : "");
  }
  $("se-new").addEventListener("change", function () { S.settings.newPerDay = Number(this.value); save(); });
  $("se-rate").addEventListener("change", function () { S.settings.rate = Number(this.value); save(); });
  $("se-voice").addEventListener("change", function () { S.settings.voice = this.value; save(); });
  $("se-mic").addEventListener("change", function () { S.settings.mic = this.value; if (this.value === "auto") micBroken = false; save(); renderSettings(); });
  $("se-test").addEventListener("click", function () { say("Nice to meet you. How was your weekend?"); });
  $("sound-help-close").addEventListener("click", function () { $("sound-help").classList.add("hide"); });
  $("se-reset").addEventListener("click", function () {
    if (!confirm("학습 기록과 내가 추가한 단어가 모두 지워져요. 계속할까요?")) return;
    S.cards = {}; S.custom = []; S.daily = { date: today(), newDone: 0 }; S.streak = { last: "", count: 0 };
    save();
    go("home");
  });

  // ---------- 시작 ----------
  go("home");
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
})();
