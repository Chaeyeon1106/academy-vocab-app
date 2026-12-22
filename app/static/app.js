"use strict";
/* 화면 전체. 빌드 도구 없이 브라우저가 바로 읽습니다.
   html`...` 안에 넣은 값은 자동으로 escape 되므로, 학생 이름에 태그가 있어도 안전합니다. */

// ---------- 도구 ----------
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const part = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join("") : v == null || v === false ? "" : esc(v);
const html = (s, ...v) => new Safe(s.reduce((out, x, i) => out + part(v[i - 1]) + x));
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const WEEK = "월화수목금토일";

const state = { me: null, data: null, day: null, cls: "", q: "", inactive: false, month: null, pick: null, sel: null, dirty: false };

async function api(path, { method = "GET", json, form } = {}) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method, headers: json ? { "Content-Type": "application/json" } : {}, body: json ? JSON.stringify(json) : form,
    });
  } catch { throw new Error("서버에 연결할 수 없어요. 인터넷을 확인하고 다시 시도해주세요."); }
  if (res.ok) return res.json();
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me?.user) { state.me.user = null; closePanel(); start(); }
  const d = body.detail;
  throw new Error(typeof d === "string" ? d : Array.isArray(d) ? inputError(d[0]) : "요청을 처리하지 못했어요. 잠시 뒤 다시 시도해주세요.");
}
function inputError(e) {
  if (e.type === "value_error") return e.msg.replace("Value error, ", "");
  if (e.loc?.at(-1)?.toString().includes("password")) return "비밀번호는 8자 이상이어야 해요.";
  return "입력한 값을 다시 확인해주세요.";
}
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3000);
}
const attempt = async fn => { try { return await fn(); } catch (e) { toast(e.message); } };

/** 폼 제출: 중복 클릭을 막고, 오류는 폼 안에 보여줍니다. */
function onSubmit(form, fn) {
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = $("button[type=submit]", form), err = $(".err", form);
    btn.disabled = true; err.textContent = "";
    try { await fn(new FormData(form)); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
}
const parseDay = s => new Date(s + "T00:00:00Z");
const fmtDay = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = parseDay(s); d.setUTCDate(d.getUTCDate() + n); return fmtDay(d); };
const weekday = s => WEEK[(parseDay(s).getUTCDay() + 6) % 7];
const korDay = s => `${+s.slice(5, 7)}월 ${+s.slice(8)}일 (${weekday(s)})`;
const range = e => e.start_day === e.end_day ? `Day ${e.start_day}` : `Day ${e.start_day}~${e.end_day}`;
const int = v => v === "" || v == null ? null : parseInt(v, 10);
const student = id => state.data.students.find(s => s.id === id);
const book = id => state.data.books.find(b => b.id === id);
const active = () => state.data.students.filter(s => s.is_active);
const classes = () => [...new Set(active().map(s => s.class_name).filter(Boolean))].sort();
const options = (list, cur, none) => html`${none && html`<option value="">${none}</option>`}${list.map(x =>
  html`<option value="${x.id}" ${x.id === cur ? "selected" : ""}>${x.name}</option>`)}`;
const refresh = async () => { state.data = await api("/bootstrap"); };

// ---------- 옆 창 ----------
const panel = $("#panel");
let panelToken = 0;
function openPanel(title, body) {
  panelToken++;
  panel.innerHTML = html`<div class="panel-head"><h2 id="pt">${title}</h2><button class="btn small" type="button" data-close>닫기</button></div>
    <div class="panel-body">${body}</div>`;
  panel.setAttribute("aria-labelledby", "pt");
  $("[data-close]", panel).onclick = closePanel;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
  return panelToken;
}
function closePanel() { panelToken++; if (panel.open) panel.close(); }
panel.addEventListener("click", e => { if (e.target === panel) closePanel(); });

// ---------- 로그인 ----------
function viewLogin() {
  const { needs_setup, demo, setup_code_required } = state.me;
  const app = $("#app");
  if (demo) {
    app.innerHTML = html`<div class="login"><form><h1>학원 단어시험 관리</h1>
      <p class="sub">등원 요일에 맞춰 시험 범위를 계산하고, 재시험지를 자동으로 만들어 인쇄합니다. 예시 학생 데이터로 자유롭게 눌러보세요.</p>
      <p class="err" role="alert"></p><button class="btn primary" type="submit">데모 시작하기</button></form></div>`;
    return onSubmit($("form", app), async () => { await api("/demo-login", { method: "POST" }); await start(); });
  }
  app.innerHTML = html`<div class="login"><form><h1>${needs_setup ? "첫 계정 만들기" : "학원 단어시험 관리"}</h1>
    ${needs_setup && html`<p class="sub">이 사이트를 관리할 선생님 계정을 만드세요.</p>
      <label class="f">이름<input name="name" autocomplete="name" required></label>`}
    <label class="f">아이디<input name="username" autocomplete="username" required></label>
    <label class="f">비밀번호<input name="password" type="password" autocomplete="${needs_setup ? "new-password" : "current-password"}" ${needs_setup ? "minlength=8" : ""} required>
      ${needs_setup && html`<small>8자 이상</small>`}</label>
    ${needs_setup && setup_code_required && html`<label class="f">설정 코드<input name="setup_code" autocomplete="off" required>
      <small>Render 환경변수 SETUP_CODE에 넣은 값</small></label>`}
    <p class="err" role="alert"></p>
    <button class="btn primary" type="submit">${needs_setup ? "계정 만들기" : "로그인"}</button></form></div>`;
  onSubmit($("form", app), async fd => {
    await api(needs_setup ? "/setup" : "/login", { method: "POST", json: Object.fromEntries(fd) });
    await start();
  });
}

