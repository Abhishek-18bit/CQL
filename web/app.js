const STORAGE_KEYS = {
  history: "csv_query_history_v1",
  snippets: "csv_query_snippets_v1",
};

const state = {
  csvContent: null,
  uploadedFileName: null,
  schema: [],
  rows: [],
  headers: [],
  sortKey: null,
  sortAsc: true,
  filter: "",
  page: 1,
  pageSize: 10,
  errors: [],
  errorMarker: null,
  history: [],
  snippets: [],
};

const els = {
  queryInput: document.getElementById("queryInput"),
  highlightLayer: document.getElementById("highlightLayer"),
  lineNumbers: document.getElementById("lineNumbers"),
  runBtn: document.getElementById("runBtn"),
  clearErrorsBtn: document.getElementById("clearErrorsBtn"),
  errorBadge: document.getElementById("errorBadge"),
  csvFileInput: document.getElementById("csvFileInput"),
  datasetInfo: document.getElementById("datasetInfo"),
  schemaBody: document.getElementById("schemaBody"),
  tabs: Array.from(document.querySelectorAll(".tab-btn")),
  tabPanels: Array.from(document.querySelectorAll(".tab-panel")),
  errorsList: document.getElementById("errorsList"),
  generatedCode: document.getElementById("generatedCode"),
  astOutput: document.getElementById("astOutput"),
  tokensOutput: document.getElementById("tokensOutput"),
  resultFilter: document.getElementById("resultFilter"),
  pageSizeSelect: document.getElementById("pageSizeSelect"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  resultHead: document.getElementById("resultHead"),
  resultBody: document.getElementById("resultBody"),
  pageInfo: document.getElementById("pageInfo"),
  prevPageBtn: document.getElementById("prevPageBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),
  historyList: document.getElementById("historyList"),
  snippetList: document.getElementById("snippetList"),
  saveSnippetBtn: document.getElementById("saveSnippetBtn"),
};

const defaultQuery = `SELECT department, COUNT(*) as employee_count, AVG(salary) as avg_salary
FROM employees.csv
GROUP BY department
ORDER BY avg_salary DESC`;

function init() {
  state.history = readStorage(STORAGE_KEYS.history, []);
  state.snippets = readStorage(STORAGE_KEYS.snippets, []);
  els.queryInput.value = defaultQuery;
  refreshEditor();
  renderHistory();
  renderSnippets();
  bindEvents();
  renderResults();
}

function bindEvents() {
  els.queryInput.addEventListener("input", refreshEditor);
  els.queryInput.addEventListener("scroll", syncEditorScroll);
  els.runBtn.addEventListener("click", runQuery);
  els.clearErrorsBtn.addEventListener("click", clearErrorMarker);
  els.csvFileInput.addEventListener("change", handleCsvUpload);
  els.resultFilter.addEventListener("input", () => {
    state.filter = els.resultFilter.value.trim().toLowerCase();
    state.page = 1;
    renderResults();
  });
  els.pageSizeSelect.addEventListener("change", () => {
    state.pageSize = Number(els.pageSizeSelect.value);
    state.page = 1;
    renderResults();
  });
  els.exportCsvBtn.addEventListener("click", exportResultsCsv);
  els.prevPageBtn.addEventListener("click", () => {
    state.page = Math.max(1, state.page - 1);
    renderResults();
  });
  els.nextPageBtn.addEventListener("click", () => {
    state.page += 1;
    renderResults();
  });
  els.saveSnippetBtn.addEventListener("click", saveSnippet);

  for (const tab of els.tabs) {
    tab.addEventListener("click", () => activateTab(tab.dataset.tab));
  }
}

function refreshEditor() {
  const text = els.queryInput.value;
  els.highlightLayer.innerHTML = highlightSql(text);
  renderLineNumbers();
  syncEditorScroll();
}

function syncEditorScroll() {
  const top = els.queryInput.scrollTop;
  const left = els.queryInput.scrollLeft;
  els.highlightLayer.scrollTop = top;
  els.highlightLayer.scrollLeft = left;
  els.lineNumbers.scrollTop = top;
}

function highlightSql(text) {
  let output = escapeHtml(text);
  output = output.replace(/(--.*)$/gm, '<span class="tok-comment">$1</span>');
  output = output.replace(/('[^']*'|"[^"]*")/g, '<span class="tok-string">$1</span>');
  output = output.replace(/\b(\d+(\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
  output = output.replace(
    /\b(SELECT|FROM|WHERE|GROUP|BY|HAVING|ORDER|LIMIT|AS|AND|OR|NOT|DISTINCT|ASC|DESC|COUNT|SUM|AVG|MIN|MAX|UPPER|LOWER)\b/gi,
    '<span class="tok-keyword">$1</span>'
  );
  if (output.endsWith("\n")) {
    output += " ";
  }
  return output;
}

function renderLineNumbers() {
  const lineCount = els.queryInput.value.split("\n").length;
  const markedLine = state.errorMarker ? state.errorMarker.line : null;
  const lines = [];
  for (let i = 1; i <= lineCount; i += 1) {
    const cls = markedLine === i ? "ln error" : "ln";
    lines.push(`<div class="${cls}">${i}</div>`);
  }
  els.lineNumbers.innerHTML = lines.join("");
}

async function handleCsvUpload(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }
  state.uploadedFileName = file.name;
  const text = await file.text();
  state.csvContent = text;
  const rows = parseCsv(text);
  state.schema = inferSchema(rows);
  renderSchema();
  els.datasetInfo.textContent = `${file.name} (${rows.length - 1} rows) loaded`;
}

function parseCsv(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((line) => line.length > 0);
  return lines.map(parseCsvLine);
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"' && line[i + 1] === '"') {
      current += '"';
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values;
}

function inferSchema(rows) {
  if (rows.length === 0) {
    return [];
  }
  const header = rows[0];
  const dataRows = rows.slice(1);
  return header.map((name, idx) => {
    const colValues = dataRows.map((row) => (row[idx] ?? "").trim());
    const nullCount = colValues.filter((v) => v === "").length;
    const nonNull = colValues.filter((v) => v !== "");
    const inferredType = inferColumnType(nonNull);
    const nullPct = colValues.length === 0 ? 0 : Math.round((nullCount / colValues.length) * 100);
    return { name, type: inferredType, nullPct };
  });
}

function inferColumnType(values) {
  if (values.length === 0) {
    return "unknown";
  }

  const isInt = values.every((v) => /^-?\d+$/.test(v));
  if (isInt) {
    return "int";
  }

  const isFloat = values.every((v) => /^-?\d+(\.\d+)?$/.test(v));
  if (isFloat) {
    return "float";
  }

  const isBoolean = values.every((v) => /^(true|false)$/i.test(v));
  if (isBoolean) {
    return "boolean";
  }

  const isDate = values.every((v) => !Number.isNaN(Date.parse(v)));
  if (isDate) {
    return "date";
  }

  return "string";
}

function renderSchema() {
  if (!state.schema.length) {
    els.schemaBody.innerHTML = '<tr><td colspan="3" class="muted">No schema preview</td></tr>';
    return;
  }
  els.schemaBody.innerHTML = state.schema
    .map((col) => `<tr><td>${escapeHtml(col.name)}</td><td>${col.type}</td><td>${col.nullPct}%</td></tr>`)
    .join("");
}

async function runQuery() {
  const query = els.queryInput.value;
  els.errorBadge.textContent = "";
  setRunState(true);

  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        csv_content: state.csvContent,
      }),
    });
    const data = await response.json();

    state.errors = data.errors || [];
    state.errorMarker = firstErrorMarker(state.errors);
    renderErrors();
    renderLineNumbers();

    els.tokensOutput.textContent = (data.tokens || []).join("\n");
    els.astOutput.textContent = data.ast || "";
    els.generatedCode.textContent = data.generated_code || "";

    if (data.ok) {
      state.headers = data.headers || [];
      state.rows = data.rows || [];
      state.page = 1;
      renderResults();
      addHistory(query);
      activateTab("resultsTab");
      els.errorBadge.textContent = state.errorMarker ? formatMarker(state.errorMarker) : "Run succeeded";
    } else {
      state.headers = [];
      state.rows = [];
      renderResults();
      activateTab("errorsTab");
      els.errorBadge.textContent = state.errorMarker ? formatMarker(state.errorMarker) : "Run failed";
    }
  } catch (error) {
    state.errors = [{
      phase: "network",
      message: String(error),
      line: null,
      column: null,
    }];
    renderErrors();
    activateTab("errorsTab");
    els.errorBadge.textContent = "Network error";
  } finally {
    setRunState(false);
  }
}

