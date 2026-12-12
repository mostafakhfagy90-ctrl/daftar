let currentBook = "in";
const data = { in: [], out: [] };
let db;
let currentView = "in";
let cashRows = [];
let closing = { key: "closing", treasury: 0, balance: 0, prev: 0 };
let restoring = false;
let restoreIdMap = null;
let dailyDays = [];
let dailyViewId = null;
let lines = [];
let assigns = [];
let dailyRule = { key: "dailyRule", min: 5, unit: 5, first: 650, step: 500 };
let lineDefaults = { key: "lineDefaults", target: 180000, days: 3 };
let treasury = { key: "treasury", d: {} };
const TREASURY_DENOMS = [200, 100, 50, 20, 10, 5];
const DEFAULT_CASH_ROWS = ["اخضر", "لبني", "هواوي", "S", "O", "R", "D", "ابوصغير", "ابوامر", "احمر", "K", "F.V/K.V", "", ""];

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("daftar-db", 4);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      const tx = e.target.transaction;
      if (!database.objectStoreNames.contains("people")) {
        database.createObjectStore("people", { keyPath: "id", autoIncrement: true });
      }
      let cashIsNew = false;
      if (!database.objectStoreNames.contains("cash")) {
        cashIsNew = true;
        const cs = database.createObjectStore("cash", { keyPath: "id", autoIncrement: true });
        DEFAULT_CASH_ROWS.forEach((name, i) => cs.add({ n1: name, n2: name, c1: null, c2: null, order: i }));
      }
      if (!database.objectStoreNames.contains("settings")) {
        database.createObjectStore("settings", { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains("daily")) {
        database.createObjectStore("daily", { keyPath: "id", autoIncrement: true });
      }
      if (!database.objectStoreNames.contains("lines")) {
        database.createObjectStore("lines", { keyPath: "n" });
      }
      if (!database.objectStoreNames.contains("assigns")) {
        database.createObjectStore("assigns", { keyPath: "id", autoIncrement: true });
      }
      if (!cashIsNew) {
        tx.objectStore("cash").openCursor().onsuccess = (ev) => {
          const cur = ev.target.result;
          if (cur) {
            const v = cur.value;
            if (v.n1 === undefined) {
              v.n1 = v.name || "";
              v.n2 = v.name || "";
              cur.update(v);
            }
            cur.continue();
          }
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function loadAll() {
  return new Promise((resolve, reject) => {
    const req = db.transaction("people").objectStore("people").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function savePerson(person) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("people", "readwrite");
    const req = tx.objectStore("people").put(person);
    req.onsuccess = () => { person.id = req.result; };
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
  });
}

function deletePerson(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("people", "readwrite");
    tx.objectStore("people").delete(id);
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
  });
}

const thead = document.querySelector("#ledger thead");
const tbody = document.querySelector("#ledger tbody");
const searchBox = document.getElementById("search");
const totalLabel = document.getElementById("total-label");
const totalValue = document.getElementById("total-value");
const tabIn = document.getElementById("tab-in");
const tabOut = document.getElementById("tab-out");

const dialog = document.getElementById("add-dialog");
const form = document.getElementById("add-form");
const dialogTitle = document.getElementById("dialog-title");
const nameInput = document.getElementById("f-name");
const amountInput = document.getElementById("f-amount");
const namesList = document.getElementById("names-list");

const editDialog = document.getElementById("edit-dialog");
const editForm = document.getElementById("edit-form");
const editName = document.getElementById("edit-name");
const editAmount = document.getElementById("edit-amount");
let editing = null;

function esc(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function sum(list) {
  return list.reduce((a, b) => a + b, 0);
}

function money(n) {
  return n.toLocaleString("en-US");
}

function render() {
  const book = data[currentBook];
  const word = searchBox.value.trim();
  const rows = book.filter(p => p.name.includes(word));
  const maxOps = Math.max(1, ...book.map(p => p.ops.length));

  let head = "<tr><th>الاسم</th>";
  for (let i = 0; i < maxOps; i++) {
    head += "<th>عملية " + (i + 1) + "</th>";
  }
  head += "<th>المجموع</th></tr>";
  thead.innerHTML = head;

  let body = "";
  for (const p of rows) {
    body += '<tr><td class="person" data-id="' + p.id + '">' + esc(p.name) + "</td>";
    for (let i = 0; i < maxOps; i++) {
      body += p.ops[i] !== undefined
        ? '<td class="op" data-id="' + p.id + '" data-i="' + i + '">' + money(p.ops[i]) + "</td>"
        : "<td>—</td>";
    }
    body += "<td><strong>" + money(sum(p.ops)) + "</strong></td></tr>";
  }
  tbody.innerHTML = body;

  const total = book.reduce((t, p) => t + sum(p.ops), 0);
  totalLabel.textContent = currentBook === "in" ? "إجمالي الداخل" : "إجمالي الخارج";
  totalValue.textContent = money(total) + " جنيه";
}

function switchBook(name) {
  showView(name);
}

async function addOperation(name, amount) {
  const book = data[currentBook];
  let person = book.find(p => p.name === name);
  const isNew = !person;
  if (isNew) {
    person = { book: currentBook, name: name, ops: [] };
    book.push(person);
  }
  person.ops.push(amount);
  try {
    await savePerson(person);
  } catch (e) {
    person.ops.pop();
    if (isNew) book.pop();
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  render();
}

const heardText = document.getElementById("heard-text");

function openAddDialog(name, amount, heard) {
  dialogTitle.textContent = currentBook === "in" ? "عملية جديدة في الداخل" : "عملية جديدة في الخارج";
  form.reset();
  namesList.innerHTML = data[currentBook].map(p => '<option value="' + esc(p.name) + '">').join("");
  heardText.textContent = heard ? "سمعتك بتقول: " + heard : "";
  heardText.hidden = !heard;
  nameInput.value = name || "";
  amountInput.value = amount ? amount : "";
  dialog.showModal();
  if (name) amountInput.focus(); else nameInput.focus();
}

document.getElementById("btn-add").addEventListener("click", () => openAddDialog("", "", ""));

document.getElementById("btn-cancel").addEventListener("click", () => dialog.close());

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = nameInput.value.trim().replace(/\s+/g, " ")
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  const amount = Number(amountInput.value);
  if (!name || !(amount > 0)) return;
  await addOperation(name, amount);
  dialog.close();
});

tbody.addEventListener("click", (e) => {
  const cell = e.target.closest("td.op");
  if (!cell) return;
  const person = data[currentBook].find(p => p.id === Number(cell.dataset.id));
  if (!person) return;
  const index = Number(cell.dataset.i);
  editing = { person: person, index: index };
  editName.textContent = person.name + " - عملية " + (index + 1);
  editAmount.value = person.ops[index];
  editDialog.showModal();
});

document.getElementById("edit-cancel").addEventListener("click", () => editDialog.close());

editForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const amount = Number(editAmount.value);
  if (!editing || !(amount > 0)) return;
  const person = editing.person;
  const index = editing.index;
  const old = person.ops[index];
  person.ops[index] = amount;
  try {
    await savePerson(person);
  } catch (err) {
    person.ops[index] = old;
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  editDialog.close();
  render();
});

document.getElementById("edit-delete").addEventListener("click", async () => {
  if (!editing) return;
  if (!confirm("تحذف العملية دي؟")) return;
  const person = editing.person;
  const index = editing.index;
  const removed = person.ops.splice(index, 1)[0];
  try {
    if (person.ops.length === 0) {
      await deletePerson(person.id);
      const book = data[currentBook];
      book.splice(book.indexOf(person), 1);
    } else {
      await savePerson(person);
    }
  } catch (err) {
    person.ops.splice(index, 0, removed);
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  editDialog.close();
  render();
});

function getDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ===== التصدير: نسخة من كل تاب لوحدها أو الكل (إكسيل / PDF) =====
const VIEW_TITLES = { in: "الداخل", out: "الخارج", cash: "الكاش", daily: "اليومية", lines: "الخطوط", treasury: "الخزنة", closing: "التقفيل" };
const ALL_VIEWS = ["in", "out", "cash", "daily", "lines", "treasury", "closing"];

function closingFigures() {
  const cash = cashTotal();
  const out = ledgerTotal("out");
  const inn = ledgerTotal("in");
  const total4 = round2(closing.treasury + cash + out + closing.balance);
  const diff = round2(total4 - inn);
  return { cash: cash, out: out, inn: inn, total4: total4, diff: diff };
}

function closingYomia() {
  const f = closingFigures();
  const prev = Number(closing.prev) || 0;
  const yom = round2(f.diff - prev);
  const day = (typeof currentDay === "function") ? currentDay() : null;
  const daily = day ? dailyTotals(day).grand : 0;
  const delta = round2(yom - daily);
  const verdict = delta === 0 ? "اليومية مظبوطة" : (delta > 0 ? "زيادة بمبلغ" : "نقص بمبلغ");
  return { f: f, prev: prev, yom: yom, daily: daily, delta: delta, verdict: verdict };
}

function treasuryAmt(d) {
  return Number(treasury.d && treasury.d[d]) || 0;
}

function treasuryTotal() {
  return round2(TREASURY_DENOMS.reduce((t, d) => t + treasuryAmt(d), 0));
}

function signedMoney(n) {
  return (n < 0 ? "−" : "") + money(Math.abs(n));
}

function diffLabel(diff) {
  return diff > 0 ? "زيادة" : (diff < 0 ? "عجز" : "متطابق");
}

function lineStatusText(a) {
  if (a.status === "closed") return "مقفولة";
  const p = planInfo(a, currentDay().id);
  if (p.status === "done") return "مكتمل";
  if (p.status === "overdue") return "انتهت المدة";
  if (p.status === "late") return "متأخر " + p.deficitBefore;
  return "في الميعاد";
}

function linesSheetRows() {
  const rows = [["رقم الخط", "الاسم", "التليفون", "الحامل", "المستهدف", "المحصّل", "المتبقي", "اليوم", "الحالة"]];
  const dayId = currentDay().id;
  for (const a of assigns.slice().sort((x, y) => x.lineN - y.lineN)) {
    const l = lineByN(a.lineN) || { name: "", phone: "" };
    const total = sumAmounts(a.entries || []);
    rows.push([a.lineN, l.name, l.phone, holderLabel(a), a.target, total, Math.max(0, round2(a.target - total)),
               Math.max(1, dayId - a.startDay + 1), lineStatusText(a)]);
  }
  return rows;
}

function dailySheetRows(day) {
  const rows = [["اليومية - " + dateLabel(day.date)]];
  const head = [];
  for (let p = 0; p < DAILY_PAIRS; p++) head.push("سحب و إيداع", "عمولة");
  rows.push(head);
  const count = Math.max(1, lastUsedRow(day) + 1);
  for (let r = 0; r < count; r++) {
    const row = [];
    for (let p = 0; p < DAILY_PAIRS; p++) {
      const c = day.cells[cellKey(p, r)];
      row.push(c ? c.w : "", c ? c.c : "");
    }
    rows.push(row);
  }
  rows.push([]);
  const t = dailyTotals(day);
  const tot = [];
  for (let p = 0; p < DAILY_PAIRS; p++) tot.push("", t.used[p] ? t.perPair[p] : "");
  rows.push(tot);
  const grand = new Array(DAILY_PAIRS * 2).fill("");
  grand[0] = "إجمالي كل العمولات";
  grand[DAILY_PAIRS * 2 - 1] = t.grand;
  rows.push(grand);
  return rows;
}

function viewSheetData(view) {
  const rows = [];
  const title = VIEW_TITLES[view];
  if (view === "in" || view === "out") {
    const book = data[view].filter(p => p.ops.length > 0);
    const maxOps = Math.max(1, ...book.map(p => p.ops.length));
    const head = ["الاسم"];
    for (let i = 0; i < maxOps; i++) head.push("عملية " + (i + 1));
    head.push("المجموع");
    rows.push(head);
    for (const p of book) {
      const r = [p.name];
      for (let i = 0; i < maxOps; i++) r.push(p.ops[i] !== undefined ? p.ops[i] : "");
      r.push(sum(p.ops));
      rows.push(r);
    }
    rows.push([]);
    const t = ["إجمالي " + title];
    for (let i = 0; i < maxOps; i++) t.push("");
    t.push(ledgerTotal(view));
    rows.push(t);
  } else if (view === "cash") {
    rows.push(["الخط 1", "الكاش 1", "الخط 2", "الكاش 2"]);
    for (const r of cashRows) {
      rows.push([r.n1, cashValue(r, 1) || "", r.n2, cashValue(r, 2) || ""]);
    }
    rows.push([]);
    rows.push(["إجمالي الكاش 1", round2(cashRows.reduce((t, r) => t + cashValue(r, 1), 0))]);
    rows.push(["إجمالي الكاش 2", round2(cashRows.reduce((t, r) => t + cashValue(r, 2), 0))]);
    rows.push(["إجمالي الكاش", cashTotal()]);
  } else if (view === "daily") {
    return dailySheetRows(viewedDay());
  } else if (view === "lines") {
    return linesSheetRows();
  } else if (view === "treasury") {
    rows.push(["الفئة", "المبلغ", "عدد الورقات تقريبا"]);
    for (const d of TREASURY_DENOMS) {
      const amt = treasuryAmt(d);
      rows.push([d, amt || "", amt ? Math.round(amt / d) : ""]);
    }
    rows.push([]);
    rows.push(["إجمالي الخزنة", treasuryTotal(), ""]);
  } else {
    const f = closingFigures();
    rows.push(["البند", "القيمة"]);
    rows.push(["الخزنة", closing.treasury]);
    rows.push(["الكاش", f.cash]);
    rows.push(["الخارج", f.out]);
    rows.push(["الرصيد", closing.balance]);
    rows.push(["المجموع", f.total4]);
    rows.push(["إجمالي الداخل", f.inn]);
    const y = closingYomia();
    rows.push(["التقفيل", f.diff]);
    rows.push(["التقفيل السابق", y.prev]);
    rows.push(["اليومية", y.yom]);
    rows.push(["مجموع تاب اليومية", y.daily]);
    rows.push([y.verdict, Math.abs(y.delta)]);
  }
  return rows;
}

function reportHtml(view) {
  const title = VIEW_TITLES[view];
  const num = (v) => (typeof v === "number" ? money(v) : esc(String(v)));
  const td = (v, cls) => "<td" + (cls ? ' class="' + cls + '"' : "") + ">" +
    ((v === "" || v === null || v === undefined) ? "&nbsp;" : num(v)) + "</td>";
  const th = (v) => "<th>" + esc(String(v)) + "</th>";
  let body = "";
  let subtitle = getDateString();

  if (view === "in" || view === "out") {
    const book = data[view].filter(p => p.ops.length > 0);
    const maxOps = Math.max(1, ...book.map(p => p.ops.length));
    let head = "<tr>" + th("الاسم");
    for (let i = 0; i < maxOps; i++) head += th("عملية " + (i + 1));
    head += th("المجموع") + "</tr>";
    let rows = "";
    for (const p of book) {
      rows += "<tr>" + td(p.name, "nm");
      for (let i = 0; i < maxOps; i++) rows += td(p.ops[i] !== undefined ? p.ops[i] : "");
      rows += td(sum(p.ops), "sm") + "</tr>";
    }
    if (!book.length) rows = '<tr><td colspan="' + (maxOps + 2) + '">لا توجد عمليات</td></tr>';
    const foot = '<tr class="tot"><td class="lb" colspan="' + (maxOps + 1) + '">إجمالي ' + title + "</td>" + td(ledgerTotal(view)) + "</tr>";
    body = '<table class="rp-table">' + head + rows + foot + "</table>";
  } else if (view === "cash") {
    let rows = "";
    for (const r of cashRows) {
      rows += "<tr>" + td(r.n1 || "", "nm") + td(cashValue(r, 1) || "") +
              td(r.n2 || "", "nm") + td(cashValue(r, 2) || "") + "</tr>";
    }
    const t1 = round2(cashRows.reduce((t, r) => t + cashValue(r, 1), 0));
    const t2 = round2(cashRows.reduce((t, r) => t + cashValue(r, 2), 0));
    const foot1 = '<tr class="tot"><td class="lb">إجمالي الكاش 1</td>' + td(t1) + '<td class="lb">إجمالي الكاش 2</td>' + td(t2) + "</tr>";
    const foot2 = '<tr class="tot"><td class="lb" colspan="3">إجمالي الكاش</td>' + td(cashTotal()) + "</tr>";
    body = '<table class="rp-table"><tr>' + th("الخط 1") + th("الكاش 1") + th("الخط 2") + th("الكاش 2") + "</tr>" + rows + foot1 + foot2 + "</table>";
  } else if (view === "daily") {
    const day = viewedDay();
    subtitle = dateLabel(day.date);
    let head = "<tr>";
    for (let p = 0; p < DAILY_PAIRS; p++) head += th("سحب و إيداع") + th("عمولة");
    head += "</tr>";
    const count = Math.max(20, lastUsedRow(day) + 1);
    let rows = "";
    for (let r = 0; r < count; r++) {
      rows += "<tr>";
      for (let p = 0; p < DAILY_PAIRS; p++) {
        const c = day.cells[cellKey(p, r)];
        rows += td(c ? c.w : "") + td(c ? c.c : "", "cm");
      }
      rows += "</tr>";
    }
    const t = dailyTotals(day);
    let f1 = '<tr class="tot">';
    for (let p = 0; p < DAILY_PAIRS; p++) f1 += td("") + td(t.used[p] ? t.perPair[p] : "");
    f1 += "</tr>";
    const f2 = '<tr class="tot"><td class="lb" colspan="' + (DAILY_PAIRS * 2 - 1) + '">إجمالي كل العمولات</td>' + td(t.grand) + "</tr>";
    body = '<table class="rp-table">' + head + rows + f1 + f2 + "</table>";
  } else if (view === "lines") {
    const data2 = linesSheetRows();
    let head = "<tr>";
    for (const h of data2[0]) head += th(h);
    head += "</tr>";
    let rows = "";
    for (const r of data2.slice(1)) {
      rows += "<tr>";
      r.forEach((v, i) => { rows += td(v === "" ? "—" : v, i === 1 ? "nm" : ""); });
      rows += "</tr>";
    }
    if (data2.length === 1) rows = '<tr><td colspan="9">لا توجد خطوط مخصصة</td></tr>';
    body = '<table class="rp-table">' + head + rows + "</table>";
  } else if (view === "treasury") {
    const head = "<tr>" + th("الفئة") + th("المبلغ") + th("عدد الورقات تقريبا") + "</tr>";
    let rows = "";
    for (const d of TREASURY_DENOMS) {
      const amt = treasuryAmt(d);
      rows += "<tr>" + td(d, "nm") + td(amt || "") + td(amt ? Math.round(amt / d) : "") + "</tr>";
    }
    rows += '<tr class="tot">' + td("إجمالي الخزنة", "nm") + td(treasuryTotal(), "sm") + td("") + "</tr>";
    body = '<table class="rp-table rp-narrow">' + head + rows + "</table>";
  } else {
    const f = closingFigures();
    const y = closingYomia();
    const line = (label, v, cls) => '<tr class="' + (cls || "") + '"><td class="lb">' + esc(label) + "</td>" + td(v, "vl") + "</tr>";
    const vcls = y.delta === 0 ? "tot ok" : "tot bad";
    body = '<table class="rp-table rp-narrow">' +
      line("الخزنة", closing.treasury) + line("الكاش", f.cash) + line("الخارج", f.out) + line("الرصيد", closing.balance) +
      line("المجموع", f.total4, "tot") + line("إجمالي الداخل", f.inn) +
      line("التقفيل", f.diff, "tot") + line("التقفيل السابق", y.prev) + line("اليومية", y.yom, "tot") +
      line("مجموع تاب اليومية", y.daily) + line(y.verdict, Math.abs(y.delta), vcls) + "</table>";
  }

  return '<div class="rp-head"><span class="rp-app">دفتر الحركة</span><span class="rp-title">' + esc(title) +
         '</span><span class="rp-date">' + esc(subtitle) + "</span></div>" + body;
}

// ---------- الإكسيل المنسّق ----------
let styledXlsxPromise = null;
function loadStyledXlsx() {
  if (styledXlsxPromise) return styledXlsxPromise;
  styledXlsxPromise = new Promise((resolve) => {
    const orig = window.XLSX;
    let done = false;
    const finish = (lib) => { if (done) return; done = true; if (orig) window.XLSX = orig; resolve(lib); };
    const sc = document.createElement("script");
    sc.src = "https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js";
    sc.onload = () => { const lib = window.XLSX; finish(lib && lib !== orig ? lib : null); };
    sc.onerror = () => finish(null);
    setTimeout(() => finish(null), 8000);
    document.head.appendChild(sc);
  });
  styledXlsxPromise.then((lib) => { if (!lib) styledXlsxPromise = null; });
  return styledXlsxPromise;
}

function buildSheet(X, view, styled) {
  let rows = viewSheetData(view).map((r) => r.slice());
  let subtitle = getDateString();
  if (view === "daily") { subtitle = dateLabel(viewedDay().date); rows = rows.slice(1); }
  const ncols = Math.max(2, ...rows.map((r) => r.length));
  const sepIdx = rows.findIndex((r) => r.length === 0);
  const aoa = [[VIEW_TITLES[view]], [subtitle], []];
  const base = aoa.length;
  const blank = new Set();
  const origLen = [];
  rows.forEach((r, i) => {
    origLen.push(r.length);
    if (r.length === 0) blank.add(base + i);
    const row = r.slice();
    while (row.length < ncols) row.push("");
    aoa.push(row);
  });
  const closingBold = ["المجموع", "التقفيل", "اليومية"];
  const isTot = (R) => {
    const i = R - base;
    if (view === "closing") return i > 0 && (closingBold.includes(String(aoa[R][0])) || i === rows.length - 1);
    return sepIdx >= 0 && i > sepIdx;
  };
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: ncols - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: ncols - 1 } }];
  const mergedRows = new Set();
  for (let R = base; R < aoa.length; R++) {
    if (blank.has(R) || !isTot(R) || view === "closing") continue;
    const row = aoa[R];
    const i = R - base;
    let midEmpty = true;
    for (let c = 1; c < ncols - 1; c++) if (row[c] !== "") midEmpty = false;
    if (origLen[i] === ncols && ncols > 2 && midEmpty && typeof row[ncols - 1] === "number" && row[0] !== "") {
      merges.push({ s: { r: R, c: 0 }, e: { r: R, c: ncols - 2 } });
      mergedRows.add(R);
    }
  }
  const widths = new Array(ncols).fill(6);
  for (let R = base; R < aoa.length; R++) {
    if (blank.has(R) || mergedRows.has(R)) continue;
    for (let c = 0; c < ncols; c++) {
      const v = aoa[R][c];
      const len = v === "" ? 0 : (typeof v === "number" ? money(v).length : String(v).length);
      if (len > widths[c]) widths[c] = len;
    }
  }
  const ws = X.utils.aoa_to_sheet(aoa);
  ws["!cols"] = widths.map((w) => ({ wch: Math.min(40, Math.max(9, w + 4)) }));
  ws["!merges"] = merges;
  ws["!rows"] = [{ hpt: 28 }, { hpt: 18 }];

  const border = { style: "thin", color: { rgb: "BFC8D6" } };
  const allB = { top: border, bottom: border, left: border, right: border };
  const nameCols = (view === "in" || view === "out") ? [0] : (view === "cash" ? [0, 2] : (view === "lines" ? [1] : []));
  for (let R = 0; R < aoa.length; R++) {
    for (let c = 0; c < ncols; c++) {
      const ref = X.utils.encode_cell({ r: R, c: c });
      let cell = ws[ref];
      if (!cell) { if (R < 2 && c > 0) continue; cell = ws[ref] = { t: "s", v: "" }; }
      if (typeof cell.v === "number") cell.z = Number.isInteger(cell.v) ? "#,##0" : "#,##0.00";
      if (!styled) continue;
      const center = { horizontal: "center", vertical: "center" };
      if (R === 0) {
        cell.s = { font: { name: "Arial", sz: 16, bold: true, color: { rgb: "1F3A5F" } }, alignment: center };
      } else if (R === 1) {
        cell.s = { font: { name: "Arial", sz: 11, color: { rgb: "666666" } }, alignment: center };
      } else if (R === 2 || blank.has(R)) {
        continue;
      } else if (R === base) {
        cell.s = { font: { name: "Arial", sz: 11, bold: true, color: { rgb: "FFFFFF" } },
                   fill: { patternType: "solid", fgColor: { rgb: "1F3A5F" } }, alignment: center, border: allB };
      } else if (isTot(R)) {
        cell.s = { font: { name: "Arial", sz: 11, bold: true },
                   fill: { patternType: "solid", fgColor: { rgb: "DBE7F7" } }, alignment: center, border: allB };
      } else {
        const zebra = ((R - base) % 2 === 0);
        cell.s = { font: { name: "Arial", sz: 11, bold: nameCols.includes(c) },
                   fill: zebra ? { patternType: "solid", fgColor: { rgb: "F3F6FB" } } : undefined,
                   alignment: center, border: allB };
      }
    }
  }
  return ws;
}