// ---------- 뼈대 ----------
const svg = (body, size = 22) => new Safe(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`);
const CHECK = svg('<path d="M5 12.500l4.500 4.500L19 7" stroke-width="3.400"/>', 16);
const ICONS = {
  today: svg('<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M8.500 14l2.500 2.500 4.500-5"/>'),
  students: svg('<circle cx="12" cy="8" r="4"/><path d="M4.500 21c.8-4.200 3.700-6 7.500-6s6.700 1.800 7.500 6"/>'),
  books: svg('<path d="M12 6c-2-1.500-5-2-8-1.500V19c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500C17 4 14 4.500 12 6zM12 6v14"/>'),
  records: svg('<path d="M5 20V11M12 20V4M19 20v-6"/>'),
  settings: svg('<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.500"/><circle cx="8" cy="16" r="2.500"/>'),
};
const PAGES = { today: ["오늘", viewToday], students: ["학생", viewStudents], books: ["단어책", viewBooks], records: ["기록", viewRecords], settings: ["설정", viewSettings] };
const page = () => PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "today";
async function start() {
  try {
    state.me = await api("/me");
    if (!state.me.user) return viewLogin();
    await refresh();
  } catch (e) {
    $("#app").innerHTML = html`<div class="empty"><h2>${e.message}</h2><button class="btn">다시 시도</button></div>`;
    $("#app button").onclick = start;
    return;
  }
  state.day ||= state.data.today;
  state.month ||= state.data.today.slice(0, 7);
  $("#app").innerHTML = html`<div class="shell"><nav class="side" aria-label="메뉴">
    ${Object.entries(PAGES).map(([k, [label]]) => html`<a href="#${k}">${ICONS[k]}${label}</a>`)}</nav>
    <main>${state.me.demo && html`<div class="demo">예시 데이터로 보는 데모예요. 바꾼 내용은 매일 초기화됩니다. 실제 학생 정보는 넣지 마세요.</div>`}<div id="view"></div></main></div>`;
  $$(".side a").forEach(a => a.onclick = e => { if (a.hash.slice(1) !== page() && !canLeave()) e.preventDefault(); });
  await render();
}
const logout = () => attempt(async () => { await api("/logout", { method: "POST" }); state.day = state.sel = null; await start(); });
let renderToken = 0;
async function render() {
  const token = ++renderToken, key = page();
  onKey = null;
  if (key !== "today") { state.dirty = false; $("main").classList.remove("split"); }
  $$(".side a").forEach(a => a.hash.slice(1) === key ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  await attempt(() => PAGES[key][1]($("#view"), () => token === renderToken));
}
addEventListener("hashchange", () => { if (state.me?.user) { closePanel(); scrollTo(0, 0); render(); } });
const reload = async () => { await refresh(); await render(); };

function classChips(onPick) {
  const list = classes();
  if (!list.includes(state.cls)) state.cls = "";
  return { markup: html`<div class="chips" role="group" aria-label="반">${["", ...list].map(c =>
      html`<button class="chip" data-cls="${c}" aria-pressed="${String(state.cls === c)}">${c || "전체"}</button>`)}</div>`,
    bind: el => $$("[data-cls]", el).forEach(b => b.onclick = () => { state.cls = b.dataset.cls; onPick(); }) };
}

// ---------- 오늘 ----------
function setupSteps() {
  const { books, students } = state.data;
  return [
    [books.some(b => b.words), "단어책 등록", "단어책 엑셀을 올려주세요. Day 수와 통과 기준은 자동으로 채워져요.", "books"],
    [students.length > 0, "학생 추가", "이름을 여러 줄로 넣으면 한 반을 한 번에 등록할 수 있어요.", "students"],
    [students.some(s => s.plan_start_date && s.plan_days_per_test && s.attend_days), "스케줄 설정", "등원 요일과 한 번에 볼 Day 수를 정하면 시험 범위가 자동으로 계산돼요.", "students"],
  ];
}
function viewSetup(el) {
  const steps = setupSteps(), next = steps.findIndex(s => !s[0]);
  el.innerHTML = html`<div class="head"><h1>시작하기</h1></div><div class="card"><div class="pad"><h2>세 단계만 하면 매일 시험 범위가 나와요</h2></div>
    <ol class="steps">${steps.map(([done, t, d, to], i) => html`<li class="${done ? "done" : ""}"><b class="n">${done ? CHECK : i + 1}</b><div><h3>${t}</h3><p class="sub">${d}</p></div>
    ${!done && html`<a class="btn ${i === next ? "primary" : ""}" href="#${to}">${t}</a>`}</li>`)}</ol></div>`;
}
/** 오늘 볼 정규 시험의 기록 */
function sessionRecords(r) {
  const s = r.session;
  return s ? r.recorded.filter(e => !e.is_retest && e.exam_type === s.type && e.round === s.round && e.start_day >= s.start_day && e.end_day <= s.end_day) : [];
}
const isDone = r => !!r.session && new Set(sessionRecords(r).map(e => e.start_day)).size === r.session.end_day - r.session.start_day + 1;
const needsInput = r => r.present && ((r.session && !isDone(r)) || r.retests.length > 0);

/** 저장하지 않은 점수가 있으면 버려도 되는지 물어봅니다. */
const canLeave = () => !state.dirty || confirm("저장하지 않은 점수가 있어요. 저장하지 않고 넘어갈까요?");
addEventListener("beforeunload", e => { if (state.dirty) e.preventDefault(); });
let onKey = null;  // 오늘 화면의 키보드 입력
addEventListener("keydown", e => { if (onKey && !panel.open && !e.ctrlKey && !e.metaKey && !e.altKey) onKey(e); });

async function viewToday(el, alive) {
  const isSetup = !state.data.students.length || !state.data.books.length;
  $("main").classList.toggle("split", !isSetup);
  if (isSetup) return viewSetup(el);
  const { rows } = await api(`/day?on=${state.day}`);
  if (!alive()) return;
  const chips = classChips(() => { if (canLeave()) render(); });
  const shown = rows.filter(r => student(r.student_id) && (!state.cls || student(r.student_id).class_name === state.cls));
  const here = shown.filter(r => r.present), todo = here.filter(r => r.session), done = todo.filter(isDone).length;
  const retests = here.reduce((n, r) => n + r.retests.length, 0);
  const cur = shown.find(r => r.student_id === state.sel) ?? shown.find(needsInput) ?? shown[0];
  state.sel = cur?.student_id;
  const q = `on=${state.day}${state.cls ? `&class_name=${encodeURIComponent(state.cls)}` : ""}`;
  const groups = [...new Set(shown.map(r => student(r.student_id).class_name ?? ""))];
  const scroll = $(".list", el)?.scrollTop ?? 0;
  el.innerHTML = html`<aside>
      <div class="date"><button class="icon" data-move="-1" aria-label="이전 날">‹</button><h1>${korDay(state.day)}</h1><button class="icon" data-move="1" aria-label="다음 날">›</button>
        ${state.day !== state.data.today && html`<button class="btn small" data-today>오늘로</button>`}</div>
      ${todo.length > 0 && html`<div class="done-bar"><div><i style="width:${done / todo.length * 100}%"></i></div>${todo.length}명 중 ${done}명 입력</div>`}
      ${classes().length > 1 && chips.markup}
      <div class="list">${groups.map(g => html`<h2>${g || "반 없음"}</h2>${shown.filter(r => (student(r.student_id).class_name ?? "") === g).map(r => listItem(r, r === cur))}`)}</div>
      ${here.length > 0 && html`<div class="prints"><p class="sub">${state.cls || "전체"} 인쇄</p><div class="row">
        ${todo.length > 0 && html`<a class="btn" target="_blank" href="/api/print?kind=test&${q}">시험지</a>`}
        ${retests > 0 && html`<a class="btn" target="_blank" href="/api/print?kind=retest&${q}">재시험지 ${retests}건</a>`}</div></div>`}
    </aside><section class="detail" data-detail tabindex="-1">${!cur && html`<div class="empty"><h2>이날 등원하는 학생이 없어요</h2><p>학생의 등원 요일을 정하면 여기에 나타나요.</p><a class="btn" href="#students">학생 보기</a></div>`}</section>`;
  $(".list", el).scrollTop = scroll;
  chips.bind(el);
  const go = fn => () => { if (canLeave()) { fn(); render(); } };
  $$("[data-move]", el).forEach(b => b.onclick = go(() => { state.day = addDays(state.day, +b.dataset.move); }));
  if ($("[data-today]", el)) $("[data-today]", el).onclick = go(() => { state.day = state.data.today; });
  $$("[data-sel]", el).forEach(b => b.onclick = go(() => { state.sel = +b.dataset.sel; }));
  state.dirty = false;
  if (cur) await viewScores($("[data-detail]", el), cur, shown, alive);
}
function listItem(r, on) {
  const s = student(r.student_id), e = r.session;
  const mark = !r.present ? "a" : isDone(r) ? (sessionRecords(r).every(x => x.passed) ? "ok" : "no") : e ? "w" : "a";
  const label = { a: r.present ? "시험 없음" : "결석", ok: "합격", no: "재시험", w: "입력 전" }[mark];
  return html`<button class="item ${r.present ? "" : "off"}" data-sel="${s.id}" ${on ? "aria-current=true" : ""}><span class="mark ${mark}" role="img" aria-label="${label}">${{ a: "–", ok: CHECK, no: "!", w: "" }[mark]}</span>
    <span class="who-is"><b>${s.name}</b><small>${!r.present ? "결석, 다음 등원일로" : e ? `${range(e)}${e.type === "final_review" ? " 최종복습" : ""}` : s.plan_start_date ? "예정된 시험 없음" : "스케줄 미설정"}</small></span>
    ${r.present && r.retests.length > 0 && html`<span class="tag bad">재시험 ${r.retests.length}</span>`}</button>`;
}

/** 오른쪽 점수 입력. rows의 한 줄이 시험 하나입니다. */
async function viewScores(el, r, shown, alive) {
  const s = student(r.student_id), bk = book(s.current_book_id), sess = r.session;
  const title = html`<div class="who-top"><div><h1>${s.name}</h1><p class="sub">${[s.class_name, bk?.name, sess && `${sess.round}회독`].filter(Boolean).join(", ")}</p></div>
    <button class="btn" data-info>학생 정보</button><button class="btn" data-att>${r.present ? "결석 처리" : "출석으로 바꾸기"}</button>
    ${r.present && r.retests.length > 0 && html`<a class="btn" target="_blank" href="/api/print?kind=retest&on=${state.day}&student_id=${s.id}">재시험지 인쇄</a>`}</div>`;
  const bindTop = () => {
    $("[data-info]", el).onclick = () => attempt(() => studentPanel(s.id));
    $("[data-att]", el).onclick = () => canLeave() && attempt(async () => { await api("/attendance", { method: "POST", json: { student_id: s.id, date: state.day, present: !r.present } }); await render(); });
  };
  if (!r.present) {
    el.innerHTML = html`${title}<div class="card empty"><h2>결석이에요</h2><p>오늘 볼 시험은 다음 등원일로 미뤄져요.</p></div>`;
    return bindTop();
  }
  const [history, words] = await Promise.all([
    api(`/exams?student_id=${s.id}`),
    sess && bk ? api(`/words?book_id=${bk.id}&start_day=${sess.start_day}&end_day=${sess.end_day}&round_number=${sess.round}`) : [],
  ]);
  if (!alive()) return;

  const rows = [];
  const add = (exam, kind, bookId, total, old) => rows.push({ exam, kind, cutoff: book(bookId)?.pass_cutoff ?? 0, total: old?.total ?? total ?? null, wrong: old ? old.total - old.score : null, passed: old ? old.passed : null, changed: false, custom: false });
  const retestExam = (x, id) => ({ start_day: x.start_day, end_day: x.end_day, round_number: x.round, exam_type: x.exam_type, original_exam_id: id });
  for (const x of r.retests) add(retestExam(x, x.id), x.overdue ? "밀린 재시험" : "재시험", x.book_id, x.total);
  for (const x of r.recorded) if (x.is_retest && x.original_exam_id) add(retestExam(x, x.original_exam_id), "재시험", x.book_id, x.total, x);
  const regular = (day, round, type, list) => {
    const old = r.recorded.find(x => !x.is_retest && x.book_id === bk.id && x.round === round && x.start_day === day && x.end_day === day && x.exam_type === type);
    if (!rows.some(w => !w.exam.original_exam_id && w.exam.start_day === day && w.exam.round_number === round && w.exam.exam_type === type))
      add({ start_day: day, end_day: day, round_number: round, exam_type: type }, type === "final_review" ? "최종복습" : "오늘 시험", bk.id, list.filter(w => w.day === day).length || null, old);
  };
  if (bk) {
    if (sess) for (let d = sess.start_day; d <= sess.end_day; d++) regular(d, sess.round, sess.type, words);
    for (const x of r.recorded) if (!x.is_retest && x.book_id === bk.id && x.start_day === x.end_day) regular(x.start_day, x.round, x.exam_type, []);
  }

  const at = shown.indexOf(r), order = [...shown.slice(at + 1), ...shown.slice(0, at)];
  const next = order.find(needsInput), prev = shown[at - 1];
  const cutoff = bk?.pass_cutoff;
  el.innerHTML = html`${title}
    <div class="bar"><p class="sub">${!bk ? "" : cutoff == null ? "통과 기준이 없는 책이라 하나라도 틀리면 재시험이에요. 판정을 눌러 바꿀 수 있어요." : html`<b>틀린 개수</b>를 누르거나 숫자 키로 넣으세요. ${cutoff}개까지 합격이에요.`}</p>
      <div class="row">${r.final_file_id && html`<a class="btn small" href="/api/files/${r.final_file_id}">최종시험지 파일</a>`}${bk && html`<button class="btn small" data-more>다른 범위 추가</button>`}</div></div>
    ${bk && html`<form class="card pad" data-extra hidden><div class="row"><label class="f">회독<input type="number" name="round" min="1" value="${sess?.round ?? s.last_round ?? 1}" required></label>
      <label class="f">시작 Day<input type="number" name="from" min="1" required></label><label class="f">끝 Day<input type="number" name="to" min="1" required></label><button class="btn primary" type="submit">추가</button></div><p class="err" role="alert"></p></form>`}
    <div class="card sheet" data-rows></div>
    ${chart(history)}
    <div class="foot"><button class="btn" data-prev ${prev ? "" : "disabled"}>이전 학생</button><button class="go" data-save>${next ? html`저장하고 다음 <span>${student(next.student_id).name}</span>` : "저장"}</button></div>`;
  bindTop();
  const box = $("[data-rows]", el);
  let active = Math.max(0, rows.findIndex(w => w.wrong == null));

  const set = (i, wrong) => {
    const w = rows[i];
    if (w.total && wrong > w.total) return toast(`${range(w.exam)}은 ${w.total}문항이에요.`);
    Object.assign(w, { wrong, passed: wrong == null ? null : wrong <= w.cutoff, changed: true });
    state.dirty = true;
  };
  const advance = i => { const n = rows.findIndex((w, k) => k > i && w.wrong == null); active = n < 0 ? i : n; draw(); follow(); };
  const follow = () => $(".q.active", box)?.scrollIntoView({ block: "nearest" });
  function draw(focus) {
    if (!rows.length) {
      box.innerHTML = html`<div class="empty"><h2>${bk ? "오늘 예정된 시험이 없어요" : "배정된 단어책이 없어요"}</h2><p>${bk ? "시험을 봤다면 '다른 범위 추가'로 Day를 넣어주세요." : "학생 정보에서 단어책을 골라주세요."}</p></div>`;
      return;
    }
    box.innerHTML = html`${rows.map((w, i) => {
      const small = w.cutoff <= 5, lim = n => !w.total || n <= w.total;
      const pass = small ? [...Array(w.cutoff + 1).keys()].filter(lim) : [], fail = small ? [1, 2, 3].map(n => w.cutoff + n).filter(lim) : [];
      const typed = w.custom || !small || (w.wrong != null && w.wrong > w.cutoff + 3);
      const btn = n => html`<button class="n" data-n="${n}" aria-pressed="${String(w.wrong === n)}">${n}</button>`;
      return html`<div class="q ${i === active ? "active" : ""}" data-i="${i}"><div><h3>${range(w.exam)}</h3><small class="${w.exam.original_exam_id ? "x" : ""}">${w.kind}${w.exam.round_number !== (sess?.round ?? w.exam.round_number) ? ` ${w.exam.round_number}회독` : ""}</small></div>
        <label class="tot"><input type="number" min="1" value="${w.total}" data-total aria-label="${range(w.exam)} 문항 수">문항</label>
        <div class="pick">${pass.length > 0 && html`<div class="z g">${pass.map(btn)}</div>`}<div class="z r">${fail.map(btn)}${typed
          ? html`<input type="number" min="0" data-typed value="${w.wrong}" aria-label="${range(w.exam)} 틀린 개수">` : html`<button class="n" data-dots aria-label="직접 입력">···</button>`}</div></div>
        <button class="verdict ${w.passed == null ? "" : w.passed ? "ok" : "no"}" data-flip ${w.wrong == null ? "disabled" : ""} title="눌러서 판정 바꾸기">${w.wrong == null ? "입력 전" : w.passed ? "합격" : "재시험"}</button></div>`;
    })}`;
    $$(".q", box).forEach(q => {
      const i = +q.dataset.i, w = rows[i];
      $$("[data-n]", q).forEach(b => b.onclick = () => { set(i, +b.dataset.n); w.custom = false; advance(i); });
      if ($("[data-dots]", q)) $("[data-dots]", q).onclick = () => { w.custom = true; active = i; draw("typed"); };
      if ($("[data-typed]", q)) $("[data-typed]", q).onchange = e => { set(i, int(e.target.value)); draw(); };
      $("[data-total]", q).onchange = e => { w.total = int(e.target.value); if (w.wrong != null) { w.changed = true; state.dirty = true; } draw(); };
      $("[data-flip]", q).onclick = () => { w.passed = !w.passed; w.changed = true; state.dirty = true; draw(); };
    });
    if (focus) $(`[data-i="${active}"] [data-typed]`, box)?.focus();
  }
  draw();

  let saving = false;
  async function save() {
    if (saving) return;
    document.activeElement?.matches?.("[data-typed], [data-total]") && document.activeElement.blur();  // 입력 중이던 값 반영
    const changed = rows.filter(w => w.changed && w.wrong != null);
    const bad = changed.find(w => !w.total || w.wrong > w.total);
    if (bad) return toast(`${range(bad.exam)}의 문항 수를 확인해주세요.`);
    if (!changed.length && !next) return toast("새로 입력한 점수가 없어요.");
    saving = true;
    try {
      if (changed.length) {
        await api("/exams", { method: "POST", json: { student_id: s.id, exam_date: state.day, exams: changed.map(w => ({ ...w.exam, total_questions: w.total, wrong: w.wrong, passed: w.passed })) } });
        toast(`${s.name} 점수를 저장했어요.`);
      }
      state.dirty = false;
      if (next) state.sel = next.student_id;
      await reload();
    } catch (e) { toast(e.message); } finally { saving = false; }
  }
  $("[data-save]", el).onclick = save;
  if (prev) $("[data-prev]", el).onclick = () => { if (canLeave()) { state.sel = prev.student_id; render(); } };
  if (bk) {
    const extra = $("[data-extra]", el);
    $("[data-more]", el).onclick = () => { extra.hidden = !extra.hidden; if (!extra.hidden) extra.from.focus(); };
    onSubmit(extra, async fd => {
      const from = int(fd.get("from")), to = int(fd.get("to")), round = int(fd.get("round"));
      if (to < from || to - from > 30) throw new Error("Day 범위를 다시 확인해주세요.");
      const list = await api(`/words?book_id=${bk.id}&start_day=${from}&end_day=${to}&round_number=${round}`);
      for (let d = from; d <= to; d++) regular(d, round, "regular", list);
      extra.hidden = true; active = Math.max(0, rows.findIndex(w => w.wrong == null)); draw();
    });
  }
  // 메뉴에 남은 포커스를 옮겨야 Enter가 저장으로 이어집니다.
  if (document.activeElement === document.body || document.activeElement.closest(".side")) el.focus({ preventScroll: true });
  onKey = e => {
    if (e.key === "Enter" && !e.target.closest("form") && (!e.target.closest("button, a") || e.target.matches(".n"))) { e.preventDefault(); save(); return; }
    if (e.target.matches("input, select, textarea") || !rows.length) return;
    if (/^\d$/.test(e.key)) { el.focus({ preventScroll: true }); rows[active].custom = false; set(active, +e.key); advance(active); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = Math.min(rows.length - 1, Math.max(0, active + (e.key === "ArrowDown" ? 1 : -1))); draw(); follow(); }
    else if (e.key === "Backspace" && rows[active].changed) { set(active, null); draw(); }
  };
}
/** 최근 정규 시험의 틀린 개수 */
function chart(history) {
  const list = history.filter(e => !e.is_retest && e.score != null && e.total).sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.start_day - b.start_day).slice(-10);
  if (list.length < 3) return "";
  const top = Math.max(4, ...list.map(e => e.total - e.score));
  return html`<section class="card hist"><header><h3>최근 시험에서 틀린 개수</h3><span class="sub">${list.length}번 중 ${list.filter(e => e.passed).length}번 합격</span></header>
    <div class="bars">${list.map(e => html`<div class="${e.passed ? "" : "f"}" title="${korDay(e.exam_date)} ${range(e)}, ${e.total}문항"><b>${e.total - e.score}</b><i style="height:${4 + (e.total - e.score) / top * 52}px"></i><span>${range(e)}</span></div>`)}</div></section>`;
}

// ---------- 학생 ----------
function viewStudents(el) {
  const chips = classChips(render);
  el.innerHTML = html`<div class="head"><h1>학생</h1><button class="btn primary" data-add>학생 추가</button></div>
    <div class="bar">${chips.markup}<div class="row"><label class="row sub"><input type="checkbox" data-in ${state.inactive ? "checked" : ""}> 쉬는 학생 보기</label>
      <input type="search" placeholder="이름 검색" aria-label="이름 검색" value="${state.q}" style="width:180px"></div></div><div class="card" data-list></div>`;
  chips.bind(el);
  $("[data-add]", el).onclick = () => studentForm();
  $("[data-in]", el).onchange = e => { state.inactive = e.target.checked; list(); };
  $("[type=search]", el).oninput = e => { state.q = e.target.value; list(); };
  function list() {
    const all = state.data.students, box = $("[data-list]", el);
    const shown = all.filter(s => (state.inactive || s.is_active) && (!state.cls || s.class_name === state.cls) && s.name.includes(state.q.trim()));
    if (!shown.length) {
      box.innerHTML = all.length ? html`<div class="empty"><h2>조건에 맞는 학생이 없어요</h2></div>`
        : html`<div class="empty"><h2>아직 등록한 학생이 없어요</h2><p>이름을 여러 줄로 붙여넣으면 한 번에 등록할 수 있어요.</p><button class="btn primary">학생 추가</button></div>`;
      if ($("button", box)) $("button", box).onclick = () => studentForm();
      return;
    }
    box.innerHTML = html`<table class="table"><thead><tr><th>학생</th><th>등원 요일</th><th>단어책</th><th>진도</th><th>남은 재시험</th></tr></thead><tbody>${shown.map(s => {
      const b = book(s.current_book_id);
      return html`<tr><td><button class="name" data-id="${s.id}">${s.name}</button> <span class="sub">${s.class_name}</span> ${!s.is_active && html`<span class="tag">쉬는 중</span>`}</td>
        <td>${s.attend_days ? [...s.attend_days].join(" ") : html`<span class="tag warn">미설정</span>`}</td><td>${b?.name ?? html`<span class="tag warn">미배정</span>`}</td>
        <td class="num">${s.last_day ? html`${s.last_round}회독 Day ${s.last_day}${b?.total_days && html`<div class="progress"><i style="width:${Math.min(100, s.last_day / b.total_days * 100)}%"></i></div>`}` : html`<span class="sub">기록 없음</span>`}</td>
        <td>${s.open_retests > 0 && html`<span class="tag bad">재시험 ${s.open_retests}건</span>`}</td></tr>`;
    })}</tbody></table>`;
    $$("[data-id]", box).forEach(b => b.onclick = () => attempt(() => studentPanel(+b.dataset.id)));
  }
  list();
}
async function studentPanel(id) {
  const s = student(id), b = book(s.current_book_id);
  const exams = await api(`/exams?student_id=${id}`);
  const regular = exams.filter(e => !e.is_retest), pass = regular.filter(e => e.passed).length;
  openPanel(s.name, html`<div class="stack"><p>${s.class_name || "반 없음"} · ${s.attend_days || "등원 요일 미설정"} · ${b?.name || "단어책 미배정"}
      ${s.plan_days_per_test && html`<br><span class="sub">${s.plan_start_date}부터 한 번에 Day ${s.plan_days_per_test}개씩</span>`}</p>
      <div class="row"><button class="btn" data-edit>정보·스케줄 수정</button>${s.open_retests > 0 && html`<a class="btn primary" target="_blank" href="/api/print?kind=retest&student_id=${id}">남은 재시험지 모두 인쇄 (${s.open_retests})</a>`}</div></div>
    <section class="stack"><div class="bar" style="margin:0"><h3>시험 기록</h3>${regular.length > 0 && html`<span class="sub num">첫 시험 합격률 ${Math.round(pass / regular.length * 100)}% (${pass}/${regular.length})</span>`}</div>
      ${exams.length ? examTable(exams.slice(0, 60), false) : html`<p class="sub">아직 시험 기록이 없어요.</p>`}</section>`);
  $("[data-edit]", panel).onclick = () => studentForm(s);
  bindDelete(panel, () => attempt(() => studentPanel(id)));
}
function studentForm(s) {
  const d = s ?? { class_name: state.cls, plan_days_per_test: 2, plan_start_day: 1, plan_start_round: 1, plan_start_date: state.data.today, teacher_id: state.me.user.id, current_book_id: state.data.books.length === 1 ? state.data.books[0].id : null };
  openPanel(s ? `${s.name} 수정` : "학생 추가", html`<form class="stack"><div class="grid">
    ${s ? html`<label class="f">이름<input name="name" value="${s.name}" maxlength="60" required></label>` : html`<label class="f wide">이름<textarea name="names" rows="4" placeholder="${"김하늘\n박서준"}" required></textarea><small>한 줄에 한 명씩. 아래 설정이 모두에게 똑같이 들어가요.</small></label>`}
    <label class="f">반<input name="class_name" value="${d.class_name}" list="cls"><datalist id="cls">${classes().map(c => html`<option value="${c}">`)}</datalist></label>
    <label class="f">담임<select name="teacher_id">${options(state.data.teachers, d.teacher_id, "없음")}</select></label>
    <label class="f ${s ? "" : "wide"}">단어책<select name="current_book_id">${options(state.data.books, d.current_book_id, "나중에 정하기")}</select></label>
    <fieldset class="wide"><legend>등원 요일</legend><div class="days">${[...WEEK].map(w => html`<label><input type="checkbox" name="days" value="${w}" ${d.attend_days?.includes(w) ? "checked" : ""}><span>${w}</span></label>`)}</div></fieldset></div>
    <h3>자동 스케줄</h3><div class="grid">
    <label class="f">한 번에 보는 Day 수<input type="number" name="plan_days_per_test" min="1" value="${d.plan_days_per_test}"></label>
    <label class="f">시작 날짜<input type="date" name="plan_start_date" value="${d.plan_start_date}"></label>
    <label class="f">시작 Day<input type="number" name="plan_start_day" min="1" value="${d.plan_start_day}"></label>
    <label class="f">시작 회독<input type="number" name="plan_start_round" min="1" value="${d.plan_start_round}"></label></div>
    <p class="hint">Day 10개를 끝낼 때마다 최종복습이 자동으로 들어가고, 결석하면 그만큼 뒤로 밀려요.${s && " 진도를 바꾸려면 시작 날짜를 오늘로, 시작 Day를 다음에 볼 Day로 고치세요."}</p>
    <p class="err" role="alert"></p><div class="actions">${s && html`<button class="btn danger" type="button" data-del>삭제</button><button class="btn" type="button" data-rest>${s.is_active ? "쉬는 학생으로" : "다시 등원"}</button>`}
    <button class="btn primary" type="submit">저장</button></div></form>`);
  onSubmit($("form", panel), async fd => {
    const json = { class_name: fd.get("class_name"), attend_days: fd.getAll("days").join(""), plan_start_date: fd.get("plan_start_date") || null };
    for (const k of ["teacher_id", "current_book_id", "plan_days_per_test", "plan_start_day", "plan_start_round"]) json[k] = int(fd.get(k));
    if (s) await api(`/students/${s.id}`, { method: "PATCH", json: { ...json, name: fd.get("name") } });
    else {
      json.names = fd.get("names").split("\n").map(x => x.trim()).filter(Boolean);
      if (!json.names.length) throw new Error("이름을 한 명 이상 넣어주세요.");
      await api("/students", { method: "POST", json });
    }
    closePanel(); toast(s ? "저장했어요." : `학생 ${json.names.length}명을 추가했어요.`); await reload();
  });
  if (!s) return;
  $("[data-rest]", panel).onclick = () => attempt(async () => { await api(`/students/${s.id}`, { method: "PATCH", json: { is_active: !s.is_active } }); closePanel(); await reload(); });
  $("[data-del]", panel).onclick = () => confirm(`${s.name} 학생과 시험·출석 기록을 모두 삭제할까요? 되돌릴 수 없어요.\n기록을 남기려면 '쉬는 학생으로'를 쓰세요.`) &&
    attempt(async () => { await api(`/students/${s.id}`, { method: "DELETE" }); closePanel(); toast("삭제했어요."); await reload(); });
}

// ---------- 단어책 ----------
function viewBooks(el) {
  const { books, files } = state.data;
  el.innerHTML = html`<div class="head"><h1>단어책</h1><div class="row"><a class="btn" href="/api/words/template">엑셀 양식 받기</a><button class="btn primary" data-add>단어책 추가</button></div></div>
    <div class="stack">${books.length ? books.map(b => html`<section class="card pad stack"><div class="bar" style="margin:0"><div><h2>${b.name}</h2>
      <p class="sub num">${b.publisher && `${b.publisher} · `}${b.words ? `단어 ${b.words.toLocaleString()}개` : "단어 없음"} · ${b.total_days ? `Day ${b.total_days}까지` : "총 Day 미설정"} · ${b.pass_cutoff == null ? "통과 기준 미설정" : `${b.pass_cutoff}개까지 틀려도 합격`}</p></div>
      <div class="row"><button class="btn small" data-edit="${b.id}">수정</button><button class="btn small" data-file="${b.id}">최종시험지 올리기</button><button class="btn small ${b.words ? "" : "primary"}" data-words="${b.id}">단어 엑셀 올리기</button></div></div>
      ${files.some(f => f.book_id === b.id) && html`<div class="row">${files.filter(f => f.book_id === b.id).map(f => html`<span class="tag"><a href="/api/files/${f.id}">최종 Day ${f.start_day}~${f.end_day} (${f.version})</a>
        <button class="btn danger small" style="min-height:26px;padding:0 8px" data-fdel="${f.id}">삭제</button></span>`)}</div>`}</section>`)
      : html`<label class="drop" data-drop><input type="file" accept=".xlsx" multiple><h2>단어책 엑셀을 올려주세요</h2>
        <p>여기를 눌러 파일을 고르거나, 파일을 끌어다 놓으세요. 여러 권을 한 번에 올려도 돼요.</p><span class="btn primary">엑셀 파일 고르기</span></label>
        <p class="sub" style="text-align:center">엑셀이 아직 없다면 <a href="/api/words/template">양식을 받아</a> 단어를 채운 뒤 올려주세요.</p>`}</div>`;
  $("[data-add]", el).onclick = () => newBookForm();
  const drop = $("[data-drop]", el);
  if (drop) {
    const input = $("input", drop), over = on => e => { e.preventDefault(); drop.classList.toggle("over", on); };
    input.onchange = () => { if (input.files.length) addBooks([...input.files]); input.value = ""; };
    drop.ondragover = over(true); drop.ondragleave = over(false);
    drop.ondrop = e => { over(false)(e); if (e.dataTransfer.files.length) addBooks([...e.dataTransfer.files]); };
  }
  $$("[data-edit]", el).forEach(b => b.onclick = () => bookForm(book(+b.dataset.edit)));
  $$("[data-words]", el).forEach(b => b.onclick = () => wordsForm(book(+b.dataset.words)));
  $$("[data-file]", el).forEach(b => b.onclick = () => fileForm(book(+b.dataset.file)));
  $$("[data-fdel]", el).forEach(b => b.onclick = () => confirm("이 시험지 파일을 삭제할까요?") && attempt(async () => { await api(`/files/${b.dataset.fdel}`, { method: "DELETE" }); await reload(); }));
}
const wordsDone = r => `'${r.sheet}' 시트에서 단어 ${r.added}개를 추가했어요.${r.skipped ? ` 이미 있던 ${r.skipped}개는 건너뛰었어요.` : ""}`;
const bookName = f => f.name.replace(/\.[^.]+$/, "").normalize("NFC").trim().slice(0, 60);
const addBooks = files => files.length > 1 ? bulkForm(files) : newBookForm(files);
// 여러 엑셀을 한 번에 올립니다. 파일 이름이 책 이름이 되고, 같은 이름의 책이 있으면 그 책에 단어를 더합니다.
function bulkForm(files) {
  const rows = files.filter(f => !f.name.startsWith("~$")).sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true })).map(f => {
    const name = bookName(f), old = state.data.books.find(b => b.name === name);
    return { f, name, ok: /\.xlsx$/i.test(f.name), text: !/\.xlsx$/i.test(f.name) ? ".xlsx 파일이 아니라 건너뛰어요" : old ? "이미 있는 책이라 새 단어만 더해요" : "새 책" };
  });
  const todo = rows.filter(r => r.ok);
  openPanel("단어책 한 번에 올리기", html`<div class="stack"><p class="sub">파일 이름이 책 이름이 돼요. 이름은 나중에 바꿀 수 있어요.</p><div data-rows></div>
    <div class="actions"><button class="btn primary" data-go ${todo.length ? "" : "disabled"}>${todo.length}권 올리기</button></div></div>`);
  const list = $("[data-rows]", panel), go = $("[data-go]", panel);
  const draw = () => list.innerHTML = html`<table class="table"><tbody>${rows.map(r => html`<tr><td><b>${r.name}</b><br><span class="${r.bad ? "err" : "sub"}">${r.text}</span></td></tr>`)}</tbody></table>`;
  draw();
  go.onclick = async () => {
    go.disabled = true;
    let done = 0;
    for (const [i, r] of todo.entries()) {
      go.textContent = `올리는 중 ${i + 1}/${todo.length}`;
      let made = null;
      try {
        const old = state.data.books.find(b => b.name === r.name);
        if (!old) made = (await api("/books", { method: "POST", json: { name: r.name } })).id;
        const form = new FormData();
        form.append("file", r.f);
        const res = await api(`/books/${old?.id ?? made}/words`, { method: "POST", form });
        r.text = `완료: 단어 ${res.added}개${res.skipped ? `, 이미 있던 ${res.skipped}개는 건너뜀` : ""}, Day ${res.last_day}까지`;
        done++;
      } catch (e) {
        if (made) await api(`/books/${made}`, { method: "DELETE" }).catch(() => {});
        r.bad = true; r.text = `실패: ${e.message}`;
      }
      draw();
    }
    await reload();
    toast(done === todo.length ? `${done}권을 모두 올렸어요.` : `${done}권을 올렸고, ${todo.length - done}권은 실패했어요.`);
    go.disabled = false; go.textContent = "닫기"; go.onclick = closePanel;
  };
}
// 엑셀과 책 이름을 한 번에 받아 책을 만듭니다.
function newBookForm(files) {
  openPanel("단어책 추가", html`<form class="stack"><label class="f">단어 엑셀 (.xlsx)<input type="file" name="file" accept=".xlsx" multiple><small>여러 파일을 함께 고르면 한 번에 만들어요. Day 수와 통과 기준은 엑셀에서 읽어와요. 엑셀은 나중에 올려도 돼요.</small></label>
    <label class="f">책 이름<input name="name" maxlength="60" required></label><label class="f">출판사 (선택)<input name="publisher"></label>
    <p class="hint">엑셀이 아직 없다면 <a href="/api/words/template">양식 받기</a></p><p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">단어책 만들기</button></div></form>`);
  const file = $("[name=file]", panel), name = $("[name=name]", panel);
  const fill = () => { if (file.files[0] && !name.value) name.value = bookName(file.files[0]); };
  file.onchange = () => file.files.length > 1 ? bulkForm([...file.files]) : fill();
  if (files) {
    const one = new DataTransfer();
    one.items.add(files[0]);
    file.files = one.files;
    fill();
  }
  onSubmit($("form", panel), async fd => {
    const { id } = await api("/books", { method: "POST", json: { name: fd.get("name"), publisher: fd.get("publisher").trim() || null } });
    let done = "단어책을 만들었어요.";
    if (fd.get("file")?.size) {
      const form = new FormData();
      form.append("file", fd.get("file"));
      try { done = wordsDone(await api(`/books/${id}/words`, { method: "POST", form })); }
      catch (e) { await api(`/books/${id}`, { method: "DELETE" }); throw e; } // 엑셀을 못 읽으면 빈 책을 남기지 않습니다.
    }
    closePanel(); toast(done); await reload();
  });
}
function bookForm(b) {
  openPanel("단어책 수정", html`<form class="stack"><div class="grid"><label class="f wide">책 이름<input name="name" maxlength="60" value="${b.name}" required></label>
    <label class="f wide">출판사 <input name="publisher" value="${b.publisher}"></label>
    <label class="f">총 Day 수<input type="number" name="total_days" min="1" value="${b.total_days}"><small>엑셀을 올리면 채워져요</small></label>
    <label class="f">틀려도 되는 개수<input type="number" name="pass_cutoff" min="0" value="${b.pass_cutoff}"><small>Day 하나 기준</small></label></div>
    <p class="err" role="alert"></p><div class="actions"><button type="button" class="btn danger" data-del>삭제</button><button class="btn primary" type="submit">저장</button></div></form>`);
  onSubmit($("form", panel), async fd => {
    const json = { name: fd.get("name"), publisher: fd.get("publisher").trim() || null, total_days: int(fd.get("total_days")), pass_cutoff: int(fd.get("pass_cutoff")) };
    await api(`/books/${b.id}`, { method: "PUT", json });
    await reload(); closePanel(); toast("저장했어요.");
  });
  $("[data-del]", panel).onclick = () => confirm(`'${b.name}' 책과 단어를 모두 삭제할까요?`) && attempt(async () => { await api(`/books/${b.id}`, { method: "DELETE" }); closePanel(); toast("삭제했어요."); await reload(); });
}
function wordsForm(b) {
  openPanel(`${b.name} 단어 올리기`, html`<form class="stack"><label class="f">엑셀 파일 (.xlsx)<input type="file" name="file" accept=".xlsx" required></label>
    <label class="f">시트 이름<input name="sheet_name" placeholder="비우면 '학원용' 또는 첫 시트"></label>
    <p class="hint">다시 올려도 이미 있는 단어는 중복되지 않아요. <a href="/api/words/template">양식 받기</a></p><p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">올리기</button></div></form>`);
  onSubmit($("form", panel), async form => {
    const r = await api(`/books/${b.id}/words`, { method: "POST", form });
    closePanel(); toast(wordsDone(r)); await reload();
  });
}
function fileForm(b) {
  openPanel(`${b.name} 최종시험지`, html`<form class="stack"><p class="sub">한글·PDF 파일을 올려두면 최종복습 날 '오늘' 화면에 바로 나와요. 범위는 1~10, 11~20처럼 맞춰주세요.</p><div class="grid">
    <label class="f">시작 Day<input type="number" name="start_day" min="1" required></label><label class="f">끝 Day<input type="number" name="end_day" min="1" required></label>
    <label class="f">버전<input name="version" value="A" maxlength="20"></label><label class="f wide">파일 (10MB까지)<input type="file" name="file" required></label></div>
    <p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">올리기</button></div></form>`);
  onSubmit($("form", panel), async form => { form.append("book_id", b.id); await api("/files", { method: "POST", form }); closePanel(); toast("시험지를 올렸어요."); await reload(); });
}