function setRunState(isRunning) {
  els.runBtn.disabled = isRunning;
  els.runBtn.textContent = isRunning ? "Running..." : "Run Query";
}

function renderErrors() {
  if (!state.errors.length) {
    els.errorsList.textContent = "No errors";
    return;
  }
  els.errorsList.textContent = state.errors
    .map((err, idx) => {
      const marker = err.line && err.column ? ` (line ${err.line}, col ${err.column})` : "";
      return `${idx + 1}. [${err.phase}] ${err.message}${marker}`;
    })
    .join("\n");
}

function firstErrorMarker(errors) {
  for (const err of errors) {
    if (Number.isInteger(err.line) && Number.isInteger(err.column)) {
      return { line: err.line, column: err.column };
    }
  }
  return null;
}

function formatMarker(marker) {
  return `Error marker at line ${marker.line}, col ${marker.column}`;
}

function clearErrorMarker() {
  state.errorMarker = null;
  els.errorBadge.textContent = "";
  renderLineNumbers();
}

function sortedAndFilteredRows() {
  let rows = [...state.rows];

  if (state.filter) {
    rows = rows.filter((row) =>
      Object.values(row).some((value) => String(value).toLowerCase().includes(state.filter))
    );
  }

  if (state.sortKey) {
    rows.sort((a, b) => compareValues(a[state.sortKey], b[state.sortKey], state.sortAsc));
  }

  return rows;
}