async function exportExcel(views, label) {
  let X = await loadStyledXlsx();
  const styled = !!X;
  if (!X) X = (typeof XLSX !== "undefined") ? XLSX : null;
  if (!X) {
    alert("مكتبة الإكسيل لسه ما اتحمّلتش. اتأكد من الإنترنت وحدّث الصفحة.");
    return;
  }
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  for (const v of views) {
    X.utils.book_append_sheet(wb, buildSheet(X, v, styled), VIEW_TITLES[v]);
  }
  X.writeFile(wb, label + "_" + getDateString() + ".xlsx");
}

// ---------- PDF بالطباعة ----------
function ensurePrintStyle() {
  if (document.getElementById("print-style")) return;
  const st = document.createElement("style");
  st.id = "print-style";
  st.textContent =
    "#print-area{display:none}" +
    "@page{size:A4 landscape;margin:8mm 8mm 11mm 8mm}" +
    "@page{@bottom-center{content:counter(page) ' / ' counter(pages);font-size:10px;color:#555}}" +
    "@media print{" +
      "html,body{display:block !important;position:static !important;margin:0 !important;padding:0 !important;" +
        "min-height:0 !important;max-height:none !important;height:auto !important;overflow:visible !important;" +
        "background:#fff !important;background-image:none !important}" +
      "html::before,html::after,body::before,body::after{display:none !important;content:none !important}" +
      "body>*:not(#print-area){display:none !important}" +
      "#print-area{display:block !important;position:static !important;direction:rtl;background:#fff;margin:0 !important;padding:0 !important;" +
        "width:auto !important;min-height:0 !important;transform:none !important;zoom:1 !important;font-family:Tahoma,Arial,sans-serif;" +
        "-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
      "#print-area,#print-area *{color:#111 !important;-webkit-text-fill-color:#111 !important;text-shadow:none !important;opacity:1 !important;" +
        "filter:none !important;box-shadow:none !important;animation:none !important;transition:none !important}" +
      "#print-area .print-page{page-break-after:always;break-after:page;margin:0;padding:0}" +
      "#print-area .print-page:last-child{page-break-after:auto;break-after:auto}" +
      "#print-area .rp-head{display:flex;align-items:center;justify-content:space-between;background:#1f3a5f !important;" +
        "border-radius:6px;padding:8px 14px;margin:0 0 8px}" +
      "#print-area .rp-head,#print-area .rp-head *{color:#fff !important;-webkit-text-fill-color:#fff !important}" +
      "#print-area .rp-app{font-size:12px;opacity:.85}" +
      "#print-area .rp-title{font-size:20px;font-weight:700}" +
      "#print-area .rp-date{font-size:12px}" +
      "#print-area .rp-table{border-collapse:collapse;width:100%;table-layout:auto;background:#fff !important;background-image:none !important}" +
      "#print-area .rp-narrow{width:62%;margin:18px auto 0}" +
      "#print-area .rp-table th,#print-area .rp-table td{border:1px solid #b8c2d1 !important;padding:var(--py,4px) var(--px,8px) !important;" +
        "font-size:var(--fs,12px) !important;text-align:center;line-height:1.25;background-image:none !important}" +
      "#print-area .rp-table th{background:#2b4c7e !important;color:#fff !important;-webkit-text-fill-color:#fff !important;font-weight:700}" +
      "#print-area .rp-table tbody tr:nth-child(even) td{background:#f1f5fb !important}" +
      "#print-area .rp-table td.nm{font-weight:700;text-align:right}" +
      "#print-area .rp-table td.sm{font-weight:700}" +
      "#print-area .rp-table td.lb{font-weight:700;text-align:right}" +
      "#print-area .rp-table tbody tr.tot td{background:#dbe7f7 !important;font-weight:700;border-top:2px solid #2b4c7e !important}" +
      "#print-area .rp-table tbody tr.tot.ok td{color:#0a6b2d !important;-webkit-text-fill-color:#0a6b2d !important}" +
      "#print-area .rp-table tbody tr.tot.bad td{color:#b00020 !important;-webkit-text-fill-color:#b00020 !important}" +
      "#print-area .rp-table thead{display:table-header-group}" +
      "#print-area .rp-table tr{page-break-inside:avoid;break-inside:avoid}" +
    "}";
  document.head.appendChild(st);
}

function printFit(view) {
  if (view === "closing" || view === "treasury") return { fs: 19, py: 10, px: 16 };
  const rows = viewSheetData(view);
  let nr = rows.length + 2;
  if (view === "daily") nr = Math.max(20, lastUsedRow(viewedDay()) + 1) + 4;
  const ncols = Math.max(...rows.map((r) => r.length));
  const rowH = 620 / nr;
  const listy = (view === "in" || view === "out" || view === "lines");
  let fs = Math.round(rowH * 0.46);
  fs = Math.max(listy ? 11 : 8, Math.min(view === "cash" ? 16 : 14, fs));
  if (ncols > 12) fs = Math.min(fs, 11);
  else if (ncols > 8) fs = Math.min(fs, 12);
  let py = Math.round((rowH - fs * 1.35) / 2);
  py = Math.max(2, Math.min(9, py));
  return { fs: fs, py: py, px: ncols > 12 ? 3 : 8 };
}

function exportPdf(views, label) {
  ensurePrintStyle();
  const old = document.getElementById("print-area");
  if (old) old.remove();
  const area = document.createElement("div");
  area.id = "print-area";
  area.setAttribute("dir", "rtl");
  area.innerHTML = views.map((v) => {
    const f = printFit(v);
    return '<div class="print-page" style="--fs:' + f.fs + "px;--py:" + f.py + "px;--px:" + f.px + 'px">' + reportHtml(v) + "</div>";
  }).join("");
  // صف العناوين يتكرر في كل صفحة لو الجدول طويل
  area.querySelectorAll("table").forEach((t) => {
    const first = t.rows[0];
    if (first && first.querySelector("th") && !t.tHead) {
      const th = document.createElement("thead");
      th.appendChild(first);
      t.insertBefore(th, t.firstChild);
    }
  });
  document.body.appendChild(area);
  const oldTitle = document.title;
  document.title = label + "_" + getDateString();
  const done = () => {
    window.removeEventListener("afterprint", done);
    document.title = oldTitle;
    area.remove();
  };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 200);
}

document.getElementById("btn-export-excel").addEventListener("click", () => exportExcel([currentView], VIEW_TITLES[currentView]));
document.getElementById("btn-export-pdf").addEventListener("click", () => exportPdf([currentView], VIEW_TITLES[currentView]));

const exportAllDialog = document.getElementById("export-all-dialog");
document.getElementById("btn-export-all").addEventListener("click", () => exportAllDialog.showModal());
document.getElementById("ex-close").addEventListener("click", () => exportAllDialog.close());
document.getElementById("ex-excel-all").addEventListener("click", () => { exportAllDialog.close(); exportExcel(ALL_VIEWS, "دفتر_الكل"); });
document.getElementById("ex-pdf-all").addEventListener("click", () => { exportAllDialog.close(); exportPdf(ALL_VIEWS, "دفتر_الكل"); });
// ===== نهاية التصدير =====

const fileImport = document.getElementById("file-import");
document.getElementById("btn-import").addEventListener("click", () => fileImport.click());

fileImport.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const importedData = JSON.parse(event.target.result);
      if (!importedData.in || !importedData.out) throw new Error();
      restoring = true;
      
      const tx = db.transaction("people", "readwrite");
      tx.objectStore("people").clear();
      await new Promise(res => tx.oncomplete = res);
      
      data.in = [];
      data.out = [];
      
      for (const b of ["in", "out"]) {
        for (const p of importedData[b]) {
          delete p.id;
          p.book = b;
          await savePerson(p);
          data[b].push(p);
        }
      }
      if (Array.isArray(importedData.cash)) {
        const txc = db.transaction("cash", "readwrite");
        txc.objectStore("cash").clear();
        await new Promise(res => txc.oncomplete = res);
        cashRows = [];
        let order = 0;
        restoreIdMap = {};
        for (const r of importedData.cash) {
          const n1 = String(r.n1 !== undefined ? r.n1 : (r.name || ""));
          const row = {
            n1: n1,
            n2: String(r.n2 !== undefined ? r.n2 : n1),
            c1: typeof r.c1 === "number" ? r.c1 : null,
            c2: typeof r.c2 === "number" ? r.c2 : null,
            order: order++
          };
          await putStore("cash", row);
          if (r.id !== undefined) restoreIdMap[r.id] = row.id;
          cashRows.push(row);
        }
      }
      if (importedData.closing) {
        closing = {
          key: "closing",
          treasury: Number(importedData.closing.treasury) || 0,
          balance: Number(importedData.closing.balance) || 0,
          prev: Number(importedData.closing.prev) || 0
        };
        await putStore("settings", closing);
      }
      if (importedData.treasury && importedData.treasury.d) {
        treasury = { key: "treasury", d: {} };
        for (const d of TREASURY_DENOMS) treasury.d[d] = Number(importedData.treasury.d[d]) || 0;
        await putStore("settings", treasury);
      }
      if (importedData.dailyRule) {
        Object.assign(dailyRule, importedData.dailyRule, { key: "dailyRule" });
        await putStore("settings", dailyRule);
      }
      if (importedData.lineDefaults) {
        Object.assign(lineDefaults, importedData.lineDefaults, { key: "lineDefaults" });
        await putStore("settings", lineDefaults);
      }
      if (Array.isArray(importedData.lines) && importedData.lines.length) {
        await replaceStore("lines", importedData.lines);
        lines = importedData.lines.slice().sort((a, b) => a.n - b.n);
      }
      if (Array.isArray(importedData.daily) && importedData.daily.length) {
        await replaceStore("daily", importedData.daily);
        dailyDays = importedData.daily.slice().sort((a, b) => a.id - b.id);
        dailyViewId = currentDay().id;
      }
      if (Array.isArray(importedData.assigns)) {
        const imp = importedData.assigns.map(a => (restoreIdMap && restoreIdMap[a.holderId] !== undefined) ? Object.assign({}, a, { holderId: restoreIdMap[a.holderId] }) : a);
        await replaceStore("assigns", imp);
        assigns = imp.slice();
      }
      if (Array.isArray(importedData.oplog)) { try { writeLog(importedData.oplog); } catch (e) {} }
      logRestoreDone();
      showView(currentView);
      alert("تمت استعادة البيانات بنجاح!");
    } catch (err) {
      alert("الملف غير صالح أو حدث خطأ أثناء الاستعادة.");
    } finally {
      restoring = false;
      try { logSnap = logState(); } catch (e) {}
    }
  };
  reader.readAsText(file);
});