// ---------- 기록 ----------
function examTable(exams, names) {
  return html`<table class="table"><tbody>${exams.map(e => html`<tr><td>${names ? html`<b>${student(e.student_id)?.name}</b>` : html`<span class="num">${korDay(e.exam_date)}</span>`}</td>
    <td>${range(e)} <span class="sub">${e.round}회독</span> ${e.is_retest ? html`<span class="tag">재시험</span>` : e.exam_type === "final_review" && html`<span class="tag warn">최종복습</span>`}</td>
    <td class="num">${e.score ?? "-"}/${e.total ?? "-"} <span class="tag ${e.passed ? "ok" : "bad"}">${e.passed ? "합격" : "불합격"}</span></td>
    <td class="end"><button class="btn small danger" data-edel="${e.id}">삭제</button></td></tr>`)}</tbody></table>`;
}
function bindDelete(el, after) {
  $$("[data-edel]", el).forEach(b => b.onclick = () => confirm("이 시험 기록을 삭제할까요?") && attempt(async () => { await api(`/exams/${b.dataset.edel}`, { method: "DELETE" }); await reload(); after?.(); }));
}
async function viewRecords(el, alive) {
  const first = state.month + "-01", next = addDays(first, 32).slice(0, 7), last = addDays(next + "-01", -1);
  const exams = await api(`/exams?start=${first}&end=${last}`);
  if (!alive()) return;
  if (!state.pick?.startsWith(state.month)) state.pick = null;
  const chips = classChips(render), byDay = {};
  for (const e of exams) if (!state.cls || student(e.student_id)?.class_name === state.cls) (byDay[e.exam_date] ??= []).push(e);
  const all = Object.values(byDay).flat(), pass = all.filter(e => e.passed).length, cells = [];
  for (let i = 0; i < WEEK.indexOf(weekday(first)); i++) cells.push(html`<span></span>`);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const list = byDay[d] ?? [], ok = list.filter(e => e.passed).length;
    cells.push(list.length ? html`<button data-d="${d}" aria-pressed="${String(state.pick === d)}"><b>${+d.slice(8)}</b><span class="p">합격 ${ok}</span>${list.length > ok && html`<span class="x">불합격 ${list.length - ok}</span>`}</button>` : html`<span class="sub">${+d.slice(8)}</span>`);
  }
  while (cells.length % 7) cells.push(html`<span></span>`);
  el.innerHTML = html`<div class="head"><div class="row"><button class="btn small" data-m="-1" aria-label="이전 달">‹</button><h1>${+state.month.slice(0, 4)}년 ${+state.month.slice(5)}월</h1><button class="btn small" data-m="1" aria-label="다음 달">›</button></div></div>
    <div class="bar">${chips.markup}<p class="sub num">${all.length ? `시험 ${all.length}건 · 합격 ${pass} · 불합격 ${all.length - pass}` : "이 달에는 시험 기록이 없어요"}</p></div>
    <div class="stack"><div class="card cal">${[...WEEK].map(w => html`<span class="dow">${w}</span>`)}${cells}</div>
    ${state.pick && byDay[state.pick] && html`<section class="card"><div class="pad"><h2>${korDay(state.pick)}</h2></div>${examTable(byDay[state.pick], true)}</section>`}</div>`;
  chips.bind(el); bindDelete(el);
  $$("[data-m]", el).forEach(b => b.onclick = () => { state.month = b.dataset.m === "1" ? next : addDays(first, -1).slice(0, 7); render(); });
  $$("[data-d]", el).forEach(b => b.onclick = () => { state.pick = b.dataset.d; render(); });
}