function compareValues(a, b, asc) {
  const aNum = Number(a);
  const bNum = Number(b);
  let result;
  if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) {
    result = aNum - bNum;
  } else {
    result = String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
  }
  return asc ? result : -result;
}

function renderResults() {
  if (!state.headers.length) {
    els.resultHead.innerHTML = "";
    els.resultBody.innerHTML = '<tr><td class="muted">No results</td></tr>';
    els.pageInfo.textContent = "Page 0 / 0";
    return;
  }

  const allRows = sortedAndFilteredRows();
  const totalPages = Math.max(1, Math.ceil(allRows.length / state.pageSize));
  state.page = Math.min(state.page, totalPages);
  const start = (state.page - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pageRows = allRows.slice(start, end);

  els.resultHead.innerHTML = `<tr>${state.headers.map((h) => {
    const sortMark = state.sortKey === h ? (state.sortAsc ? " ▲" : " ▼") : "";
    return `<th data-col="${escapeHtml(h)}">${escapeHtml(h)}${sortMark}</th>`;
  }).join("")}</tr>`;

  els.resultBody.innerHTML = pageRows
    .map((row) => `<tr>${state.headers.map((h) => `<td>${escapeHtml(String(row[h] ?? ""))}</td>`).join("")}</tr>`)
    .join("");

  if (!pageRows.length) {
    els.resultBody.innerHTML = '<tr><td class="muted">No matching rows</td></tr>';
  }

  els.pageInfo.textContent = `Page ${state.page} / ${totalPages} (${allRows.length} rows)`;
  els.prevPageBtn.disabled = state.page <= 1;
  els.nextPageBtn.disabled = state.page >= totalPages;

  for (const th of els.resultHead.querySelectorAll("th")) {
    th.addEventListener("click", () => {
      const col = th.dataset.col;
      if (state.sortKey === col) {
        state.sortAsc = !state.sortAsc;
      } else {
        state.sortKey = col;
        state.sortAsc = true;
      }
      renderResults();
    });
  }
}

function exportResultsCsv() {
  if (!state.headers.length) {
    return;
  }
  const rows = sortedAndFilteredRows();
  const lines = [state.headers.join(",")];
  for (const row of rows) {
    const values = state.headers.map((h) => csvEscape(String(row[h] ?? "")));
    lines.push(values.join(","));
  }
  const content = lines.join("\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "query_results.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function csvEscape(value) {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function activateTab(id) {
  for (const tab of els.tabs) {
    tab.classList.toggle("active", tab.dataset.tab === id);
  }
  for (const panel of els.tabPanels) {
    panel.classList.toggle("active", panel.id === id);
  }
}

function addHistory(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    return;
  }
  const now = new Date().toLocaleString();
  state.history.unshift({ query: trimmed, time: now });
  state.history = dedupeHistory(state.history).slice(0, 25);
  writeStorage(STORAGE_KEYS.history, state.history);
  renderHistory();
}

function dedupeHistory(history) {
  const seen = new Set();
  const unique = [];
  for (const item of history) {
    if (seen.has(item.query)) {
      continue;
    }
    seen.add(item.query);
    unique.push(item);
  }
  return unique;
}

function renderHistory() {
  if (!state.history.length) {
    els.historyList.innerHTML = '<div class="muted small">No history yet</div>';
    return;
  }
  els.historyList.innerHTML = state.history
    .map((item, idx) => `
      <div class="list-item" data-history-index="${idx}">
        <div class="small muted">${escapeHtml(item.time)}</div>
        <div>${escapeHtml(shorten(item.query, 82))}</div>
      </div>`)
    .join("");

  for (const el of els.historyList.querySelectorAll("[data-history-index]")) {
    el.addEventListener("click", () => {
      const index = Number(el.dataset.historyIndex);
      els.queryInput.value = state.history[index].query;
      refreshEditor();
    });
  }
}

function saveSnippet() {
  const query = els.queryInput.value.trim();
  if (!query) {
    return;
  }
  const name = prompt("Snippet name:");
  if (!name) {
    return;
  }
  state.snippets.unshift({ name: name.trim(), query, time: new Date().toISOString() });
  state.snippets = state.snippets.slice(0, 50);
  writeStorage(STORAGE_KEYS.snippets, state.snippets);
  renderSnippets();
}

function renderSnippets() {
  if (!state.snippets.length) {
    els.snippetList.innerHTML = '<div class="muted small">No snippets saved</div>';
    return;
  }
  els.snippetList.innerHTML = state.snippets
    .map((item, idx) => `
      <div class="list-item">
        <strong>${escapeHtml(item.name)}</strong>
        <div class="small muted">${escapeHtml(shorten(item.query, 70))}</div>
        <div class="small">
          <button class="ghost-btn" data-snippet-load="${idx}">Load</button>
          <button class="ghost-btn" data-snippet-delete="${idx}">Delete</button>
        </div>
      </div>`)
    .join("");

  for (const loadBtn of els.snippetList.querySelectorAll("[data-snippet-load]")) {
    loadBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const idx = Number(loadBtn.dataset.snippetLoad);
      els.queryInput.value = state.snippets[idx].query;
      refreshEditor();
    });
  }

  for (const deleteBtn of els.snippetList.querySelectorAll("[data-snippet-delete]")) {
    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const idx = Number(deleteBtn.dataset.snippetDelete);
      state.snippets.splice(idx, 1);
      writeStorage(STORAGE_KEYS.snippets, state.snippets);
      renderSnippets();
    });
  }
}

function readStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch (_error) {
    return fallback;
  }
}

function writeStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function shorten(value, maxLen) {
  if (value.length <= maxLen) {
    return value;
  }
  return `${value.slice(0, maxLen - 3)}...`;
}

init();