// ===== فهم الكلام من الصوت =====
function normAr(t) {
  return t
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

const NUM_WORDS = {
  "واحد": 1, "اتنين": 2, "اثنين": 2, "اثنان": 2,
  "تلاته": 3, "ثلاثه": 3, "تلات": 3, "ثلاث": 3,
  "اربعه": 4, "اربع": 4, "خمسه": 5, "خمس": 5, "سته": 6, "ست": 6,
  "سبعه": 7, "سبع": 7, "تمانيه": 8, "ثمانيه": 8, "تمن": 8, "ثمان": 8,
  "تسعه": 9, "تسع": 9, "عشره": 10, "عشر": 10,
  "حداشر": 11, "احداشر": 11, "اتناشر": 12, "اثناشر": 12, "تلتاشر": 13,
  "اربعتاشر": 14, "خمستاشر": 15, "ستاشر": 16, "سبعتاشر": 17,
  "تمنتاشر": 18, "تسعتاشر": 19,
  "عشرين": 20, "عشرون": 20, "تلاتين": 30, "ثلاثين": 30, "اربعين": 40,
  "خمسين": 50, "ستين": 60, "سبعين": 70, "تمانين": 80, "ثمانين": 80, "تسعين": 90,
  "ميه": 100, "مايه": 100, "مئه": 100, "مائه": 100,
  "ميتين": 200, "مئتين": 200, "مائتين": 200,
  "تلتميه": 300, "تلاتميه": 300, "ثلثميه": 300, "ثلاثمائه": 300, "ثلاثمئه": 300,
  "ربعميه": 400, "اربعميه": 400, "اربعمائه": 400, "اربعمئه": 400,
  "خمسميه": 500, "خمسمائه": 500, "خمسمئه": 500,
  "ستميه": 600, "ستمائه": 600, "ستمئه": 600,
  "سبعميه": 700, "سبعمائه": 700, "سبعمئه": 700,
  "تمنميه": 800, "تمانميه": 800, "ثمانميه": 800, "ثمانمائه": 800, "ثمانمئه": 800,
  "تسعميه": 900, "تسعمائه": 900, "تسعمئه": 900
};

const MULT_WORDS = {
  "الف": { m: 1000, k: 1 }, "الاف": { m: 1000, k: 1 }, "تلاف": { m: 1000, k: 1 },
  "الفين": { m: 1000, k: 2 },
  "مليون": { m: 1000000, k: 1 }, "ملايين": { m: 1000000, k: 1 },
  "مليونين": { m: 1000000, k: 2 }
};

const FRACTION_WORDS = { "نص": 0.5, "نصف": 0.5, "ربع": 0.25 };

const BOOK_WORDS = ["الداخل", "داخل", "الخارج", "خارج"];
const CURRENCY_WORDS = ["جنيه", "جنيها", "جنيهات", "ج"];

const FILLER_WORDS = new Set([
  "سجل", "سجلي", "سجلو", "ضيف", "ضيفي", "زود", "زودي", "اكتب", "اضف", "حط", "حطلي",
  "في", "ف", "جنيه", "جنيها", "جنيهات", "ج", "مبلغ", "فلوس",
  "دفع", "دفعت", "اخد", "اخذ", "استلمت", "استلم", "قبض"
]);

function isDigits(t) {
  return /^\d+(\.\d+)?$/.test(t);
}

function isNumberToken(n) {
  return isDigits(n) || n in NUM_WORDS || n in MULT_WORDS;
}

function isFractionToken(n) {
  return n in FRACTION_WORDS;
}

function numberValue(tokens) {
  let total = 0, cur = 0, lastMult = 0;
  for (const n of tokens) {
    if (n === "و") continue;
    if (isDigits(n)) {
      cur += Number(n);
    } else if (n in NUM_WORDS) {
      cur += NUM_WORDS[n];
    } else if (n in MULT_WORDS) {
      const { m, k } = MULT_WORDS[n];
      if (k === 1) {
        total += (cur || 1) * m;
        cur = 0;
      } else {
        total += cur + k * m;
        cur = 0;
      }
      lastMult = m;
    } else if (n in FRACTION_WORDS) {
      if (lastMult) total += lastMult * FRACTION_WORDS[n];
      else cur += FRACTION_WORDS[n];
    }
  }
  return total + cur;
}

function parseVoice(text) {
  let clean = text
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/(\d)[,،٬](?=\d{3}\b)/g, "$1")
    .replace(/٫/g, ".")
    .replace(/(\d)([^\d\s.])/g, "$1 $2")
    .replace(/([^\d\s.])(\d)/g, "$1 $2");

  const raw = clean.split(/\s+/).filter(Boolean);

  const items = [];
  for (const orig of raw) {
    const n = normAr(orig);
    if (n.length > 1 && n[0] === "و" && !isDigits(n)) {
      const rest = n.slice(1);
      if (isNumberToken(rest) || isFractionToken(rest)) {
        items.push({ orig: "و", n: "و" });
        items.push({ orig: orig.slice(1), n: rest });
        continue;
      }
    }
    items.push({ orig: orig, n: n });
  }

  function findRun(from) {
    const st = items.findIndex((it, idx) => idx >= from && isNumberToken(it.n));
    let en = st;
    if (st !== -1) {
      let i = st;
      while (i < items.length) {
        const n = items[i].n;
        if (isNumberToken(n) || isFractionToken(n)) { en = i; i++; }
        else if (n === "و" && i + 1 < items.length &&
                 (isNumberToken(items[i + 1].n) || isFractionToken(items[i + 1].n))) { i++; }
        else break;
      }
    }
    return [st, en];
  }

  let [start, end] = findRun(0);

  // رقم الفرع: "السلام ١ ٤٠٠٠" الاسم "السلام 1" والمبلغ 4000
  if (start !== -1) {
    const first = items[start].n;
    const second = start + 1 < items.length ? items[start + 1].n : "";
    const plainNext = isDigits(second) || second in NUM_WORDS ||
      (second in MULT_WORDS && MULT_WORDS[second].k === 2);
    const hasName = items.slice(0, start).some(it =>
      !FILLER_WORDS.has(it.n) && !BOOK_WORDS.includes(it.n));
    const hasCurrency = items.some(it => CURRENCY_WORDS.includes(it.n));

    let branch = null;
    if (hasName && end > start && plainNext) {
      if (/^\d+$/.test(first) && Number(first) >= 1 && Number(first) <= 30) {
        branch = Number(first);
      } else if (first in NUM_WORDS && NUM_WORDS[first] <= 10) {
        branch = NUM_WORDS[first];
      }
    } else if (hasName && end === start && !hasCurrency) {
      if (/^\d+$/.test(first) && Number(first) >= 1 && Number(first) <= 10) {
        branch = Number(first);
      } else if (first in NUM_WORDS && NUM_WORDS[first] <= 10) {
        branch = NUM_WORDS[first];
      }
    }

    if (branch !== null) {
      items[start] = { orig: String(branch), n: "#" + branch };
      [start, end] = findRun(start + 1);
    }
  }

  let amount = 0;
  let rest = items;
  if (start !== -1) {
    amount = numberValue(items.slice(start, end + 1).map(it => it.n));
    rest = items.slice(0, start).concat(items.slice(end + 1));
  }

  let book = null;
  const kept = [];
  for (const it of rest) {
    if (it.n === "الخارج" || it.n === "خارج") { book = "out"; continue; }
    if (it.n === "الداخل" || it.n === "داخل") { book = "in"; continue; }
    kept.push(it);
  }

  const isFiller = (it) => FILLER_WORDS.has(it.n);
  while (kept.length && isFiller(kept[0])) kept.shift();
  while (kept.length && isFiller(kept[kept.length - 1])) kept.pop();
  if (kept.length > 1 && kept[0].orig === "على") kept.shift();
  const name = kept.filter(it => !isFiller(it)).map(it => it.orig).join(" ").trim();

  return { book: book, name: name, amount: amount };
}
// ===== أكتر من عملية في جملة واحدة: "فرج ١٠٠ خالد ٢٠٠ محمد ٣٠٠" =====
function splitMulti(text) {
  const clean = text
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/(\d)[,،٬](?=\d{3}\b)/g, "$1")
    .replace(/(\d)([^\d\s.])/g, "$1 $2")
    .replace(/([^\d\s.])(\d)/g, "$1 $2");
  const items = [];
  for (const orig of clean.split(/\s+/).filter(Boolean)) {
    const n = normAr(orig);
    if (n.length > 1 && n[0] === "و" && !isDigits(n) && (isNumberToken(n.slice(1)) || isFractionToken(n.slice(1)))) {
      items.push({ orig: "و", n: "و" });
      items.push({ orig: orig.slice(1), n: n.slice(1) });
    } else items.push({ orig: orig, n: n });
  }
  const isNum = (it) => it && (isNumberToken(it.n) || isFractionToken(it.n));
  const segs = [];
  let cur = [];
  let i = 0;
  while (i < items.length) {
    if (isNum(items[i])) {
      while (i < items.length && (isNum(items[i]) || (items[i].n === "و" && isNum(items[i + 1])))) { cur.push(items[i]); i++; }
      while (i < items.length && CURRENCY_WORDS.includes(items[i].n)) { cur.push(items[i]); i++; }
      segs.push(cur.map(it => it.orig).join(" "));
      cur = [];
    } else { cur.push(items[i]); i++; }
  }
  if (cur.length && segs.length) segs[segs.length - 1] += " " + cur.map(it => it.orig).join(" ");
  if (segs.length < 2) return null;
  const parsed = segs.map(t => parseVoice(t));
  if (parsed.some(p => !p.name || !(p.amount > 0))) return null;
  const book = (parsed.find(p => p.book) || {}).book || null;
  return { book: book, ops: parsed.map(p => ({ name: p.name.replace(/\s+/g, " "), amount: p.amount })) };
}

async function runMulti(m, heard) {
  const b = m.book || currentBook;
  m.ops.forEach((o, i) => {
    if (i > 0 && o.name.length > 3 && o.name[0] === "و" && !data[b].some(p => p.name === o.name)) o.name = o.name.slice(1);
  });
  const lines = m.ops.map(o => o.name + "  " + money(o.amount)).join("\n");
  const msg = "سمعتك بتقول: " + heard + "\n\nأسجّل " + m.ops.length + " عمليات في " + (b === "in" ? "الداخل" : "الخارج") + "؟\n\n" + lines;
  if (!confirm(msg)) return;
  if (b !== currentBook) switchBook(b);
  for (const o of m.ops) await addOperation(o.name, o.amount);
}

// ===== نهاية فهم الكلام =====

// ===== أوامر الصوت: الحذف =====
const DELETE_VERBS = ["احذف", "احذفي", "امسح", "امسحي", "شيل", "شيلي", "الغي", "الغ", "حذف", "مسح"];
const ORDINAL_WORDS = {
  "الاول": 0, "الاولي": 0, "اول": 0,
  "التاني": 1, "التانيه": 1, "الثاني": 1, "الثانيه": 1,
  "التالت": 2, "التالته": 2, "الثالث": 2, "الثالثه": 2,
  "الرابع": 3, "الرابعه": 3, "الخامس": 4, "الخامسه": 4,
  "الاخير": -1, "الاخيره": -1, "اخر": -1, "الاخر": -1, "اخيره": -1
};
const CMD_NOISE = ["خانه", "الخانه", "خانات", "الخانات", "صف", "الصف", "اسم", "الاسم",
  "بتاع", "بتاعه", "بتاعت", "دي", "ده", "دا", "اللي", "الي", "من", "ال"];

function parseCommand(text) {
  const clean = text
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  const tokens = clean.split(/\s+/).filter(Boolean).map(t => ({ orig: t, n: normAr(t) }));
  const vIdx = tokens.findIndex((t, i) => i < 2 && DELETE_VERBS.includes(t.n));
  if (vIdx === -1) return null;
  tokens.splice(vIdx, 1);

  let hasOp = false, all = false, idx = null;
  const rest = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = tokens[i].n;
    if (n === "عمليه" || n === "العمليه") { hasOp = true; continue; }
    if (n === "عمليات" || n === "العمليات" || n === "كل" || n === "كله") { all = true; continue; }
    if (n in ORDINAL_WORDS) { idx = ORDINAL_WORDS[n]; continue; }
    if (n === "رقم" && i + 1 < tokens.length) {
      const nx = tokens[i + 1].n;
      const v = isDigits(nx) ? Number(nx) : (nx in NUM_WORDS ? NUM_WORDS[nx] : null);
      if (v !== null && v >= 1) { idx = v - 1; i++; continue; }
    }
    if (CMD_NOISE.includes(n)) continue;
    rest.push(tokens[i].orig);
  }

  const p = parseVoice(rest.join(" "));
  let scope;
  if (idx !== null) scope = "index";
  else if (p.amount > 0) scope = "amount";
  else if (hasOp && !all) scope = "last";
  else scope = "person";

  return { type: "delete", scope: scope, idx: idx, name: p.name, amount: p.amount, book: p.book };
}

function nameKey(s) {
  return normAr(s).replace(/\s+/g, " ").trim();
}

function findPeople(spoken, bookOrder, allData) {
  const parts = spoken.split(/\s+/);
  const variants = [nameKey(spoken)];
  if (parts[0].length > 3 && parts[0][0] === "ل") {
    variants.push(nameKey([parts[0].slice(1)].concat(parts.slice(1)).join(" ")));
  }
  for (const b of bookOrder) {
    const exact = allData[b].filter(p => variants.includes(nameKey(p.name)));
    if (exact.length) return exact;
  }
  const partial = [];
  for (const b of bookOrder) {
    for (const p of allData[b]) {
      const k = nameKey(p.name);
      if (variants.some(v => v && k.includes(v))) partial.push(p);
    }
  }
  return partial;
}
// ===== نهاية أوامر الحذف =====

// ===== تنفيذ الحذف وتعديل الاسم =====
async function removePerson(person) {
  const book = data[person.book];
  const pos = book.indexOf(person);
  if (pos >= 0) book.splice(pos, 1);
  try {
    await deletePerson(person.id);
  } catch (e) {
    if (pos >= 0) book.splice(pos, 0, person);
    alert("لم يتم الحذف! حاول مرة أخرى.");
  }
}

async function removeOperation(person, index) {
  if (person.ops.length === 1) {
    await removePerson(person);
    return;
  }
  const removed = person.ops.splice(index, 1)[0];
  try {
    await savePerson(person);
  } catch (e) {
    person.ops.splice(index, 0, removed);
    alert("لم يتم الحذف! حاول مرة أخرى.");
  }
}

async function runDeleteCommand(cmd, heard) {
  const head = "سمعتك بتقول: " + heard + "\n\n";
  if (!cmd.name) {
    alert(head + "ما فهمتش الاسم اللي عايز تحذفه.");
    return;
  }
  const other = currentBook === "in" ? "out" : "in";
  const order = cmd.book ? [cmd.book] : [currentBook, other];
  const found = findPeople(cmd.name, order, data);
  if (found.length === 0) {
    alert(head + "مش لاقي اسم «" + cmd.name + "».");
    return;
  }
  if (found.length > 1) {
    alert(head + "فيه أكتر من اسم قريب: " + found.map(p => p.name).join(" ، ") + "\nقول الاسم كامل.");
    return;
  }

  const person = found[0];
  if (person.book !== currentBook) switchBook(person.book);
  const bookWord = person.book === "in" ? "الداخل" : "الخارج";

  let index = -1;
  if (cmd.scope === "index") index = cmd.idx === -1 ? person.ops.length - 1 : cmd.idx;
  else if (cmd.scope === "amount") index = person.ops.lastIndexOf(cmd.amount);
  else if (cmd.scope === "last") index = person.ops.length - 1;

  if (cmd.scope !== "person" && (index < 0 || index >= person.ops.length)) {
    alert(head + "مش لاقي العملية دي عند «" + person.name + "».");
    return;
  }

  if (cmd.scope === "person") {
    const msg = head + "تحذف اسم «" + person.name + "» بكل عملياته (" + person.ops.length +
      " عملية، المجموع " + money(sum(person.ops)) + ") من " + bookWord + "؟";
    if (!confirm(msg)) return;
    await removePerson(person);
  } else {
    const msg = head + "تحذف عملية " + money(person.ops[index]) + " (رقم " + (index + 1) +
      ") من «" + person.name + "» في " + bookWord + "؟";
    if (!confirm(msg)) return;
    await removeOperation(person, index);
  }
  render();
}

function mergePeople(target, person) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("people", "readwrite");
    const store = tx.objectStore("people");
    store.put(target);
    store.delete(person.id);
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const nameDialog = document.getElementById("name-dialog");
const nameForm = document.getElementById("name-form");
const nameEditInput = document.getElementById("name-edit-input");
let renaming = null;

tbody.addEventListener("click", (e) => {
  const cell = e.target.closest("td.person");
  if (!cell) return;
  const person = data[currentBook].find(p => p.id === Number(cell.dataset.id));
  if (!person) return;
  renaming = person;
  nameEditInput.value = person.name;
  nameDialog.showModal();
  nameEditInput.focus();
});

document.getElementById("name-cancel").addEventListener("click", () => nameDialog.close());

document.getElementById("name-delete").addEventListener("click", async () => {
  if (!renaming) return;
  const person = renaming;
  if (!confirm("تحذف اسم «" + person.name + "» بكل عملياته (" + person.ops.length + " عملية)؟")) return;
  await removePerson(person);
  nameDialog.close();
  render();
});

nameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!renaming) return;
  const person = renaming;
  const newName = nameEditInput.value.trim().replace(/\s+/g, " ")
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  if (!newName || newName === person.name) {
    nameDialog.close();
    return;
  }
  const book = data[person.book];
  const target = book.find(p => p !== person && p.name === newName);

  if (target) {
    const ok = confirm("«" + newName + "» موجود بالفعل.\nتدمج عمليات «" + person.name + "» معاه؟");
    if (!ok) return;
    const added = person.ops.length;
    const pos = book.indexOf(person);
    target.ops.push(...person.ops);
    book.splice(pos, 1);
    try {
      await mergePeople(target, person);
    } catch (err) {
      target.ops.splice(target.ops.length - added, added);
      book.splice(pos, 0, person);
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  } else {
    const old = person.name;
    person.name = newName;
    try {
      await savePerson(person);
    } catch (err) {
      person.name = old;
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  }
  nameDialog.close();
  render();
});
// ===== نهاية التنفيذ =====

// ===== قسم الكاش وقسم التقفيل =====
const tabCash = document.getElementById("tab-cash");
const tabDaily = document.getElementById("tab-daily");
const tabLines = document.getElementById("tab-lines");
const tabClosing = document.getElementById("tab-closing");
const tabTreasury = document.getElementById("tab-treasury");
const treasuryView = document.getElementById("treasury-view");
const cashView = document.getElementById("cash-view");
const dailyView = document.getElementById("daily-view");
const linesView = document.getElementById("lines-view");
const closingView = document.getElementById("closing-view");
const cashBody = document.querySelector("#cash-table tbody");
const btnAdd = document.getElementById("btn-add");

function isLedgerView() {
  return currentView === "in" || currentView === "out";
}

function showView(view) {
  currentView = view;
  if (view === "in" || view === "out") currentBook = view;
  document.body.classList.toggle("out", view === "out");
  const tabs = [["in", tabIn], ["out", tabOut], ["cash", tabCash], ["daily", tabDaily], ["lines", tabLines], ["treasury", tabTreasury], ["closing", tabClosing]];
  for (const [v, t] of tabs) {
    t.classList.toggle("active", view === v);
    if (view === v && t.scrollIntoView) t.scrollIntoView({ inline: "center", block: "nearest" });
  }

  const ledger = isLedgerView();
  document.querySelector(".search-box").hidden = !ledger;
  document.getElementById("pdf-area").hidden = !ledger;
  document.getElementById("ledger-total").hidden = !ledger;
  cashView.hidden = view !== "cash";
  dailyView.hidden = view !== "daily";
  linesView.hidden = view !== "lines";
  treasuryView.hidden = view !== "treasury";
  closingView.hidden = view !== "closing";
  btnAdd.hidden = !(ledger || view === "cash" || view === "daily");
  btnAdd.textContent = view === "cash" ? "إضافة خط" : (view === "daily" ? "إضافة مبلغ" : "عملية جديدة");

  if (ledger) render();
  if (view === "cash") renderCash();
  if (view === "daily") renderDaily();
  if (view === "lines") renderLines();
  if (view === "treasury") renderTreasury();
  if (view === "closing") renderClosing();
}

function putStore(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => { if (["cash", "daily", "assigns"].includes(storeName)) value.id = req.result; };
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function deleteFromStore(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function normCashRow(r) {
  if (r.n1 === undefined) r.n1 = r.name || "";
  if (r.n2 === undefined) r.n2 = r.name || "";
  return r;
}

function loadCash() {
  return new Promise((resolve, reject) => {
    const req = db.transaction("cash").objectStore("cash").getAll();
    req.onsuccess = () => resolve(req.result.map(normCashRow).sort((a, b) => (a.order - b.order) || (a.id - b.id)));
    req.onerror = () => reject(req.error);
  });
}

function loadAllFrom(storeName) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName).objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function loadSetting(key, fallback) {
  return new Promise((resolve, reject) => {
    const req = db.transaction("settings").objectStore("settings").get(key);
    req.onsuccess = () => resolve(req.result ? Object.assign({}, fallback, req.result) : fallback);
    req.onerror = () => reject(req.error);
  });
}

function loadClosing() {
  return new Promise((resolve, reject) => {
    const req = db.transaction("settings").objectStore("settings").get("closing");
    req.onsuccess = () => resolve(req.result || { key: "closing", treasury: 0, balance: 0, prev: 0 });
    req.onerror = () => reject(req.error);
  });
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function cashNum(v) {
  return typeof v === "number" ? v : 0;
}

function autoCash(row, col) {
  return round2(assigns
    .filter(a => (a.status === "active" || a.status === "done") && a.holderId === row.id && a.holderCol === col)
    .reduce((t, a) => t + sumAmounts(a.entries || []), 0));
}

function cashValue(row, col) {
  return round2(autoCash(row, col) + cashNum(row["c" + col]));
}

function setCashShown(row, col, val) {
  const auto = autoCash(row, col);
  if (val === null) row["c" + col] = auto !== 0 ? -auto : null;
  else row["c" + col] = auto === 0 ? val : round2(val - auto);
}

function cashTotal() {
  return round2(cashRows.reduce((t, r) => t + cashValue(r, 1) + cashValue(r, 2), 0));
}

function ledgerTotal(book) {
  return round2(data[book].reduce((t, p) => t + sum(p.ops), 0));
}

function cashCell(r, col) {
  const auto = autoCash(r, col);
  const manual = r["c" + col];
  if (auto === 0 && typeof manual !== "number") return "";
  return money(cashValue(r, col)) + (auto !== 0 ? '<small class="cauto">من الخطوط ' + money(auto) + "</small>" : "");
}

function renderCash() {
  let html = "";
  for (const r of cashRows) {
    const nm1 = r.n1 ? esc(r.n1) : "&nbsp;";
    const nm2 = r.n2 ? esc(r.n2) : "&nbsp;";
    html += "<tr>" +
      '<td class="cname" data-id="' + r.id + '" data-col="1">' + nm1 + "</td>" +
      '<td class="ccash" data-id="' + r.id + '" data-col="1">' + cashCell(r, 1) + "</td>" +
      '<td class="cname" data-id="' + r.id + '" data-col="2">' + nm2 + "</td>" +
      '<td class="ccash" data-id="' + r.id + '" data-col="2">' + cashCell(r, 2) + "</td>" +
      "</tr>";
  }
  cashBody.innerHTML = html;
  document.getElementById("cash-total").textContent = money(cashTotal()) + " جنيه";
}

// ----- نافذة قيمة الكاش -----
const cashDialog = document.getElementById("cash-dialog");
const cashForm = document.getElementById("cash-form");
const cashDlgTitle = document.getElementById("cash-dlg-title");
const cashInput = document.getElementById("cash-input");
let cashEditing = null;

// ----- نافذة اسم الخط -----
const cashNameDialog = document.getElementById("cash-name-dialog");
const cashNameForm = document.getElementById("cash-name-form");
const cashNameTitle = document.getElementById("cash-name-title");
const cashNameInput = document.getElementById("cash-name-input");
const cashNameDelete = document.getElementById("cash-name-delete");
let cashNameEditing = null;

function openCashNameDialog(row, col) {
  cashNameEditing = row ? { row: row, col: col } : null;
  cashNameTitle.textContent = row ? "تعديل اسم الخط " + col : "خط جديد";
  cashNameInput.value = row ? (col === 1 ? row.n1 : row.n2) : "";
  cashNameDelete.hidden = !row;
  cashNameDialog.showModal();
  cashNameInput.focus();
}

cashBody.addEventListener("click", (e) => {
  const c = e.target.closest("td.ccash");
  if (c) {
    const row = cashRows.find(r => r.id === Number(c.dataset.id));
    if (!row) return;
    const col = Number(c.dataset.col);
    cashEditing = { row: row, col: col };
    cashDlgTitle.textContent = "كاش " + col + " - " + ((col === 1 ? row.n1 : row.n2) || "بدون اسم");
    const auto = autoCash(row, col);
    const cur = cashValue(row, col);
    cashInput.value = (auto !== 0 || typeof row["c" + col] === "number") ? cur : "";
    const parts = assigns.filter(a => (a.status === "active" || a.status === "done") && a.holderId === row.id && a.holderCol === col)
      .map(a => "خط " + a.lineN + " (" + money(sumAmounts(a.entries || [])) + ")");
    document.getElementById("cash-auto-note").textContent = parts.length ? "من الخطوط: " + parts.join("، ") + " · لو عدّلت الرقم بيتحفظ الفرق كتعديل يدوي" : "";
    cashDialog.showModal();
    cashInput.focus();
    return;
  }
  const n = e.target.closest("td.cname");
  if (n) {
    const row = cashRows.find(r => r.id === Number(n.dataset.id));
    if (row) openCashNameDialog(row, Number(n.dataset.col));
  }
});

document.getElementById("cash-cancel").addEventListener("click", () => cashDialog.close());
document.getElementById("cash-clear").addEventListener("click", () => {
  cashInput.value = "";
  cashForm.requestSubmit();
});

cashForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!cashEditing) return;
  const row = cashEditing.row;
  const key = "c" + cashEditing.col;
  const raw = cashInput.value.trim();
  const val = raw === "" ? null : Number(raw);
  if (val !== null && !Number.isFinite(val)) return;
  const old = row[key];
  setCashShown(row, cashEditing.col, val);
  try {
    await putStore("cash", row);
  } catch (err) {
    row[key] = old;
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  cashDialog.close();
  renderCash();
});

document.getElementById("cash-name-cancel").addEventListener("click", () => cashNameDialog.close());

cashNameDelete.addEventListener("click", async () => {
  const row = cashNameEditing ? cashNameEditing.row : null;
  if (!row) return;
  if (!confirm("تحذف الصف كله «" + (row.n1 || "بدون اسم") + " / " + (row.n2 || "بدون اسم") + "» بقيمه (كاش 1 وكاش 2)؟")) return;
  const pos = cashRows.indexOf(row);
  if (pos >= 0) cashRows.splice(pos, 1);
  try {
    await deleteFromStore("cash", row.id);
  } catch (err) {
    if (pos >= 0) cashRows.splice(pos, 0, row);
    alert("لم يتم الحذف! حاول مرة أخرى.");
  }
  cashNameDialog.close();
  renderCash();
});

cashNameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = cashNameInput.value.trim().replace(/\s+/g, " ")
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  const editing = cashNameEditing;
  if (editing) {
    const row = editing.row;
    const key = "n" + editing.col;
    const old = row[key];
    row[key] = name;
    try {
      await putStore("cash", row);
    } catch (err) {
      row[key] = old;
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  } else {
    if (!name) return;
    const order = cashRows.reduce((m, r) => Math.max(m, r.order || 0), 0) + 1;
    const fresh = { n1: name, n2: name, c1: null, c2: null, order: order };
    cashRows.push(fresh);
    try {
      await putStore("cash", fresh);
    } catch (err) {
      cashRows.pop();
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  }
  cashNameDialog.close();
  renderCash();
});

// زر "إضافة خط" في تاب الكاش (يعمل بدل "عملية جديدة")
btnAdd.addEventListener("click", (e) => {
  if (currentView === "cash") {
    e.stopImmediatePropagation();
    openCashNameDialog(null);
  } else if (currentView === "daily") {
    e.stopImmediatePropagation();
    openNextDailySlot();
  }
}, true);

// ----- التقفيل -----
const cTreasury = document.getElementById("c-treasury");
const cBalance = document.getElementById("c-balance");
const cPrev = document.getElementById("c-prev");
let closingTimer = null;

function renderClosing(keepInputs) {
  const cash = cashTotal();
  const out = ledgerTotal("out");
  const inn = ledgerTotal("in");
  if (!keepInputs) {
    cTreasury.value = closing.treasury ? closing.treasury : "";
    cBalance.value = closing.balance ? closing.balance : "";
  }
  const total4 = round2(closing.treasury + cash + out + closing.balance);
  const diff = round2(total4 - inn);

  document.getElementById("c-cash").textContent = money(cash);
  document.getElementById("c-out").textContent = money(out);
  document.getElementById("c-sum").textContent = money(total4);
  document.getElementById("c-in").textContent = money(inn);
  document.getElementById("c-diff-label").textContent = "التقفيل";
  document.getElementById("c-diff").textContent = signedMoney(diff) + " جنيه";
  document.getElementById("c-diff-box").className = "closing-diff " + (diff > 0 ? "up" : (diff < 0 ? "down" : "even"));
  if (!keepInputs) cPrev.value = closing.prev ? closing.prev : "";
  const y = closingYomia();
  document.getElementById("c-yom").textContent = signedMoney(y.yom);
  document.getElementById("c-dailytab").textContent = money(y.daily);
  document.getElementById("c-verdict-label").textContent = y.verdict;
  document.getElementById("c-verdict-amt").textContent = y.delta === 0 ? "✓" : money(Math.abs(y.delta)) + " جنيه";
  document.getElementById("c-verdict").className = "closing-diff " + (y.delta > 0 ? "up" : (y.delta < 0 ? "down" : "even"));
}

async function saveClosingNow() {
  clearTimeout(closingTimer);
  closingTimer = null;
  try {
    await putStore("settings", closing);
  } catch (err) {
    alert("لم يتم حفظ التقفيل! حاول مرة أخرى.");
  }
}

function onClosingInput() {
  closing.treasury = Number(cTreasury.value) || 0;
  closing.balance = Number(cBalance.value) || 0;
  closing.prev = Number(cPrev.value) || 0;
  renderClosing(true);
  clearTimeout(closingTimer);
  closingTimer = setTimeout(saveClosingNow, 400);
}

cTreasury.addEventListener("input", onClosingInput);
cBalance.addEventListener("input", onClosingInput);
cPrev.addEventListener("input", onClosingInput);
cPrev.addEventListener("change", saveClosingNow);
cTreasury.addEventListener("change", saveClosingNow);
cBalance.addEventListener("change", saveClosingNow);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && closingTimer) saveClosingNow();
});

tabCash.addEventListener("click", () => showView("cash"));
tabDaily.addEventListener("click", () => showView("daily"));
tabLines.addEventListener("click", () => showView("lines"));
tabClosing.addEventListener("click", () => showView("closing"));

// ===== قسم الخزنة: مبلغ لكل فئة =====
const trRows = document.getElementById("tr-rows");
const trTotalEl = document.getElementById("tr-total");
let treasuryTimer = null;

function renderTreasury(keepInputs) {
  if (!trRows.children.length) {
    trRows.innerHTML = TREASURY_DENOMS.map(d =>
      '<div class="tr-row"><span class="tr-den">فئة ' + d + '</span>' +
      '<div class="tr-mid"><input type="number" inputmode="decimal" step="any" min="0" placeholder="0" data-d="' + d + '"></div>' +
      '<span class="tr-notes" data-n="' + d + '"></span></div>').join("");
  }
  for (const d of TREASURY_DENOMS) {
    const amt = treasuryAmt(d);
    const inp = trRows.querySelector('input[data-d="' + d + '"]');
    if (!keepInputs) inp.value = amt ? amt : "";
    trRows.querySelector('[data-n="' + d + '"]').textContent = amt ? "≈ " + money(Math.round(amt / d)) + " ورقة" : "";
  }
  trTotalEl.textContent = money(treasuryTotal()) + " جنيه";
}