// ---------- 설정 ----------
function viewSettings(el) {
  const demo = state.me.demo, me = state.me.user;
  el.innerHTML = html`<div class="head"><h1>설정</h1><button class="btn" data-out>로그아웃</button></div><div class="stack">
    <section class="card"><div class="pad bar" style="margin:0"><h2>선생님</h2>${!demo && html`<button class="btn small" data-add>선생님 추가</button>`}</div>
      <table class="table"><tbody>${state.data.teachers.map(t => html`<tr><td><b>${t.name}</b> <span class="sub">${t.username}</span></td><td class="end">${t.id === me.id ? html`<span class="tag ok">나</span>` : !demo && html`<button class="btn small danger" data-del="${t.id}">삭제</button>`}</td></tr>`)}</tbody></table></section>
    ${!demo && html`<section class="card pad"><form class="stack" style="max-width:360px"><h2>비밀번호 바꾸기</h2><label class="f">현재 비밀번호<input type="password" name="current_password" autocomplete="current-password" required></label>
      <label class="f">새 비밀번호<input type="password" name="new_password" autocomplete="new-password" minlength="8" required><small>8자 이상. 다른 기기에서는 로그아웃돼요.</small></label><p class="err" role="alert"></p><div><button class="btn" type="submit">바꾸기</button></div></form></section>`}</div>`;
  $("[data-out]", el).onclick = logout;
  if (demo) return;
  onSubmit($("form", el), async fd => { await api("/password", { method: "POST", json: Object.fromEntries(fd) }); $("form", el).reset(); toast("비밀번호를 바꿨어요."); });
  $$("[data-del]", el).forEach(b => b.onclick = () => confirm("이 선생님 계정을 삭제할까요? 담당 학생은 담임 없음으로 바뀌어요.") && attempt(async () => { await api(`/teachers/${b.dataset.del}`, { method: "DELETE" }); await reload(); }));
  $("[data-add]", el).onclick = () => {
    openPanel("선생님 추가", html`<form class="stack"><label class="f">이름<input name="name" required></label><label class="f">아이디<input name="username" autocomplete="off" required></label>
      <label class="f">비밀번호<input type="password" name="password" autocomplete="new-password" minlength="8" required><small>8자 이상</small></label><p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">추가</button></div></form>`);
    onSubmit($("form", panel), async fd => { await api("/teachers", { method: "POST", json: Object.fromEntries(fd) }); closePanel(); toast("선생님을 추가했어요."); await reload(); });
  };
}

start();
