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

const state = { me: null, data: null, day: null, cls: "", q: "", inactive: false, month: null, pick: null };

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
  $("#app").innerHTML = html`<div class="shell"><nav class="side" aria-label="메뉴"><div class="brand">단어시험 관리</div>
    ${Object.entries(PAGES).map(([k, [label]]) => html`<a href="#${k}">${label}</a>`)}
    <div class="who"><span>${state.me.user.name}</span><button data-logout>로그아웃</button></div></nav>
    <main>${state.me.demo && html`<div class="demo">예시 데이터로 보는 데모예요. 바꾼 내용은 매일 초기화됩니다. 실제 학생 정보는 넣지 마세요.</div>`}<div id="view"></div></main></div>`;
  $("[data-logout]").onclick = logout;
  await render();
}
const logout = () => attempt(async () => { await api("/logout", { method: "POST" }); state.day = null; await start(); });
let renderToken = 0;
async function render() {
  const token = ++renderToken, key = page();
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
    [books.some(b => b.words), "단어책 등록", "책을 만들고 단어 엑셀을 올리면 문항 수와 통과 기준이 채워져요.", "books"],
    [students.length > 0, "학생 추가", "이름을 여러 줄로 넣으면 한 반을 한 번에 등록할 수 있어요.", "students"],
    [students.some(s => s.plan_start_date && s.plan_days_per_test && s.attend_days), "스케줄 설정", "등원 요일과 한 번에 볼 Day 수를 정하면 시험 범위가 자동으로 계산돼요.", "students"],
  ];
}
async function viewToday(el, alive) {
  const steps = setupSteps();
  if (!state.data.students.length || !state.data.books.length) {
    const next = steps.findIndex(s => !s[0]);
    el.innerHTML = html`<div class="head"><h1>시작하기</h1></div><div class="card"><div class="pad"><h2>세 단계만 하면 매일 시험 범위가 나와요</h2></div>
      <ol class="steps">${steps.map(([done, t, d, to], i) => html`<li class="${done ? "done" : ""}"><b class="n">${done ? "✓" : i + 1}</b><div><h3>${t}</h3><p class="sub">${d}</p></div>
      ${!done && html`<a class="btn ${i === next ? "primary" : ""}" href="#${to}">${t}</a>`}</li>`)}</ol></div>`;
    return;
  }
  const { rows } = await api(`/day?on=${state.day}`);
  if (!alive()) return;
  const chips = classChips(render);
  const shown = rows.filter(r => !state.cls || student(r.student_id)?.class_name === state.cls);
  const here = shown.filter(r => r.present), todo = here.filter(r => r.session);
  const done = todo.filter(r => isDone(r)).length;
  const retests = here.reduce((n, r) => n + r.retests.length, 0);
  const q = `on=${state.day}${state.cls ? `&class_name=${encodeURIComponent(state.cls)}` : ""}`;
  el.innerHTML = html`<div class="head"><div class="row"><button class="btn small" data-move="-1" aria-label="이전 날">‹</button>
      <h1>${korDay(state.day)}</h1><button class="btn small" data-move="1" aria-label="다음 날">›</button>
      ${state.day !== state.data.today && html`<button class="btn small" data-today>오늘로</button>`}</div>
    <div class="row">${here.some(r => r.session) && html`<a class="btn" target="_blank" href="/api/print?kind=test&${q}">시험지 인쇄</a>`}
      ${retests > 0 && html`<a class="btn primary" target="_blank" href="/api/print?kind=retest&${q}">재시험지 인쇄 (${retests})</a>`}</div></div>
    <div class="bar">${chips.markup}<p class="sub num">등원 ${here.length}명${shown.length > here.length ? `, 결석 ${shown.length - here.length}명` : ""} · 점수 입력 ${done}/${todo.length} · 재시험 ${retests}건</p></div>
    <div class="card">${shown.length ? html`<table class="table"><thead><tr><th>학생</th><th>출석</th><th>시험 범위</th><th>재시험</th><th></th></tr></thead><tbody>${shown.map(todayRow)}</tbody></table>`
      : html`<div class="empty"><h2>이날 등원하는 학생이 없어요</h2><p>학생의 등원 요일을 정하면 여기에 나타나요.</p><a class="btn" href="#students">학생 보기</a></div>`}</div>`;
  chips.bind(el);
  $$("[data-move]", el).forEach(b => b.onclick = () => { state.day = addDays(state.day, +b.dataset.move); render(); });
  if ($("[data-today]", el)) $("[data-today]", el).onclick = () => { state.day = state.data.today; render(); };
  $$("[data-att]", el).forEach(b => b.onclick = () => attempt(async () => {
    b.disabled = true;
    try { await api("/attendance", { method: "POST", json: { student_id: +b.dataset.att, date: state.day, present: b.getAttribute("aria-pressed") !== "true" } }); }
    finally { b.disabled = false; }
    await render();
  }));
  $$("[data-score]", el).forEach(b => b.onclick = () => attempt(() => scorePanel(rows.find(r => r.student_id === +b.dataset.score))));
  $$("[data-student]", el).forEach(b => b.onclick = () => attempt(() => studentPanel(+b.dataset.student)));
}
function sessionRecords(r) {
  const s = r.session;
  return s ? r.recorded.filter(e => !e.is_retest && e.exam_type === s.type && e.round === s.round && e.start_day >= s.start_day && e.end_day <= s.end_day) : [];
}
const isDone = r => new Set(sessionRecords(r).map(e => e.start_day)).size === r.session.end_day - r.session.start_day + 1;
function todayRow(r) {
  const s = student(r.student_id); if (!s) return "";
  const e = r.session, recs = r.recorded.filter(x => !x.is_retest), again = r.recorded.filter(x => x.is_retest), failed = recs.filter(x => !x.passed).length;
  return html`<tr class="day ${r.present ? "" : "absent"}"><td><button class="name" data-student="${s.id}">${s.name}</button> <span class="sub">${s.class_name}</span></td>
    <td><button class="switch" data-att="${s.id}" aria-pressed="${String(r.present)}" aria-label="${s.name} 출석">${r.present ? "출석" : "결석"}</button></td>
    <td class="range">${e ? html`<span class="name">${range(e)}</span> <span class="sub">${e.round}회독</span> ${e.type === "final_review" && html`<span class="tag warn">최종복습</span>`}
        ${r.final_file_id && html`<a href="/api/files/${r.final_file_id}">시험지 파일</a>`}`
      : r.present ? html`<span class="sub">${s.plan_start_date ? "예정된 시험 없음" : "스케줄 미설정"}</span>` : html`<span class="sub">다음 등원일로 미뤄져요</span>`}
      ${recs.length > 0 && (failed ? html`<span class="tag bad">불합격 ${failed}</span>` : html`<span class="tag ok">모두 합격</span>`)}</td>
    <td class="re">${r.retests.map(x => html`<span class="tag bad">${range(x)}${x.overdue ? " · 밀림" : ""}</span>`)}${again.map(x => html`<span class="tag ${x.passed ? "ok" : "bad"}">${range(x)} 재시험 ${x.passed ? "합격" : "불합격"}</span>`)}</td>
    <td class="end">${r.present && html`<button class="btn small ${e && !isDone(r) ? "primary" : ""}" data-score="${s.id}">${recs.length ? "점수 수정" : "점수 입력"}</button>`}</td></tr>`;
}