async function saveTreasuryNow() {
  clearTimeout(treasuryTimer);
  treasuryTimer = null;
  try {
    await putStore("settings", treasury);
  } catch (e) {
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
}

trRows.addEventListener("input", (e) => {
  const inp = e.target.closest("input[data-d]");
  if (!inp) return;
  const v = Number(inp.value);
  if (!treasury.d) treasury.d = {};
  treasury.d[inp.dataset.d] = v > 0 ? v : 0;
  renderTreasury(true);
  clearTimeout(treasuryTimer);
  treasuryTimer = setTimeout(saveTreasuryNow, 400);
});
trRows.addEventListener("change", () => { if (treasuryTimer) saveTreasuryNow(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && treasuryTimer) saveTreasuryNow();
});
tabTreasury.addEventListener("click", () => showView("treasury"));

// الصوت: "معايا 200 ألف في فئة ال200 و 50 ألف في فئة ال100"
const FEAT_WORDS = ["فئه", "الفئه", "فئات", "الفئات"];

function treasuryDenomValue(n) {
  if (n.length > 2 && n.slice(0, 2) === "ال") n = n.slice(2);
  if (isDigits(n)) return Number(n);
  if (n in NUM_WORDS) return NUM_WORDS[n];
  return null;
}

function parseTreasuryCommand(clean) {
  const spaced = clean
    .replace(/(\d)[,،٬](?=\d{3}\b)/g, "$1")
    .replace(/٫/g, ".")
    .replace(/(\d)([^\d\s.])/g, "$1 $2")
    .replace(/([^\d\s.])(\d)/g, "$1 $2");
  const toks = [];
  for (const orig of spaced.split(/\s+/).filter(Boolean)) {
    const n = normAr(orig);
    if (n.length > 1 && n[0] === "و" && !isDigits(n) && !isNumberToken(n)) {
      const rest = n.slice(1);
      if (FEAT_WORDS.includes(rest) || isNumberToken(rest) || isFractionToken(rest)) {
        toks.push("و");
        toks.push(rest);
        continue;
      }
    }
    toks.push(n);
  }
  const idx = [];
  toks.forEach((n, i) => { if (FEAT_WORDS.includes(n)) idx.push(i); });
  const amountOf = (arr) => numberValue(arr.filter(n => n === "و" || isNumberToken(n) || isFractionToken(n)));
  const denomAt = (i) => {
    let j = i + 1;
    if (toks[j] === "ال") j++;
    if (j >= toks.length) return { d: null, next: j };
    return { d: treasuryDenomValue(toks[j]), next: j + 1 };
  };
  const items = [];
  const denomFirst = !toks.slice(0, idx[0]).some(isNumberToken);
  if (denomFirst) {
    for (let k = 0; k < idx.length; k++) {
      const dn = denomAt(idx[k]);
      const end = k + 1 < idx.length ? idx[k + 1] : toks.length;
      items.push({ d: dn.d, amount: amountOf(toks.slice(dn.next, end)) });
    }
  } else {
    let pos = 0;
    for (const i of idx) {
      if (i < pos) continue;
      const dn = denomAt(i);
      items.push({ d: dn.d, amount: amountOf(toks.slice(pos, i)) });
      pos = dn.next;
    }
  }
  return { type: "treasury", items: items };
}

// ----- أوامر الصوت للكاش والتقفيل -----
const CASH_ALIASES = {
  "اس": "s", "او": "o", "اوه": "o", "ار": "r", "دي": "d", "كي": "k", "اف": "f"
};

function cashKey(s) {
  return nameKey(s).replace(/^ال/, "").replace(/\s+/g, "");
}

function findCashMatches(spoken, rows, col) {
  let k = cashKey(spoken);
  if (!k) return [];
  if (CASH_ALIASES[k]) k = CASH_ALIASES[k];
  const cols = col ? [col] : [1, 2];
  const exact = [];
  const partial = [];
  for (const r of rows) {
    for (const c of cols) {
      const nm = c === 1 ? r.n1 : r.n2;
      if (!nm) continue;
      const rk = cashKey(nm);
      if (rk === k) exact.push({ row: r, col: c });
      else if (rk.includes(k) || (rk.length >= 3 && k.includes(rk))) partial.push({ row: r, col: c });
    }
  }
  const list = exact.length ? exact : partial;
  const byRow = new Map();
  for (const m of list) {
    if (!byRow.has(m.row)) byRow.set(m.row, []);
    byRow.get(m.row).push(m.col);
  }
  const out = [];
  for (const [row, cs] of byRow) {
    out.push({ row: row, col: cs.length === 1 ? cs[0] : null });
  }
  return out;
}

function parseSectionCommand(text) {
  const clean = text
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  const tokens = clean.split(/\s+/).filter(Boolean).map(t => ({ orig: t, n: normAr(t) }));

  if (tokens.some(t => FEAT_WORDS.includes(t.n) || (t.n.length > 1 && t.n[0] === "و" && FEAT_WORDS.includes(t.n.slice(1))))) {
    return parseTreasuryCommand(clean);
  }

  const iT = tokens.findIndex(t => t.n === "الخزنه" || t.n === "خزنه");
  const iB = tokens.findIndex(t => t.n === "الرصيد" || t.n === "رصيد");
  if (iT !== -1 || iB !== -1) {
    const useT = iT !== -1;
    const skip = useT ? iT : iB;
    const rest = tokens.filter((t, i) => i !== skip).map(t => t.orig).join(" ");
    return { type: "closing", field: useT ? "treasury" : "balance", amount: parseVoice(rest).amount };
  }

  const iC = tokens.findIndex(t => t.n === "كاش" || t.n === "الكاش");
  if (iC === -1) return null;

  let col = null;
  const drop = new Set([iC]);
  const nx = tokens[iC + 1];
  if (nx) {
    if (["1", "واحد", "الاول", "الاولي", "اول"].includes(nx.n)) { col = 1; drop.add(iC + 1); }
    else if (["2", "اتنين", "اثنين", "التاني", "تاني", "الثاني"].includes(nx.n)) { col = 2; drop.add(iC + 1); }
  }
  const rest = tokens.filter((t, i) => !drop.has(i)).map(t => t.orig).join(" ");
  const p = parseVoice(rest);
  return { type: "cash", name: p.name, amount: p.amount, col: col };
}

async function runSectionCommand(cmd, heard) {
  const head = "سمعتك بتقول: " + heard + "\n\n";

  if (cmd.type === "treasury") {
    const good = cmd.items.filter(x => TREASURY_DENOMS.includes(x.d) && x.amount > 0);
    const bad = cmd.items.length - good.length;
    if (!good.length) {
      alert(head + "ما فهمتش الفئة أو المبلغ. قول مثلا: معايا 200 ألف في فئة ال200.");
      return;
    }
    const txt = good.map(x => "فئة " + x.d + " = " + money(x.amount) + (treasuryAmt(x.d) ? " (كان " + money(treasuryAmt(x.d)) + ")" : "")).join("\n");
    if (!confirm(head + "تسجّل في الخزنة:\n" + txt + (bad ? "\n\n(في " + bad + " جزء ما فهمتوش، هيتتجاهل)" : "") + "\n")) return;
    const old = Object.assign({}, treasury.d);
    if (!treasury.d) treasury.d = {};
    for (const x of good) treasury.d[x.d] = x.amount;
    showView("treasury");
    try {
      await putStore("settings", treasury);
    } catch (err) {
      treasury.d = old;
      alert("لم يتم الحفظ! حاول مرة أخرى.");
      renderTreasury();
    }
    return;
  }

  if (cmd.type === "closing") {
    const label = cmd.field === "treasury" ? "الخزنة" : "الرصيد";
    if (!(cmd.amount > 0)) {
      alert(head + "ما فهمتش المبلغ.");
      return;
    }
    if (!confirm(head + "تسجّل " + label + " = " + money(cmd.amount) + "؟")) return;
    closing[cmd.field] = cmd.amount;
    showView("closing");
    await saveClosingNow();
    return;
  }

  if (!cmd.name) {
    alert(head + "ما فهمتش اسم الخط.");
    return;
  }
  if (!(cmd.amount > 0)) {
    alert(head + "ما فهمتش المبلغ.");
    return;
  }
  let col = cmd.col;
  let found = findCashMatches(cmd.name, cashRows, col);
  if (found.length === 0) {
    const m = cmd.name.match(/^(.*\S)\s+([12])$/);
    if (m) {
      const col2 = col === null ? Number(m[2]) : col;
      found = findCashMatches(m[1], cashRows, col2);
      if (found.length) col = col2;
    }
  }
  if (found.length === 0) {
    alert(head + "مش لاقي خط اسمه «" + cmd.name + "».");
    return;
  }
  if (found.length > 1) {
    alert(head + "فيه أكتر من خط قريب: " + found.map(f => (f.col === 2 ? f.row.n2 : f.row.n1)).join(" ، ") + "\nقول الاسم كامل.");
    return;
  }
  const row = found[0].row;
  if (col === null) col = found[0].col;
  const usedCol = col || 1;
  const shownName = (usedCol === 2 ? row.n2 : row.n1) || row.n1 || row.n2;
  const hint = col ? "" : "\n(لو قصدك كاش 2 اضغط إلغاء وقول: «كاش 2 " + shownName + " " + cmd.amount + "»)";
  if (!confirm(head + "تسجّل كاش " + usedCol + " لـ«" + shownName + "» = " + money(cmd.amount) + "؟" + hint)) return;
  const key = "c" + usedCol;
  const old = row[key];
  setCashShown(row, usedCol, cmd.amount);
  showView("cash");
  try {
    await putStore("cash", row);
  } catch (err) {
    row[key] = old;
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  renderCash();
}
// ===== نهاية الكاش والتقفيل =====

function replaceStore(storeName, items) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const it of items) store.put(it);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ===== قسم اليومية =====
const DAILY_PAIRS = 7;
const dailyTable = document.getElementById("daily-table");
const dailyDateEl = document.getElementById("daily-date");
const dailyTagEl = document.getElementById("daily-tag");
const dailyGrandEl = document.getElementById("daily-grand");
const dailyDialog = document.getElementById("daily-dialog");
const dailyForm = document.getElementById("daily-form");
const dailyDlgTitle = document.getElementById("daily-dlg-title");
const dAmount = document.getElementById("d-amount");
const dComm = document.getElementById("d-comm");
const dCommHint = document.getElementById("d-comm-hint");
let dailyEditing = null;
let dailyCommManual = false;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function dateLabel(str) {
  const d = new Date(str + "T00:00:00");
  return d.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function commissionFor(amount, rule) {
  if (!(amount > 0)) return null;
  if (amount < rule.first) return rule.min;
  return rule.min + rule.unit * (Math.floor((amount - rule.first) / rule.step) + 1);
}

function currentDay() {
  return dailyDays[dailyDays.length - 1];
}

function viewedDay() {
  return dailyDays.find(d => d.id === dailyViewId) || currentDay();
}

function cellKey(p, r) {
  return p + "-" + r;
}

function nextSlot(day) {
  for (let p = 0; p < DAILY_PAIRS; p++) {
    for (let r = 0; r < day.rows; r++) {
      if (!day.cells[cellKey(p, r)]) return { p: p, r: r };
    }
  }
  return null;
}

function lastUsedRow(day) {
  let last = -1;
  for (const k of Object.keys(day.cells)) {
    const r = Number(k.split("-")[1]);
    if (r > last) last = r;
  }
  return last;
}

function dailyTotals(day) {
  const perPair = new Array(DAILY_PAIRS).fill(0);
  const used = new Array(DAILY_PAIRS).fill(false);
  for (const k of Object.keys(day.cells)) {
    const p = Number(k.split("-")[0]);
    const cell = day.cells[k];
    if (cell && typeof cell.c === "number") {
      perPair[p] += cell.c;
      used[p] = true;
    }
  }
  const rounded = perPair.map(round2);
  return { perPair: rounded, used: used, grand: round2(rounded.reduce((a, b) => a + b, 0)) };
}

async function ensureDay() {
  if (dailyDays.length) return;
  const first = { date: todayStr(), rows: 40, cells: {} };
  dailyDays.push(first);
  try {
    await putStore("daily", first);
  } catch (e) {
    dailyDays.pop();
  }
}

function renderDaily() {
  const day = viewedDay();
  if (!day) return;
  dailyViewId = day.id;
  const isCurrent = day === currentDay();
  dailyDateEl.textContent = dateLabel(day.date);
  dailyTagEl.textContent = isCurrent ? "اليوم الحالي" : "يوم سابق";

  const nxt = nextSlot(day);
  let head = "<tr>";
  for (let p = 0; p < DAILY_PAIRS; p++) {
    head += '<th class="dh">سحب و إيداع</th><th class="dh dhc">عمولة</th>';
  }
  head += "</tr>";

  let body = "";
  for (let r = 0; r < day.rows; r++) {
    body += "<tr>";
    for (let p = 0; p < DAILY_PAIRS; p++) {
      const cell = day.cells[cellKey(p, r)];
      const isNext = nxt && nxt.p === p && nxt.r === r;
      body += '<td class="dw' + (isNext ? " dnext" : "") + '" data-p="' + p + '" data-r="' + r + '">' +
              (cell ? money(cell.w) : "") + "</td>";
      body += '<td class="dc" data-p="' + p + '" data-r="' + r + '">' +
              (cell ? money(cell.c) + (cell.manual ? '<span class="dot"></span>' : "") : "") + "</td>";
    }
    body += "</tr>";
  }

  const t = dailyTotals(day);
  let foot = '<tr class="dfoot1">';
  for (let p = 0; p < DAILY_PAIRS; p++) {
    foot += '<td class="dsumblank"></td><td class="dsum">' + (t.used[p] ? money(t.perPair[p]) : "") + "</td>";
  }
  foot += '</tr><tr class="dfoot2"><td colspan="' + (DAILY_PAIRS * 2 - 1) + '" class="dgrandlabel">إجمالي كل العمولات</td>' +
          '<td class="dgrand">' + money(t.grand) + "</td></tr>";

  dailyTable.innerHTML = "<thead>" + head + "</thead><tbody>" + body + "</tbody><tfoot>" + foot + "</tfoot>";
  dailyGrandEl.textContent = money(t.grand) + " جنيه";
}

function autoCommissionText(amountText) {
  const w = Number(amountText);
  const c = commissionFor(w, dailyRule);
  return c === null ? "" : String(c);
}

function openDailyDialog(p, r) {
  const day = viewedDay();
  const cell = day.cells[cellKey(p, r)];
  dailyEditing = { day: day, p: p, r: r };
  dailyDlgTitle.textContent = "زوج " + (p + 1) + " · صف " + (r + 1);
  dAmount.value = cell ? cell.w : "";
  dailyCommManual = cell ? !!cell.manual : false;
  dComm.value = cell ? cell.c : "";
  dCommHint.textContent = dailyCommManual ? "يدوي" : "تلقائي";
  dailyDialog.showModal();
  dAmount.focus();
}

function openNextDailySlot() {
  const day = viewedDay();
  const nxt = nextSlot(day);
  if (!nxt) {
    alert("الورقة امتلت. اضغط «+10 صفوف» عشان تكمل.");
    return;
  }
  openDailyDialog(nxt.p, nxt.r);
}

dAmount.addEventListener("input", () => {
  if (!dailyCommManual) dComm.value = autoCommissionText(dAmount.value);
});

dComm.addEventListener("input", () => {
  if (dComm.value.trim() === "") {
    dailyCommManual = false;
    dComm.value = autoCommissionText(dAmount.value);
    dCommHint.textContent = "تلقائي";
  } else {
    dailyCommManual = true;
    dCommHint.textContent = "يدوي";
  }
});

let dragEndAt = 0;

dailyTable.addEventListener("click", (e) => {
  if (Date.now() - dragEndAt < 600) return;
  const cell = e.target.closest("td.dw, td.dc");
  if (!cell) return;
  openDailyDialog(Number(cell.dataset.p), Number(cell.dataset.r));
});

document.getElementById("d-cancel").addEventListener("click", () => dailyDialog.close());

async function saveDay(day, undo) {
  try {
    await putStore("daily", day);
  } catch (e) {
    undo();
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
}

document.getElementById("d-clear").addEventListener("click", async () => {
  if (!dailyEditing) return;
  const { day, p, r } = dailyEditing;
  const key = cellKey(p, r);
  const old = day.cells[key];
  delete day.cells[key];
  await saveDay(day, () => { if (old) day.cells[key] = old; });
  dailyDialog.close();
  renderDaily();
});

dailyForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!dailyEditing) return;
  const { day, p, r } = dailyEditing;
  const key = cellKey(p, r);
  const w = Number(dAmount.value);
  if (dAmount.value.trim() === "" || !(w > 0)) {
    alert("اكتب مبلغ صحيح.");
    return;
  }
  let c, manual;
  const typed = dComm.value.trim();
  if (dailyCommManual && typed !== "" && Number.isFinite(Number(typed))) {
    c = Number(typed);
    manual = true;
  } else {
    c = commissionFor(w, dailyRule);
    manual = false;
  }
  const old = day.cells[key];
  day.cells[key] = { w: w, c: c, manual: manual };
  await saveDay(day, () => { if (old) day.cells[key] = old; else delete day.cells[key]; });
  dailyDialog.close();
  renderDaily();
});


// ----- نقل خانة لمكان تاني بالسحب: اضغط مطوّلا على خانة فيها مبلغ واسحبها -----
(function () {
  let timer = null, drag = null, over = null, sx = 0, sy = 0;
  const wrap = dailyTable.closest(".daily-wrap");
  const pairOf = (td) => td ? { p: Number(td.dataset.p), r: Number(td.dataset.r) } : null;
  const cellsOf = (pr) => dailyTable.querySelectorAll('td[data-p="' + pr.p + '"][data-r="' + pr.r + '"]');
  const tdAt = (x, y) => { const el = document.elementFromPoint(x, y); return el ? el.closest("td.dw, td.dc") : null; };
  function clearMarks() {
    dailyTable.querySelectorAll(".dsrc, .dover").forEach(el => el.classList.remove("dsrc", "dover"));
  }
  function begin(td) {
    const day = viewedDay();
    const src = pairOf(td);
    if (!day || !day.cells[cellKey(src.p, src.r)]) return false;
    drag = { day: day, src: src };
    cellsOf(src).forEach(el => el.classList.add("dsrc"));
    if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) {} }
    return true;
  }
  function hover(x, y) {
    dailyTable.querySelectorAll(".dover").forEach(el => el.classList.remove("dover"));
    over = null;
    const pr = pairOf(tdAt(x, y));
    if (pr && !(pr.p === drag.src.p && pr.r === drag.src.r)) {
      over = pr;
      cellsOf(pr).forEach(el => el.classList.add("dover"));
    }
    const rc = wrap.getBoundingClientRect();
    if (y < rc.top + 50) wrap.scrollTop -= 14; else if (y > rc.bottom - 50) wrap.scrollTop += 14;
    if (x < rc.left + 40) wrap.scrollLeft -= 14; else if (x > rc.right - 40) wrap.scrollLeft += 14;
  }
  function cancel() {
    clearTimeout(timer);
    timer = null;
    if (drag) { drag = null; over = null; clearMarks(); }
  }
  async function drop() {
    const d = drag, tgt = over;
    drag = null;
    over = null;
    clearMarks();
    dragEndAt = Date.now();
    if (!d || !tgt) return;
    const day = d.day;
    const a = cellKey(d.src.p, d.src.r), b = cellKey(tgt.p, tgt.r);
    const ca = day.cells[a], cb = day.cells[b];
    if (!ca) return;
    if (tgt.r >= day.rows) return;
    if (cb && !confirm("الخانة دي فيها " + money(cb.w) + ". تبدّل مكان الخانتين؟")) return;
    day.cells[b] = ca;
    if (cb) day.cells[a] = cb; else delete day.cells[a];
    await saveDay(day, () => {
      day.cells[a] = ca;
      if (cb) day.cells[b] = cb; else delete day.cells[b];
    });
    renderDaily();
  }

  dailyTable.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) { cancel(); return; }
    const td = e.target.closest("td.dw, td.dc");
    if (!td) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; begin(td); }, 380);
  }, { passive: true });
  dailyTable.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (drag) {
      e.preventDefault();
      hover(t.clientX, t.clientY);
    } else if (timer && Math.hypot(t.clientX - sx, t.clientY - sy) > 10) {
      clearTimeout(timer);
      timer = null;
    }
  }, { passive: false });
  dailyTable.addEventListener("touchend", (e) => {
    clearTimeout(timer);
    timer = null;
    if (drag) {
      if (e.cancelable) e.preventDefault();
      drop();
    }
  });
  dailyTable.addEventListener("touchcancel", cancel);
  dailyTable.addEventListener("contextmenu", (e) => { if (timer || drag) e.preventDefault(); });

  // بالماوس (على الكمبيوتر): اسحب مباشرة
  dailyTable.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const td = e.target.closest("td.dw, td.dc");
    if (!td) return;
    const x0 = e.clientX, y0 = e.clientY;
    const mv = (ev) => {
      if (!drag) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= 6) return;
        if (!begin(td)) { cleanup(); return; }
      }
      hover(ev.clientX, ev.clientY);
    };
    const up = () => { cleanup(); if (drag) drop(); };
    const cleanup = () => {
      document.removeEventListener("mousemove", mv);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", mv);
    document.addEventListener("mouseup", up);
  });
})();

// ----- التنقل بين الأيام -----
function stepDay(dir) {
  const i = dailyDays.findIndex(d => d.id === dailyViewId);
  const j = i + dir;
  if (j < 0 || j >= dailyDays.length) return;
  dailyViewId = dailyDays[j].id;
  renderDaily();
}

document.getElementById("daily-prev").addEventListener("click", () => stepDay(-1));
document.getElementById("daily-next").addEventListener("click", () => stepDay(1));

document.getElementById("daily-more-rows").addEventListener("click", async () => {
  const day = viewedDay();
  day.rows += 10;
  await saveDay(day, () => { day.rows -= 10; });
  renderDaily();
});

document.getElementById("daily-new-day").addEventListener("click", async () => {
  const cur = currentDay();
  const used = Object.keys(cur.cells).length;
  const msg = used
    ? "تبدأ يوم جديد؟ اليوم الحالي هيتحفظ في الأيام السابقة، والخطوط هتنتقل لليوم الجديد."
    : "اليوم الحالي لسه فاضي. تبدأ يوم جديد برضه؟";
  if (!confirm(msg)) return;
  const fresh = { date: todayStr(), rows: cur.rows, cells: {} };
  dailyDays.push(fresh);
  try {
    await putStore("daily", fresh);
  } catch (err) {
    dailyDays.pop();
    alert("لم يتم الحفظ! حاول مرة أخرى.");
    return;
  }
  dailyViewId = fresh.id;
  renderDaily();
});

// ----- الأيام السابقة -----
const dailyHistoryDialog = document.getElementById("daily-history-dialog");
const dailyHistoryList = document.getElementById("daily-history-list");

document.getElementById("daily-history").addEventListener("click", () => {
  let html = "";
  for (const d of dailyDays.slice().reverse()) {
    const t = dailyTotals(d);
    html += '<button type="button" class="hist-item" data-id="' + d.id + '"><span>' + esc(dateLabel(d.date)) +
            '</span><strong>' + money(t.grand) + "</strong></button>";
  }
  dailyHistoryList.innerHTML = html;
  dailyHistoryDialog.showModal();
});

dailyHistoryList.addEventListener("click", (e) => {
  const b = e.target.closest("button.hist-item");
  if (!b) return;
  dailyViewId = Number(b.dataset.id);
  dailyHistoryDialog.close();
  renderDaily();
});

document.getElementById("daily-history-close").addEventListener("click", () => dailyHistoryDialog.close());

// ----- قاعدة العمولة -----
const ruleDialog = document.getElementById("rule-dialog");
const ruleForm = document.getElementById("rule-form");

document.getElementById("daily-rule-btn").addEventListener("click", () => {
  document.getElementById("r-min").value = dailyRule.min;
  document.getElementById("r-unit").value = dailyRule.unit;
  document.getElementById("r-first").value = dailyRule.first;
  document.getElementById("r-step").value = dailyRule.step;
  ruleDialog.showModal();
});

document.getElementById("rule-cancel").addEventListener("click", () => ruleDialog.close());

ruleForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const vals = {
    min: Number(document.getElementById("r-min").value),
    unit: Number(document.getElementById("r-unit").value),
    first: Number(document.getElementById("r-first").value),
    step: Number(document.getElementById("r-step").value)
  };
  if (!(vals.min > 0) || !(vals.unit > 0) || !(vals.first > 0) || !(vals.step > 0)) {
    alert("كل الأرقام لازم تكون أكبر من صفر.");
    return;
  }
  const old = Object.assign({}, dailyRule);
  Object.assign(dailyRule, vals);
  try {
    await putStore("settings", dailyRule);
  } catch (err) {
    Object.assign(dailyRule, old);
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  ruleDialog.close();
});

// ----- الصوت في اليومية -----
function parseDailyVoice(text) {
  const clean = text
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  const tokens = clean.split(/\s+/).filter(Boolean).map(t => ({ orig: t, n: normAr(t) }));
  const iC = tokens.findIndex(t => t.n === "عموله" || t.n === "العموله");
  const left = (iC === -1 ? tokens : tokens.slice(0, iC)).map(t => t.orig).join(" ");
  const right = iC === -1 ? "" : tokens.slice(iC + 1).map(t => t.orig).join(" ");
  const w = parseVoice(left).amount;
  const c = right ? parseVoice(right).amount : 0;
  return { amount: w, commission: c > 0 ? c : null };
}

async function runDailyVoice(dv, heard) {
  const head = "سمعتك بتقول: " + heard + "\n\n";
  const day = viewedDay();
  const slot = nextSlot(day);
  if (!slot) {
    alert(head + "الورقة امتلت. اضغط «+10 صفوف» الأول.");
    return;
  }
  const manual = dv.commission !== null;
  const c = manual ? dv.commission : commissionFor(dv.amount, dailyRule);
  const msg = head + "تسجّل " + money(dv.amount) + " ← عمولة " + money(c) + (manual ? " (يدوي)" : "") +
              " في زوج " + (slot.p + 1) + " · صف " + (slot.r + 1) + "؟";
  if (!confirm(msg)) return;
  const key = cellKey(slot.p, slot.r);
  day.cells[key] = { w: dv.amount, c: c, manual: manual };
  await saveDay(day, () => { delete day.cells[key]; });
  renderDaily();
}
// ===== نهاية اليومية =====

// ===== قسم الخطوط =====
const linesBody = document.getElementById("lines-body");
const lineSearch = document.getElementById("line-search");
let selectedLine = null;

const STATUS_ORDER = { overdue: 0, late: 1, ok: 2, done: 3 };

function toLatinDigits(s) {
  return s
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
}

function lineByN(n) {
  return lines.find(l => l.n === n);
}

function activeAssign(n) {
  return assigns.find(a => a.lineN === n && a.status === "active");
}

function holderLabel(a) {
  const row = cashRows.find(r => r.id === a.holderId);
  if (row) {
    const nm = a.holderCol === 2 ? row.n2 : row.n1;
    if (nm) return nm + " · كاش " + a.holderCol;
  }
  return a.holderLabel || "—";
}

function sumAmounts(list) {
  return round2(list.reduce((t, e) => t + e.amount, 0));
}

function planInfo(a, dayId) {
  const entries = a.entries || [];
  const total = sumAmounts(entries);
  const dayIndex = Math.max(1, dayId - a.startDay + 1);
  const Q = a.target / a.days;
  const before = sumAmounts(entries.filter(e => e.day < dayId));
  const today = sumAmounts(entries.filter(e => e.day === dayId));
  const remaining = Math.max(0, round2(a.target - total));
  let requiredToday;
  if (a.mode === "fixed") requiredToday = Math.min(Q, Math.max(0, a.target - before));
  else if (dayIndex >= a.days) requiredToday = Math.max(0, a.target - before);
  else requiredToday = Math.max(0, Math.min(a.target, Q * dayIndex) - before);
  requiredToday = round2(requiredToday);
  const passed = Math.min(dayIndex - 1, a.days);
  const deficitBefore = Math.max(0, round2(Q * passed - before));
  const perDay = [];
  for (let i = 0; i < a.days; i++) {
    const id = a.startDay + i;
    perDay.push(sumAmounts(entries.filter(e => e.day === id)));
  }
  let status = "ok";
  if (total >= a.target) status = "done";
  else if (dayIndex > a.days) status = "overdue";
  else if (deficitBefore > 0) status = "late";
  return {
    total: total, remaining: remaining, dayIndex: dayIndex, Q: Q, before: before, today: today,
    requiredToday: requiredToday, todayLeft: Math.max(0, round2(requiredToday - today)),
    deficitBefore: deficitBefore, perDay: perDay, status: status
  };
}

function statusChip(p) {
  if (p.status === "done") return '<span class="lchip done">مكتمل</span>';
  if (p.status === "overdue") return '<span class="lchip overdue">انتهت المدة · ناقص ' + money(p.remaining) + "</span>";
  if (p.status === "late") return '<span class="lchip late">متأخر ' + money(p.deficitBefore) + "</span>";
  return '<span class="lchip ok">في الميعاد</span>';
}

function searchLines(q) {
  const t = toLatinDigits(q.trim());
  if (!t) return [];
  if (/^\d+$/.test(t)) {
    if (t.length <= 3) {
      const hit = lines.filter(l => String(l.n) === t);
      if (hit.length) return hit;
    }
    return lines.filter(l => (l.phone || "").includes(t)).slice(0, 8);
  }
  const k = normAr(t).replace(/\*/g, "");
  return lines.filter(l => normAr(l.name || "").replace(/\*/g, "").includes(k)).slice(0, 8);
}

function timeLabel(ts) {
  return new Date(ts).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
}

function lineCardHtml(l) {
  const a = activeAssign(l.n);
  let h = '<div class="lcard"><div class="lhead"><div><div class="lsmall">خط رقم</div>' +
    '<div class="lnum">' + l.n + ' <span class="lname">· ' + esc(l.name || "") + "</span></div>" +
    '<div class="lphone">' + esc(l.phone || "") + "</div></div>" +
    '<div class="lbtns"><button type="button" class="icon-btn" data-act="line-edit" data-n="' + l.n + '">تعديل</button>' +
    '<button type="button" class="icon-btn" data-act="line-close">×</button></div></div>';

  if (a) {
    const p = planInfo(a, currentDay().id);
    h += '<div class="lholder"><span>مسجّل على: <b>' + esc(holderLabel(a)) + "</b></span>" +
         '<button type="button" class="icon-btn" data-act="plan-edit" data-aid="' + a.id + '">تعديل الخطة</button></div>';
    h += '<div class="lstatus">' + statusChip(p) + "</div>";
    h += '<div class="lprog"><strong>' + money(p.total) + "</strong><span>من " + money(a.target) + "</span></div>";
    h += '<div class="lbars">';
    for (let i = 0; i < a.days; i++) {
      let cls = "future";
      if (i < p.dayIndex - 1) cls = p.perDay[i] >= p.Q ? "ok" : "short";
      else if (i === p.dayIndex - 1) cls = "now";
      const pct = Math.max(0, Math.min(100, (p.perDay[i] / p.Q) * 100));
      h += '<div class="seg ' + cls + '"><div style="width:' + pct + '%"></div></div>';
    }
    h += '</div><div class="lbarlabels">';
    for (let i = 0; i < a.days; i++) {
      const isFuture = i > p.dayIndex - 1;
      h += "<div>يوم " + (i + 1) + (i === p.dayIndex - 1 ? " (النهارده)" : "") + "<br><span>" +
           (isFuture ? "—" : money(p.perDay[i]) + " / " + money(p.Q)) + "</span></div>";
    }
    h += "</div>";
    if (p.status !== "done") {
      h += '<div class="lnote">مطلوب النهارده: <b>' + money(p.requiredToday) + "</b> · باقي: <b>" + money(p.todayLeft) + "</b>" +
           (a.mode === "fixed" ? " · وضع ثابت" : "") + "</div>";
      if (p.deficitBefore > 0 && a.mode !== "fixed") {
        h += '<div class="lnote warn">فيه ' + money(p.deficitBefore) + " ناقصين من الأيام اللي فاتت اترحّلوا لمطلوب النهارده.</div>";
      }
    }
    const list = (a.entries || []).map((e, i) => ({ e: e, i: i })).reverse();
    h += '<div class="lentries">';
    if (!list.length) h += '<div class="lempty">لسه مفيش تحصيلات</div>';
    for (const it of list) {
      h += '<div class="lentry"><span class="etime">يوم ' + (it.e.day - a.startDay + 1) + " · " + timeLabel(it.e.ts) + "</span>" +
           '<span class="eamt' + (it.e.amount < 0 ? " neg" : "") + '">' + money(it.e.amount) + "</span>" +
           '<span class="enote">' + esc(it.e.note || "") + "</span>" +
           '<button type="button" class="icon-btn" data-act="entry-edit" data-aid="' + a.id + '" data-i="' + it.i + '">تعديل</button></div>';
    }
    h += '</div><div class="lactions"><button type="button" class="main-btn" data-act="entry-add" data-aid="' + a.id + '">+ تحصيل</button></div>';
  } else {
    h += '<div class="lstatus"><span class="lchip free">غير مخصص</span></div>' +
         '<div class="lactions"><button type="button" class="main-btn" data-act="assign" data-n="' + l.n + '">تخصيص على حامل</button></div>';
    const past = assigns.filter(a => a.lineN === l.n && a.status !== "active").slice(-3).reverse();
    if (past.length) {
      h += '<div class="lhist">';
      for (const a of past) {
        h += "<div>" + esc(holderLabel(a)) + " · " + money(sumAmounts(a.entries || [])) + " من " + money(a.target) +
             (a.status === "done" ? " ✓" : " (اتقفلت)") + "</div>";
      }
      h += "</div>";
    }
  }
  return h + "</div>";
}

function activeListHtml() {
  const act = assigns.filter(a => a.status === "active");
  if (!act.length) {
    return lines.length
      ? '<div class="lempty">مفيش خطوط نشطة دلوقتي. دوّر على خط بالرقم وخصّصه.</div>'
      : '<div class="lempty">لسه مفيش خطوط. اضغط «استيراد» وحمّل ملف الخطوط، أو أضف خط بإيدك.</div>';
  }
  const dayId = currentDay().id;
  const items = act.map(a => ({ a: a, p: planInfo(a, dayId) }))
    .sort((x, y) => (STATUS_ORDER[x.p.status] - STATUS_ORDER[y.p.status]) || (y.p.deficitBefore - x.p.deficitBefore));
  const needed = round2(items.reduce((t, it) => t + it.p.requiredToday, 0));
  const got = round2(items.reduce((t, it) => t + it.p.today, 0));
  let h = '<div class="lsum"><div><span>مطلوب النهارده من كل الخطوط</span><strong>' + money(needed) +
          "</strong></div><div><span>اتحصّل النهارده</span><strong>" + money(got) + "</strong></div></div>" +
          '<div class="lsection">الخطوط النشطة (' + items.length + ")</div>";
  for (const it of items) {
    const l = lineByN(it.a.lineN);
    h += '<button type="button" class="lrow" data-act="open-line" data-n="' + it.a.lineN + '">' +
         '<span class="rnum">' + it.a.lineN + "</span><span class=\"rname\">" + esc(holderLabel(it.a)) + "</span>" +
         '<span class="rprog ' + it.p.status + '">' + money(it.p.total) + " / " + money(it.a.target) + "</span></button>";
  }
  return h;
}

function renderLines() {
  const q = lineSearch.value.trim();
  const res = q ? searchLines(q) : [];
  if (q && res.length === 1) selectedLine = res[0].n;
  let h = "";
  if (q && res.length === 0) h += '<div class="lempty">مفيش خط بالرقم أو الاسم ده.</div>';
  if (q && res.length > 1) {
    h += '<div class="lresults">';
    for (const l of res) {
      h += '<button type="button" class="lres" data-act="open-line" data-n="' + l.n + '"><b>' + l.n + "</b><span>" +
           esc(l.name || "") + "</span><small>" + esc(l.phone || "") + "</small></button>";
    }
    h += "</div>";
  }
  const sel = selectedLine !== null ? lineByN(selectedLine) : null;
  if (sel && (!q || res.length <= 1 || res.some(l => l.n === sel.n))) h += lineCardHtml(sel);
  h += activeListHtml();
  linesBody.innerHTML = h;
}

lineSearch.addEventListener("input", () => {
  selectedLine = null;
  renderLines();
});

// ----- نافذة التخصيص / تعديل الخطة -----
const assignDialog = document.getElementById("assign-dialog");
const assignForm = document.getElementById("assign-form");
const assignTitle = document.getElementById("assign-title");
const laHolder = document.getElementById("la-holder");
const laTarget = document.getElementById("la-target");
const laDays = document.getElementById("la-days");
const laMode = document.getElementById("la-mode");
const laEnd = document.getElementById("la-end");
let assignEditing = null;

function holderOptionsHtml(selectedValue) {
  let h = "";
  for (const r of cashRows) {
    for (const c of [1, 2]) {
      const nm = c === 1 ? r.n1 : r.n2;
      if (!nm) continue;
      const v = r.id + ":" + c;
      h += '<option value="' + v + '"' + (v === selectedValue ? " selected" : "") + ">" + esc(nm) + " · كاش " + c + "</option>";
    }
  }
  return h;
}