// ---------- 점수 입력 ----------
async function scorePanel(r) {
  const s = student(r.student_id), sess = r.session, bk = book(s.current_book_id);
  const token = openPanel(`${s.name} 점수 입력`, html`<form class="stack">
    ${r.retests.length > 0 && html`<section><h3>재시험</h3><table class="score"><thead>${scoreHead}</thead><tbody data-re></tbody></table></section>`}
    <section class="stack"><h3>${sess?.type === "final_review" ? "최종복습" : "정규 시험"}${bk && html` <span class="sub">${bk.name}</span>`}</h3>
      ${bk ? html`<div class="row"><label class="f" style="width:80px">회독<input type="number" name="round" min="1" value="${sess?.round ?? s.last_round ?? 1}"></label>
        <label class="f" style="width:96px">시작 Day<input type="number" name="from" min="1" value="${sess?.start_day}"></label>
        <label class="f" style="width:96px">끝 Day<input type="number" name="to" min="1" value="${sess?.end_day}"></label></div>
        <p class="hint" data-hint></p><table class="score"><thead>${scoreHead}</thead><tbody data-reg></tbody></table>` : html`<p class="sub">배정된 단어책이 없어요. 학생 정보에서 단어책을 먼저 골라주세요.</p>`}</section>
    <p class="hint">판정은 통과 기준으로 자동으로 정해지고, 눌러서 바꿀 수 있어요. 틀린 개수를 비운 줄은 저장하지 않아요.</p>
    <p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">저장</button></div></form>`);
  const form = $("form", panel);

  function addRow(tbody, e, total, wrong, passed, cutoff) {
    const tr = document.createElement("tr");
    tr.exam = e;
    tr.innerHTML = html`<td><b>${range(e)}</b></td><td><input type="number" min="1" value="${total}" aria-label="${range(e)} 문항 수"></td>
      <td><input type="number" min="0" value="${wrong}" aria-label="${range(e)} 틀린 개수"></td><td><button type="button" class="verdict"></button></td>`;
    const [t, w] = $$("input", tr), v = $(".verdict", tr);
    const set = ok => { ok == null ? v.removeAttribute("aria-pressed") : v.setAttribute("aria-pressed", ok); v.textContent = ok == null ? "-" : ok ? "합격" : "재시험"; };
    set(passed);
    w.oninput = () => { set(w.value === "" ? null : +w.value <= (cutoff ?? 0)); };
    v.onclick = () => set(v.getAttribute("aria-pressed") !== "true");
    tr.read = () => t.value === "" ? null : w.value === "" ? "missing" : { ...e, total_questions: +t.value, wrong: +w.value, passed: v.getAttribute("aria-pressed") === "true" };
    tbody.append(tr);
  }
  for (const x of r.retests) addRow($("[data-re]", panel), { start_day: x.start_day, end_day: x.end_day, round_number: x.round, original_exam_id: x.id, exam_type: x.exam_type }, x.total, "", null, book(x.book_id)?.pass_cutoff);

  let build = 0;
  async function buildRegular() {
    const mine = ++build, from = int(form.from.value), to = int(form.to.value), round = int(form.round.value) || 1;
    const body = $("[data-reg]", panel), hint = $("[data-hint]", panel);
    if (!from || !to || to < from || to - from > 60) { body.innerHTML = ""; hint.textContent = "시험 본 Day 범위를 넣어주세요."; return; }
    const words = await api(`/words?book_id=${bk.id}&start_day=${from}&end_day=${to}&round_number=${round}`);
    if (mine !== build || token !== panelToken) return;
    body.innerHTML = "";
    const type = sess && sess.type === "final_review" && from >= sess.start_day && to <= sess.end_day && round === sess.round ? "final_review" : "regular";
    for (let d = from; d <= to; d++) {
      const old = r.recorded.find(x => !x.is_retest && x.round === round && x.start_day === d && x.end_day === d && x.exam_type === type);
      addRow(body, { start_day: d, end_day: d, round_number: round, exam_type: type }, old?.total ?? (words.filter(w => w.day === d).length || ""), old ? old.total - old.score : "", old?.passed, bk.pass_cutoff);
    }
    hint.textContent = !words.length ? "이 범위에 등록된 단어가 없어요. 문항 수를 직접 넣어주세요." : bk.pass_cutoff == null ? "통과 기준이 없는 책이라 하나라도 틀리면 재시험이 돼요. 판정을 눌러 바꿀 수 있어요." : `${bk.pass_cutoff}개까지 틀려도 합격이에요.`;
  }
  if (bk) { for (const n of ["round", "from", "to"]) form[n].oninput = () => attempt(buildRegular); await buildRegular(); }
  $("[data-re] td:nth-child(3) input, [data-reg] td:nth-child(3) input", panel)?.focus();
  onSubmit(form, async () => {
    // 새로 입력하지 않은 재시험 줄은 건너뛰고, 정규 시험은 틀린 개수가 빈 줄이 있으면 알려줍니다.
    const values = $$("tbody tr", form).map(tr => tr.read()).filter(Boolean);
    const exams = values.filter(v => v !== "missing");
    if (!exams.length) throw new Error("틀린 개수를 입력해주세요. 모두 맞았으면 0을 넣으면 돼요.");
    await api("/exams", { method: "POST", json: { student_id: s.id, exam_date: state.day, exams } });
    const left = values.length - exams.length;
    closePanel(); toast(`${s.name} 점수를 저장했어요.${left ? ` 틀린 개수가 빈 ${left}줄은 저장하지 않았어요.` : ""}`); await reload();
  });
}
const scoreHead = html`<tr><th>범위</th><th>문항 수</th><th>틀린 개수</th><th>판정</th></tr>`;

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
      return html`<tr><td class="full"><button class="name" data-id="${s.id}">${s.name}</button> <span class="sub">${s.class_name}</span> ${!s.is_active && html`<span class="tag">쉬는 중</span>`}</td>
        <td data-l="등원">${s.attend_days ? [...s.attend_days].join(" ") : html`<span class="tag warn">미설정</span>`}</td><td>${b?.name ?? html`<span class="tag warn">미배정</span>`}</td>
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
      : html`<div class="card empty"><h2>등록한 단어책이 없어요</h2><p>책을 만든 다음 단어 엑셀을 올려주세요. 양식은 위에서 받을 수 있어요.</p></div>`}</div>`;
  $("[data-add]", el).onclick = () => bookForm();
  $$("[data-edit]", el).forEach(b => b.onclick = () => bookForm(book(+b.dataset.edit)));
  $$("[data-words]", el).forEach(b => b.onclick = () => wordsForm(book(+b.dataset.words)));
  $$("[data-file]", el).forEach(b => b.onclick = () => fileForm(book(+b.dataset.file)));
  $$("[data-fdel]", el).forEach(b => b.onclick = () => confirm("이 시험지 파일을 삭제할까요?") && attempt(async () => { await api(`/files/${b.dataset.fdel}`, { method: "DELETE" }); await reload(); }));
}
function bookForm(b) {
  openPanel(b ? "단어책 수정" : "단어책 추가", html`<form class="stack"><div class="grid"><label class="f wide">책 이름<input name="name" maxlength="60" value="${b?.name}" required></label>
    <label class="f wide">출판사 <input name="publisher" value="${b?.publisher}"></label>
    <label class="f">총 Day 수<input type="number" name="total_days" min="1" value="${b?.total_days}"><small>엑셀을 올리면 채워져요</small></label>
    <label class="f">틀려도 되는 개수<input type="number" name="pass_cutoff" min="0" value="${b?.pass_cutoff}"><small>Day 하나 기준</small></label></div>
    <p class="err" role="alert"></p><div class="actions">${b && html`<button type="button" class="btn danger" data-del>삭제</button>`}<button class="btn primary" type="submit">저장</button></div></form>`);
  onSubmit($("form", panel), async fd => {
    const json = { name: fd.get("name"), publisher: fd.get("publisher").trim() || null, total_days: int(fd.get("total_days")), pass_cutoff: int(fd.get("pass_cutoff")) };
    const res = await api(b ? `/books/${b.id}` : "/books", { method: b ? "PUT" : "POST", json });
    await reload();
    if (b) { closePanel(); toast("저장했어요."); } else wordsForm(book(res.id));
  });
  if (b) $("[data-del]", panel).onclick = () => confirm(`'${b.name}' 책과 단어를 모두 삭제할까요?`) && attempt(async () => { await api(`/books/${b.id}`, { method: "DELETE" }); closePanel(); toast("삭제했어요."); await reload(); });
}
function wordsForm(b) {
  openPanel(`${b.name} 단어 올리기`, html`<form class="stack"><label class="f">엑셀 파일 (.xlsx)<input type="file" name="file" accept=".xlsx" required></label>
    <label class="f">시트 이름<input name="sheet_name" placeholder="비우면 '학원용' 또는 첫 시트"></label>
    <p class="hint">다시 올려도 이미 있는 단어는 중복되지 않아요. <a href="/api/words/template">양식 받기</a></p><p class="err" role="alert"></p><div class="actions"><button class="btn primary" type="submit">올리기</button></div></form>`);
  onSubmit($("form", panel), async form => {
    const r = await api(`/books/${b.id}/words`, { method: "POST", form });
    closePanel(); toast(`'${r.sheet}' 시트에서 단어 ${r.added}개를 추가했어요.${r.skipped ? ` 이미 있던 ${r.skipped}개는 건너뛰었어요.` : ""}`); await reload();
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