function openAssignDialog(a, lineN) {
  assignEditing = a ? { a: a } : { lineN: lineN };
  assignTitle.textContent = a ? "تعديل الخطة · خط " + a.lineN : "تخصيص خط " + lineN;
  laHolder.innerHTML = holderOptionsHtml(a ? a.holderId + ":" + a.holderCol : "");
  laTarget.value = a ? a.target : lineDefaults.target;
  laDays.value = a ? a.days : lineDefaults.days;
  laMode.value = a ? a.mode : "carry";
  laEnd.hidden = !a;
  assignDialog.showModal();
}

document.getElementById("la-cancel").addEventListener("click", () => assignDialog.close());

laEnd.addEventListener("click", async () => {
  if (!assignEditing || !assignEditing.a) return;
  const a = assignEditing.a;
  if (!confirm("تنهي خطة الخط " + a.lineN + "؟ مبلغه هيتشال من كاش الحامل، والتحصيلات هتفضل محفوظة في سجل الخط.")) return;
  const old = a.status;
  const hRow = cashRows.find(r => r.id === a.holderId);
  const oldManual = hRow ? hRow["c" + a.holderCol] : null;
  if (hRow) {
    const shown = cashValue(hRow, a.holderCol);
    a.status = "closed";
    const want = Math.max(0, round2(shown - sumAmounts(a.entries || [])));
    hRow["c" + a.holderCol] = round2(want - autoCash(hRow, a.holderCol));
  } else a.status = "closed";
  try {
    await putStore("assigns", a);
    if (hRow) await putStore("cash", hRow);
  } catch (e) {
    a.status = old;
    if (hRow) hRow["c" + a.holderCol] = oldManual;
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  assignDialog.close();
  renderLines();
});

assignForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!assignEditing) return;
  const target = Number(laTarget.value);
  const days = Math.floor(Number(laDays.value));
  const [hid, hcol] = laHolder.value.split(":").map(Number);
  if (!hid || !(target > 0) || !(days >= 1)) {
    alert("اختار الحامل واكتب المستهدف وعدد الأيام صح.");
    return;
  }
  const row = cashRows.find(r => r.id === hid);
  const label = row ? ((hcol === 2 ? row.n2 : row.n1) + " · كاش " + hcol) : "";
  if (assignEditing.a) {
    const a = assignEditing.a;
    const backup = JSON.stringify(a);
    if (a.holderId !== hid || a.holderCol !== hcol) {
      a.history = a.history || [];
      a.history.push({ ts: Date.now(), from: a.holderLabel, to: label });
    }
    a.holderId = hid; a.holderCol = hcol; a.holderLabel = label;
    a.target = target; a.days = days; a.mode = laMode.value;
    refreshStatus(a);
    try {
      await putStore("assigns", a);
    } catch (err) {
      Object.assign(a, JSON.parse(backup));
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  } else {
    const n = assignEditing.lineN;
    if (activeAssign(n)) {
      alert("الخط ده متخصص بالفعل.");
      return;
    }
    const day = currentDay();
    const a = {
      lineN: n, holderId: hid, holderCol: hcol, holderLabel: label, target: target, days: days,
      mode: laMode.value, startDay: day.id, startDate: day.date, status: "active", entries: [], history: []
    };
    assigns.push(a);
    try {
      await putStore("assigns", a);
    } catch (err) {
      assigns.pop();
      alert("لم يتم الحفظ! حاول مرة أخرى.");
    }
  }
  assignDialog.close();
  renderLines();
});

function refreshStatus(a) {
  if (a.status === "closed") return;
  a.status = sumAmounts(a.entries || []) >= a.target ? "done" : "active";
}

// ----- نافذة التحصيل -----
const entryDialog = document.getElementById("entry-dialog");
const entryForm = document.getElementById("entry-form");
const entryTitle = document.getElementById("entry-title");
const leAmount = document.getElementById("le-amount");
const leNote = document.getElementById("le-note");
const leDelete = document.getElementById("le-delete");
let entryEditing = null;

function openEntryDialog(a, idx) {
  entryEditing = { a: a, idx: idx };
  const e = idx >= 0 ? a.entries[idx] : null;
  entryTitle.textContent = e ? "تعديل تحصيل · خط " + a.lineN : "تحصيل جديد · خط " + a.lineN;
  leAmount.value = e ? e.amount : "";
  leNote.value = e ? (e.note || "") : "";
  leDelete.hidden = !e;
  entryDialog.showModal();
  leAmount.focus();
}

async function saveAssign(a, undo) {
  try {
    await putStore("assigns", a);
  } catch (e) {
    undo();
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
}

async function addLineEntry(a, amount, note) {
  const snapshot = JSON.stringify(a);
  a.entries.push({ day: currentDay().id, amount: amount, ts: Date.now(), note: note || "" });
  refreshStatus(a);
  await saveAssign(a, () => Object.assign(a, JSON.parse(snapshot)));
}

document.getElementById("le-cancel").addEventListener("click", () => entryDialog.close());

leDelete.addEventListener("click", async () => {
  if (!entryEditing || entryEditing.idx < 0) return;
  if (!confirm("تحذف التحصيل ده؟")) return;
  const a = entryEditing.a;
  const snapshot = JSON.stringify(a);
  a.entries.splice(entryEditing.idx, 1);
  refreshStatus(a);
  await saveAssign(a, () => Object.assign(a, JSON.parse(snapshot)));
  entryDialog.close();
  renderLines();
});

entryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!entryEditing) return;
  const amount = Number(leAmount.value);
  if (leAmount.value.trim() === "" || !Number.isFinite(amount) || amount === 0) {
    alert("اكتب مبلغ صحيح (ممكن يبقى بالسالب للتصحيح).");
    return;
  }
  const a = entryEditing.a;
  const note = leNote.value.trim();
  if (entryEditing.idx >= 0) {
    const snapshot = JSON.stringify(a);
    a.entries[entryEditing.idx].amount = amount;
    a.entries[entryEditing.idx].note = note;
    refreshStatus(a);
    await saveAssign(a, () => Object.assign(a, JSON.parse(snapshot)));
  } else {
    await addLineEntry(a, amount, note);
  }
  entryDialog.close();
  renderLines();
});

// ----- إضافة / تعديل خط -----
const lineDialog = document.getElementById("line-dialog");
const lineForm = document.getElementById("line-form");
const lmN = document.getElementById("lm-n");
const lmName = document.getElementById("lm-name");
const lmPhone = document.getElementById("lm-phone");
let lineEditing = null;

function openLineEdit(n) {
  const l = n !== null ? lineByN(n) : null;
  lineEditing = l;
  document.getElementById("line-dlg-title").textContent = l ? "تعديل خط " + l.n : "خط جديد";
  lmN.value = l ? l.n : (lines.reduce((m, x) => Math.max(m, x.n), 0) + 1);
  lmN.readOnly = !!l;
  lmName.value = l ? l.name : "";
  lmPhone.value = l ? l.phone : "";
  lineDialog.showModal();
  lmName.focus();
}

document.getElementById("line-add-btn").addEventListener("click", () => openLineEdit(null));
document.getElementById("lm-cancel").addEventListener("click", () => lineDialog.close());

lineForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = Math.floor(Number(lmN.value));
  const name = lmName.value.trim();
  const phone = toLatinDigits(lmPhone.value.trim());
  if (!(n >= 1) || !name) {
    alert("اكتب رقم الخط والاسم.");
    return;
  }
  if (!lineEditing && lineByN(n)) {
    alert("رقم الخط ده موجود بالفعل.");
    return;
  }
  const rec = { n: n, name: name, phone: phone };
  const old = lineEditing ? Object.assign({}, lineEditing) : null;
  if (lineEditing) Object.assign(lineEditing, rec);
  else { lines.push(rec); lines.sort((a, b) => a.n - b.n); }
  try {
    await putStore("lines", rec);
  } catch (err) {
    if (lineEditing) Object.assign(lineEditing, old);
    else lines.splice(lines.indexOf(rec), 1);
    alert("لم يتم الحفظ! حاول مرة أخرى.");
  }
  lineDialog.close();
  selectedLine = n;
  renderLines();
});

// ----- استيراد الخطوط من ملف -----
const lineImportBtn = document.getElementById("line-import-btn");
const lineImportFile = document.getElementById("line-import-file");

function putMany(storeName, items) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const it of items) store.put(it);
    tx.oncomplete = () => { resolve(); markChanged(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

lineImportBtn.addEventListener("click", () => lineImportFile.click());

lineImportFile.addEventListener("change", (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (event) => {
    restoring = true;
    try {
      let arr = JSON.parse(event.target.result);
      if (!Array.isArray(arr) && arr && Array.isArray(arr.lines)) arr = arr.lines;
      if (!Array.isArray(arr)) throw new Error("bad");
      const clean = [];
      for (const x of arr) {
        const n = Math.floor(Number(x.n));
        if (!(n >= 1) || !x.name) continue;
        clean.push({ n: n, name: String(x.name), phone: toLatinDigits(String(x.phone || "")) });
      }
      if (!clean.length) throw new Error("empty");
      await putMany("lines", clean);
      let added = 0, updated = 0;
      for (const c of clean) {
        const ex = lineByN(c.n);
        if (ex) { Object.assign(ex, c); updated++; } else { lines.push(c); added++; }
      }
      lines.sort((a, b) => a.n - b.n);
      alert("تم استيراد الخطوط: جديد " + added + "، متحدّث " + updated + ".");
      renderLines();
    } catch (err) {
      alert("الملف ده مش ملف خطوط صالح.");
    } finally {
      restoring = false;
      lineImportFile.value = "";
    }
  };
  reader.readAsText(file);
});

linesBody.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  const n = Number(b.dataset.n);
  const a = b.dataset.aid ? assigns.find(x => x.id === Number(b.dataset.aid)) : null;
  if (act === "open-line") { selectedLine = n; renderLines(); }
  else if (act === "line-close") { selectedLine = null; lineSearch.value = ""; renderLines(); }
  else if (act === "line-edit") openLineEdit(n);
  else if (act === "assign") openAssignDialog(null, n);
  else if (act === "plan-edit" && a) openAssignDialog(a);
  else if (act === "entry-add" && a) openEntryDialog(a, -1);
  else if (act === "entry-edit" && a) openEntryDialog(a, Number(b.dataset.i));
});

// ----- الصوت للخطوط -----
function parseLineCommand(text, startsOnly) {
  const clean = toLatinDigits(text);
  const tokens = clean.split(/\s+/).filter(Boolean).map(t => ({ orig: t, n: normAr(t) }));
  const i = tokens.findIndex((t, idx) => (t.n === "خط" || t.n === "الخط") && idx + 1 < tokens.length && /^\d+$/.test(tokens[idx + 1].n));
  if (i === -1) return null;
  if (startsOnly && i !== 0) return null;
  const n = Number(tokens[i + 1].n);
  const rest = tokens.filter((t, idx) => idx !== i && idx !== i + 1).map(t => t.orig).join(" ");
  return { n: n, amount: rest ? parseVoice(rest).amount : 0 };
}

async function runLineCommand(cmd, heard) {
  const head = "سمعتك بتقول: " + heard + "\n\n";
  showView("lines");
  lineSearch.value = String(cmd.n);
  selectedLine = null;
  const l = lineByN(cmd.n);
  renderLines();
  if (!l) {
    alert(head + "مفيش خط برقم " + cmd.n + ".");
    return;
  }
  if (!(cmd.amount > 0)) return;
  const a = activeAssign(cmd.n);
  if (!a) {
    alert(head + "الخط " + cmd.n + " مش متخصص على حامل. خصّصه الأول.");
    return;
  }
  if (!confirm(head + "تسجّل تحصيل " + money(cmd.amount) + " على خط " + cmd.n + " (" + holderLabel(a) + ")؟")) return;
  await addLineEntry(a, cmd.amount, "");
  renderLines();
}
// ===== نهاية الخطوط =====

const btnMic = document.getElementById("btn-mic");
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = 'ar-EG';
  recognition.interimResults = false;

  btnMic.addEventListener("click", () => {
    try {
      recognition.start();
      btnMic.style.backgroundColor = "#e74c3c";
      btnMic.textContent = "بيسمعك...";
    } catch (e) {
      recognition.stop();
    }
  });

  recognition.onresult = (event) => {
    const text = event.results[0][0].transcript.trim();
    btnMic.style.backgroundColor = "";
    btnMic.textContent = "🎙️";

    const cmd = parseCommand(text);
    if (cmd) {
      runDeleteCommand(cmd, text);
      return;
    }

    const section = parseSectionCommand(text);
    if (section) {
      runSectionCommand(section, text);
      return;
    }

    const lineCmd = parseLineCommand(text, currentView !== "lines");
    if (lineCmd) {
      runLineCommand(lineCmd, text);
      return;
    }

    if (currentView === "daily") {
      const dv = parseDailyVoice(text);
      if (dv.amount > 0) {
        runDailyVoice(dv, text);
        return;
      }
    }

    const multi = splitMulti(text);
    if (multi) {
      runMulti(multi, text);
      return;
    }

    const res = parseVoice(text);
    if (res.book && res.book !== currentBook) switchBook(res.book);
    openAddDialog(res.name, res.amount, text);
  };

  recognition.onerror = () => {
    btnMic.style.backgroundColor = "";
    btnMic.textContent = "🎙️";
    alert("لم يتم التعرف على الصوت، حاوِل مرة أخرى.");
  };

  recognition.onend = () => {
    btnMic.style.backgroundColor = "";
    btnMic.textContent = "🎙️";
  };
} else {
  btnMic.addEventListener("click", () => {
    alert("المتصفح ده لا يدعم التسجيل الصوتي.");
  });
}

tabIn.addEventListener("click", () => switchBook("in"));
tabOut.addEventListener("click", () => switchBook("out"));
searchBox.addEventListener("input", render);

async function start() {
  try {
    db = await openDB();
    const all = await loadAll();
    for (const p of all) data[p.book].push(p);
    cashRows = await loadCash();
    closing = await loadClosing();
    treasury = await loadSetting("treasury", treasury);
    if (!treasury.d) treasury.d = {};
    dailyRule = await loadSetting("dailyRule", dailyRule);
    lineDefaults = await loadSetting("lineDefaults", lineDefaults);
    dailyDays = (await loadAllFrom("daily")).sort((a, b) => a.id - b.id);
    lines = (await loadAllFrom("lines")).sort((a, b) => a.n - b.n);
    assigns = await loadAllFrom("assigns");
    await ensureDay();
    dailyViewId = currentDay() ? currentDay().id : null;
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist();
    }
  } catch (e) {
    alert("المتصفح ده مش قادر يشغّل الحفظ المحلي.");
  }
  render();
}

start().then(() => { try { logSnap = logState(); } catch (e) {} });

// ===== النسخ الاحتياطي التلقائي =====
const BACKUP_TIME_KEY = "daftar-last-backup";
const BACKUP_DIRTY_KEY = "daftar-dirty";

function backupDayKey(d) {
  return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
}

function backupStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
         "_" + p(d.getHours()) + "-" + p(d.getMinutes());
}

function updateBackupStatus() {
  const el = document.getElementById("backup-status");
  if (!el) return;
  let last = 0, dirty = false;
  try {
    last = Number(localStorage.getItem(BACKUP_TIME_KEY) || 0);
    dirty = localStorage.getItem(BACKUP_DIRTY_KEY) === "1";
  } catch (e) {}
  let msg;
  if (!last) {
    msg = "لسه مفيش نسخة احتياطية";
  } else {
    msg = "آخر نسخة احتياطية: " + new Date(last).toLocaleString("ar-EG", {
      day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
    });
  }
  if (dirty) msg += " (فيه تعديلات بعدها)";
  try {
    const sh = Number(localStorage.getItem(DRIVE_TIME_KEY) || 0);
    if (sh) msg += " · آخر مشاركة للدرايف: " + new Date(sh).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch (e) {}
  el.textContent = msg;
}

function buildBackup() {
  return {
    app: "daftar",
    date: getDateString(),
    in: data.in.filter(p => p.ops.length > 0),
    out: data.out.filter(p => p.ops.length > 0),
    cash: cashRows.map(r => ({ id: r.id, name: r.n1, n1: r.n1, n2: r.n2, c1: r.c1, c2: r.c2, order: r.order })),
    closing: { treasury: closing.treasury, balance: closing.balance, prev: closing.prev || 0 },
    treasury: { d: Object.assign({}, treasury.d) },
    daily: dailyDays,
    lines: lines,
    assigns: assigns,
    dailyRule: { min: dailyRule.min, unit: dailyRule.unit, first: dailyRule.first, step: dailyRule.step },
    lineDefaults: { target: lineDefaults.target, days: lineDefaults.days },
    oplog: readLog()
  };
}

function markBackupDone() {
  try {
    localStorage.setItem(BACKUP_TIME_KEY, String(Date.now()));
    localStorage.removeItem(BACKUP_DIRTY_KEY);
  } catch (e) {}
  updateBackupStatus();
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(buildBackup())], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "daftar-backup-" + backupStamp() + ".json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  markBackupDone();
}

// مشاركة النسخة (Drive وغيره) من قايمة المشاركة في الموبايل
const DRIVE_TIME_KEY = "daftar-last-share";
async function shareBackup() {
  const json = JSON.stringify(buildBackup());
  const stamp = backupStamp();
  try {
    if (navigator.share && navigator.canShare) {
      let file = new File([json], "daftar-backup-" + stamp + ".json", { type: "application/json" });
      if (!navigator.canShare({ files: [file] })) {
        file = new File([json], "daftar-backup-" + stamp + ".txt", { type: "text/plain" });
      }
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "نسخة دفتر الاحتياطية " + stamp });
        try { localStorage.setItem(DRIVE_TIME_KEY, String(Date.now())); } catch (e) {}
        markBackupDone();
        return;
      }
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  downloadBackup();
  alert("جهازك مش بيدعم المشاركة المباشرة، فنزّلتُ النسخة على الموبايل. افتح Drive وارفع ملف daftar-backup من التنزيلات.");
}

function autoBackupIfNeeded() {
  if (restoring) return;
  try {
    if (localStorage.getItem(BACKUP_DIRTY_KEY) !== "1") return;
    const last = Number(localStorage.getItem(BACKUP_TIME_KEY) || 0);
    // نسخة واحدة في اليوم: لو آخر نسخة كانت النهاردة مفيش نسخة تانية
    if (last && backupDayKey(new Date(last)) === backupDayKey(new Date())) return;
    downloadBackup();
  } catch (e) {}
}

function markChanged() {
  try { logChanges(); } catch (e) {}
  try { localStorage.setItem(BACKUP_DIRTY_KEY, "1"); } catch (e) {}
  updateBackupStatus();
  autoBackupIfNeeded();
}

document.getElementById("btn-backup").addEventListener("click", downloadBackup);
updateBackupStatus();
// أول فتح للتطبيق في يوم جديد: لو فيه تعديلات من بعد آخر نسخة تتعمل نسخة
setTimeout(autoBackupIfNeeded, 4000);

// ===== سجل العمليات =====
const OPLOG_KEY = "daftar-oplog";
const OPLOG_MAX = 4000;
let logSnap = null;

function readLog() {
  try {
    const v = JSON.parse(localStorage.getItem(OPLOG_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}

function writeLog(list) {
  let l = list.length > OPLOG_MAX ? list.slice(list.length - OPLOG_MAX) : list;
  for (let i = 0; i < 4; i++) {
    try { localStorage.setItem(OPLOG_KEY, JSON.stringify(l)); return; }
    catch (e) { l = l.slice(Math.floor(l.length / 4)); }
  }
}

function logState() {
  const S = { ledger: {}, cash: {}, closing: null, daily: {}, lines: {}, assigns: {} };
  for (const b of ["in", "out"]) {
    for (const p of data[b]) S.ledger[b + "|" + p.id] = { b: b, name: p.name, ops: (p.ops || []).slice() };
  }
  for (const r of cashRows) S.cash[r.id] = { n1: r.n1 || "", n2: r.n2 || "", v1: cashValue(r, 1), v2: cashValue(r, 2) };
  S.closing = { treasury: closing.treasury, balance: closing.balance, prev: closing.prev || 0 };
  S.treasury = {};
  for (const d of TREASURY_DENOMS) S.treasury[d] = treasuryAmt(d);
  for (const d of dailyDays) S.daily[d.id] = { date: d.date, cells: JSON.parse(JSON.stringify(d.cells || {})) };
  for (const l of lines) S.lines[l.n] = { name: l.name, phone: l.phone };
  for (const a of assigns) {
    const key = a.id !== undefined ? a.id : ("n" + a.lineN + "_" + a.startDay);
    S.assigns[key] = {
      lineN: a.lineN, status: a.status, target: a.target,
      holder: holderLabel(a),
      entries: (a.entries || []).map(e => ({ ts: e.ts, amount: e.amount, note: e.note || "" }))
    };
  }
  return S;
}

function multisetDiff(a, b) {
  const rest = b.slice();
  const out = [];
  for (const x of a) {
    const i = rest.indexOf(x);
    if (i >= 0) rest.splice(i, 1); else out.push(x);
  }
  return out;
}

function diffLog(o, n) {
  const out = [];
  const add = (view, msg) => out.push({ v: view, m: msg });
  // الداخل والخارج
  for (const k of Object.keys(n.ledger)) {
    const cur = n.ledger[k], prev = o.ledger[k], title = VIEW_TITLES[cur.b];
    if (!prev) {
      if (!cur.ops.length) add(cur.b, "إضافة اسم جديد: " + cur.name);
      for (const x of cur.ops) add(cur.b, "إضافة عملية " + money(x) + " على " + cur.name + " (اسم جديد)");
      continue;
    }
    if (prev.name !== cur.name) add(cur.b, "تعديل اسم: " + prev.name + " ← " + cur.name);
    const pa = prev.ops, ca = cur.ops;
    if (pa.length === ca.length) {
      for (let i = 0; i < ca.length; i++) if (pa[i] !== ca[i]) add(cur.b, "تعديل عملية على " + cur.name + ": " + money(pa[i]) + " ← " + money(ca[i]));
    } else {
      const removed = multisetDiff(pa, ca), added = multisetDiff(ca, pa);
      for (const x of removed) add(cur.b, "حذف عملية " + money(x) + " من " + cur.name);
      for (const x of added) add(cur.b, "إضافة عملية " + money(x) + " على " + cur.name);
    }
  }
  for (const k of Object.keys(o.ledger)) {
    if (!n.ledger[k]) {
      const prev = o.ledger[k];
      add(prev.b, "حذف اسم: " + prev.name + (prev.ops.length ? " (إجمالي " + money(sum(prev.ops)) + ")" : ""));
    }
  }
  // الكاش
  for (const k of Object.keys(n.cash)) {
    const cur = n.cash[k], prev = o.cash[k];
    if (!prev) { add("cash", "إضافة صف في الكاش: " + (cur.n1 || cur.n2 || "(فاضي)")); continue; }
    for (const col of [1, 2]) {
      const nm = cur["n" + col] || prev["n" + col] || "(فاضي)";
      if (prev["n" + col] !== cur["n" + col]) add("cash", "تعديل اسم الخط " + col + ": " + (prev["n" + col] || "(فاضي)") + " ← " + (cur["n" + col] || "(فاضي)"));
      if (prev["v" + col] !== cur["v" + col]) add("cash", "كاش " + nm + " " + col + ": " + money(prev["v" + col]) + " ← " + money(cur["v" + col]));
    }
  }
  for (const k of Object.keys(o.cash)) if (!n.cash[k]) add("cash", "حذف صف من الكاش: " + (o.cash[k].n1 || o.cash[k].n2 || "(فاضي)"));
  // التقفيل
  const labels = { treasury: "الخزنة", balance: "الرصيد", prev: "التقفيل السابق" };
  for (const f of ["treasury", "balance", "prev"]) {
    if (o.closing && o.closing[f] !== n.closing[f]) add("closing", labels[f] + ": " + money(o.closing[f]) + " ← " + money(n.closing[f]));
  }
  // الخزنة
  for (const d of TREASURY_DENOMS) {
    const x = (o.treasury && o.treasury[d]) || 0, y = (n.treasury && n.treasury[d]) || 0;
    if (x !== y) add("treasury", "الخزنة فئة " + d + ": " + money(x) + " ← " + money(y));
  }
  // اليومية
  for (const id of Object.keys(n.daily)) {
    const cur = n.daily[id], prev = o.daily[id];
    if (!prev) { add("daily", "يوم جديد في اليومية: " + cur.date); continue; }
    const keys = new Set(Object.keys(cur.cells).concat(Object.keys(prev.cells)));
    for (const key of keys) {
      const c = cur.cells[key], p = prev.cells[key];
      const parts = String(key).split(/[_:|,-]/);
      const where = parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1]) ? " (عمود " + (Number(parts[0]) + 1) + "، صف " + (Number(parts[1]) + 1) + ")" : "";
      if (c && !p) add("daily", "اليومية: إضافة " + money(c.w) + " بعمولة " + money(c.c) + where);
      else if (!c && p) add("daily", "اليومية: حذف " + money(p.w) + where);
      else if (c && p && (c.w !== p.w || c.c !== p.c)) add("daily", "اليومية: تعديل " + money(p.w) + " ← " + money(c.w) + "، العمولة " + money(p.c) + " ← " + money(c.c) + where);
    }
  }
  // الخطوط
  for (const k of Object.keys(n.lines)) {
    const cur = n.lines[k], prev = o.lines[k];
    if (!prev) add("lines", "إضافة خط " + k + ": " + cur.name);
    else if (prev.name !== cur.name || prev.phone !== cur.phone) add("lines", "تعديل بيانات خط " + k + ": " + prev.name + " ← " + cur.name);
  }
  for (const k of Object.keys(o.lines)) if (!n.lines[k]) add("lines", "حذف خط " + k + ": " + o.lines[k].name);
  for (const k of Object.keys(n.assigns)) {
    const cur = n.assigns[k], prev = o.assigns[k];
    const ln = "خط " + cur.lineN;
    if (!prev) { add("lines", ln + " اتخصص على " + cur.holder + " (مستهدف " + money(cur.target) + ")"); continue; }
    if (prev.holder !== cur.holder) add("lines", ln + " اتنقل من " + prev.holder + " إلى " + cur.holder);
    if (prev.status !== cur.status && cur.status === "closed") add("lines", "إنهاء خطة " + ln);
    else if (prev.status !== cur.status) add("lines", ln + ": الحالة " + prev.status + " ← " + cur.status);
    const pe = {}; prev.entries.forEach(e => { pe[e.ts] = e; });
    const ce = {}; cur.entries.forEach(e => { ce[e.ts] = e; });
    for (const e of cur.entries) {
      if (!pe[e.ts]) add("lines", "تحصيل على " + ln + ": " + money(e.amount) + (e.note ? " (" + e.note + ")" : ""));
      else if (pe[e.ts].amount !== e.amount) add("lines", "تعديل تحصيل على " + ln + ": " + money(pe[e.ts].amount) + " ← " + money(e.amount));
    }
    for (const e of prev.entries) if (!ce[e.ts]) add("lines", "حذف تحصيل " + money(e.amount) + " من " + ln);
  }
  for (const k of Object.keys(o.assigns)) if (!n.assigns[k]) add("lines", "حذف تخصيص " + "خط " + o.assigns[k].lineN);
  return out;
}

function logChanges() {
  if (restoring) return;
  const cur = logState();
  if (!logSnap) { logSnap = cur; return; }
  let entries = diffLog(logSnap, cur);
  logSnap = cur;
  if (!entries.length) return;
  const t = Date.now();
  if (entries.length > 40) entries = [{ v: "all", m: "تغيير كبير دفعة واحدة (" + entries.length + " تعديل) - غالبا استعادة أو استيراد" }];
  const list = readLog();
  for (const e of entries) list.push({ t: t, v: e.v, m: e.m });
  writeLog(list);
}

function logRestoreDone() {
  try {
    logSnap = logState();
    const list = readLog();
    list.push({ t: Date.now(), v: "all", m: "استعادة نسخة احتياطية" });
    writeLog(list);
  } catch (e) {}
}

// نافذة السجل (بتتبني من الكود)
let logDlg = null;
function openLogDialog() {
  if (!logDlg) {
    logDlg = document.createElement("dialog");
    logDlg.id = "oplog-dialog";
    logDlg.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
        '<strong style="font-size:18px">🕘 سجل العمليات</strong>' +
        '<button type="button" id="oplog-close" style="font-size:18px;padding:2px 10px">✕</button></div>' +
      '<input id="oplog-search" type="search" placeholder="ابحث بالاسم أو المبلغ أو القسم" style="width:100%;box-sizing:border-box;padding:8px;font-size:16px;margin-bottom:8px">' +
      '<div id="oplog-list" style="overflow:auto;max-height:62vh"></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px">' +
        '<small id="oplog-count"></small>' +
        '<button type="button" id="oplog-clear" style="padding:6px 10px">مسح السجل</button></div>';
    document.body.appendChild(logDlg);
    const dark = (() => {
      const c = (getComputedStyle(document.body).color.match(/\d+/g) || [0, 0, 0]).map(Number);
      return (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) > 140;
    })();
    logDlg.style.cssText = "width:min(94vw,560px);max-height:88vh;border-radius:14px;padding:14px;border:1px solid #8884;direction:rtl;" +
      (dark ? "background:#161b26;color:#e8ecf4" : "background:#fff;color:#111");
    logDlg.querySelector("#oplog-close").addEventListener("click", () => logDlg.close());
    logDlg.querySelector("#oplog-search").addEventListener("input", renderLogList);
    logDlg.querySelector("#oplog-clear").addEventListener("click", () => {
      if (!confirm("تمسح كل سجل العمليات؟ ده مش بيمسح بياناتك، السجل بس.")) return;
      writeLog([]);
      renderLogList();
    });
  }
  logDlg.querySelector("#oplog-search").value = "";
  renderLogList();
  logDlg.showModal();
}

function renderLogList() {
  const q = normAr(logDlg.querySelector("#oplog-search").value || "");
  const all = readLog().slice().reverse();
  const hit = q ? all.filter(e => normAr((VIEW_TITLES[e.v] || "") + " " + e.m).includes(q)) : all;
  const shown = hit.slice(0, 300);
  let html = "", lastDay = "";
  for (const e of shown) {
    const d = new Date(e.t);
    const dayTxt = d.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
    if (dayTxt !== lastDay) {
      html += '<div style="margin:10px 0 4px;font-weight:700;opacity:.8">' + esc(dayTxt) + "</div>";
      lastDay = dayTxt;
    }
    const tm = d.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
    const sec = VIEW_TITLES[e.v] ? '<span style="font-size:12px;border:1px solid #8886;border-radius:8px;padding:0 6px;margin-inline-start:6px">' + esc(VIEW_TITLES[e.v]) + "</span>" : "";
    html += '<div style="padding:6px 0;border-bottom:1px solid #8883;font-size:15px"><span style="opacity:.7;font-size:13px">' + esc(tm) + "</span>" + sec +
            '<div style="margin-top:2px">' + esc(e.m) + "</div></div>";
  }
  if (!shown.length) html = '<div style="padding:18px;text-align:center;opacity:.7">لا توجد عمليات مسجلة' + (q ? " بالبحث ده" : " لسه") + "</div>";
  logDlg.querySelector("#oplog-list").innerHTML = html;
  logDlg.querySelector("#oplog-count").textContent = hit.length + " عملية" + (hit.length > shown.length ? " (بيظهر آخر 300)" : "");
}

// زرارين جداد جنب زرار النسخة الاحتياطية
(function addExtraButtons() {
  const ref = document.getElementById("btn-backup");
  if (!ref) return;
  const mk = (id, txt, fn) => {
    const b = document.createElement("button");
    b.id = id;
    b.type = "button";
    b.className = ref.className;
    b.textContent = txt;
    b.addEventListener("click", fn);
    return b;
  };
  const logBtn = mk("btn-oplog", "🕘 السجل", openLogDialog);
  const shareBtn = mk("btn-share-backup", "☁️ درايف", shareBackup);
  ref.insertAdjacentElement("afterend", shareBtn);
  shareBtn.insertAdjacentElement("afterend", logBtn);
  // ملف الاستعادة يقبل أي امتداد (json أو txt)
  const fi = document.getElementById("file-import");
  if (fi) fi.removeAttribute("accept");
})();
// ===== نهاية النسخ الاحتياطي التلقائي =====

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

// ----- الوضع الفاتح / الداكن -----
(function () {
  const KEY = "daftar-theme";
  function apply(t) {
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    const dark = t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const b = document.getElementById("btn-theme");
    if (b) b.textContent = dark ? "☀️" : "🌙";
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = dark ? "#0b1220" : "#0f766e";
  }
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  apply(saved);
  const b = document.getElementById("btn-theme");
  if (b) b.addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch (e) {}
    apply(next);
  });
})();

// ----- دوك التابات العائم -----
(function () {
  const menu = document.getElementById("tabs-menu");
  if (!menu) return;
  const ind = document.createElement("span");
  ind.className = "dock-ind";
  ind.style.transition = "none";
  menu.appendChild(ind);
  function place() {
    const act = menu.querySelector(".tab.active") || menu.querySelector(".tab");
    if (!act) return;
    ind.style.left = act.offsetLeft + "px";
    ind.style.width = act.offsetWidth + "px";
  }
  place();
  setTimeout(() => { place(); ind.style.transition = ""; }, 120);
  new MutationObserver(place).observe(menu, { attributes: true, subtree: true, attributeFilter: ["class"] });
  window.addEventListener("resize", place);
})();

// ----- تكبير وتصغير اليومية بصباعين -----
(function () {
  const wrap = document.querySelector(".daily-wrap");
  const tbl = document.getElementById("daily-table");
  if (!wrap || !tbl) return;
  const KEY = "daftar-daily-zoom";
  let scale = 1;
  try { scale = Number(localStorage.getItem(KEY)) || 1; } catch (e) {}
  const clamp = v => Math.min(2, Math.max(0.3, v));
  function apply(v, keepPos) {
    const mx = wrap.scrollWidth - wrap.clientWidth, my = wrap.scrollHeight - wrap.clientHeight;
    const fx = mx > 0 ? wrap.scrollLeft / mx : 0, fy = my > 0 ? wrap.scrollTop / my : 0;
    scale = clamp(v);
    tbl.style.zoom = scale;
    if (keepPos) {
      const nx = wrap.scrollWidth - wrap.clientWidth, ny = wrap.scrollHeight - wrap.clientHeight;
      if (nx > 0) wrap.scrollLeft = fx * nx;
      if (ny > 0) wrap.scrollTop = fy * ny;
    }
  }
  apply(scale, false);
  let d0 = 0, s0 = 1;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  wrap.addEventListener("touchstart", e => {
    if (e.touches.length === 2) { d0 = dist(e.touches); s0 = scale; }
  }, { passive: true });
  wrap.addEventListener("touchmove", e => {
    if (e.touches.length === 2 && d0 > 0) {
      e.preventDefault();
      apply(s0 * dist(e.touches) / d0, true);
    }
  }, { passive: false });
  wrap.addEventListener("touchend", e => {
    if (d0 > 0 && e.touches.length < 2) {
      d0 = 0;
      try { localStorage.setItem(KEY, String(scale)); } catch (err) {}
    }
  });
})();
