const STORAGE_KEYS = {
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
  astTree: null,
  astSearch: "",
  astRawMode: false,
  astSelectedPath: "",
  statementResults: [],
  activeStatementIndex: 0,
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
  statementBar: document.getElementById("statementBar"),
  statementSelect: document.getElementById("statementSelect"),
  statementStatus: document.getElementById("statementStatus"),
  errorsList: document.getElementById("errorsList"),
  generatedCode: document.getElementById("generatedCode"),
  astOutput: document.getElementById("astOutput"),
  astTreeView: document.getElementById("astTreeView"),
  astVisualWrap: document.getElementById("astVisualWrap"),
  astSearchInput: document.getElementById("astSearchInput"),
  astExpandBtn: document.getElementById("astExpandBtn"),
  astCollapseBtn: document.getElementById("astCollapseBtn"),
  astToggleRawBtn: document.getElementById("astToggleRawBtn"),
  astDetailsName: document.getElementById("astDetailsName"),
  astDetailsPath: document.getElementById("astDetailsPath"),
  astDetailsPayload: document.getElementById("astDetailsPayload"),
  tokensOutput: document.getElementById("tokensOutput"),
  resultFilter: document.getElementById("resultFilter"),
  pageSizeSelect: document.getElementById("pageSizeSelect"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  resultHead: document.getElementById("resultHead"),
  resultBody: document.getElementById("resultBody"),
  pageInfo: document.getElementById("pageInfo"),
  prevPageBtn: document.getElementById("prevPageBtn"),
  nextPageBtn: document.getElementById("nextPageBtn"),
  snippetList: document.getElementById("snippetList"),
  saveSnippetBtn: document.getElementById("saveSnippetBtn"),
};

function init() {
  state.snippets = readStorage(STORAGE_KEYS.snippets, []);
  els.queryInput.value = "";
  refreshEditor();
  renderSnippets();
  bindEvents();
  renderResults();
  renderAstTree();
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
  els.astSearchInput.addEventListener("input", () => {
    state.astSearch = els.astSearchInput.value.trim().toLowerCase();
    renderAstTree();
  });
  els.statementSelect.addEventListener("change", () => {
    state.activeStatementIndex = Number(els.statementSelect.value);
    applyActiveStatement();
  });
  els.astExpandBtn.addEventListener("click", () => setAllAstBranches(true));
  els.astCollapseBtn.addEventListener("click", () => setAllAstBranches(false));
  els.astToggleRawBtn.addEventListener("click", toggleAstRawMode);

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

    els.tokensOutput.textContent = (data.tokens || []).join("\n");
    state.statementResults = normalizeStatements(data);
    state.activeStatementIndex = getPreferredStatementIndex(state.statementResults, data.ok);
    renderStatementSelector();
    applyActiveStatement();

    if (data.ok) {
      activateTab("resultsTab");
    } else {
      activateTab("errorsTab");
    }
  } catch (error) {
    state.statementResults = [{
      index: 1,
      ok: false,
      errors: [{
        phase: "network",
        message: String(error),
        line: null,
        column: null,
      }],
      ast: "",
      ast_tree: null,
      generated_code: "",
      headers: [],
      rows: [],
      raw_output: "",
    }];
    state.activeStatementIndex = 0;
    renderStatementSelector();
    applyActiveStatement();
    activateTab("errorsTab");
    els.errorBadge.textContent = "Network error";
  } finally {
    setRunState(false);
  }
}

function normalizeStatements(data) {
  if (Array.isArray(data.statements) && data.statements.length > 0) {
    return data.statements.map((stmt, idx) => ({
      index: stmt.index ?? (idx + 1),
      ok: Boolean(stmt.ok),
      errors: stmt.errors || [],
      ast: stmt.ast || "",
      ast_tree: stmt.ast_tree || buildAstTreeFromText(stmt.ast || ""),
      generated_code: stmt.generated_code || "",
      headers: stmt.headers || [],
      rows: stmt.rows || [],
      raw_output: stmt.raw_output || "",
    }));
  }

  return [{
    index: 1,
    ok: Boolean(data.ok),
    errors: data.errors || [],
    ast: data.ast || "",
    ast_tree: data.ast_tree || buildAstTreeFromText(data.ast || ""),
    generated_code: data.generated_code || "",
    headers: data.headers || [],
    rows: data.rows || [],
    raw_output: data.raw_output || "",
  }];
}

function getPreferredStatementIndex(statements, isOverallOk) {
  if (!statements.length) {
    return 0;
  }

  if (!isOverallOk) {
    const failedIdx = statements.findIndex((stmt) => !stmt.ok);
    return failedIdx >= 0 ? failedIdx : 0;
  }

  // Prefer the last statement that looks like a data SELECT result.
  for (let i = statements.length - 1; i >= 0; i -= 1) {
    const stmt = statements[i];
    if (stmt.generated_code && Array.isArray(stmt.headers) && stmt.headers.length > 0) {
      return i;
    }
  }

  // Fallback to the last successful statement.
  for (let i = statements.length - 1; i >= 0; i -= 1) {
    if (statements[i].ok) {
      return i;
    }
  }

  return 0;
}

function renderStatementSelector() {
  const statements = state.statementResults;
  if (!statements.length || statements.length === 1) {
    els.statementBar.classList.add("hidden");
    if (statements.length === 1) {
      els.statementStatus.textContent = statements[0].ok ? "Statement succeeded" : "Statement failed";
    } else {
      els.statementStatus.textContent = "";
    }
    return;
  }

  els.statementBar.classList.remove("hidden");
  els.statementSelect.innerHTML = statements
    .map((stmt, idx) => `<option value="${idx}">Statement ${stmt.index}</option>`)
    .join("");
  els.statementSelect.value = String(state.activeStatementIndex);
  const successCount = statements.filter((stmt) => stmt.ok).length;
  els.statementStatus.textContent = `${successCount}/${statements.length} succeeded`;
}

function applyActiveStatement() {
  const statements = state.statementResults;
  if (!statements.length) {
    state.errors = [];
    state.errorMarker = null;
    state.astTree = null;
    state.astSelectedPath = "";
    state.headers = [];
    state.rows = [];
    els.astOutput.textContent = "";
    els.generatedCode.textContent = "";
    renderErrors();
    renderLineNumbers();
    renderAstTree();
    renderResults();
    els.errorBadge.textContent = "";
    return;
  }

  const idx = Math.max(0, Math.min(state.activeStatementIndex, statements.length - 1));
  state.activeStatementIndex = idx;
  const stmt = statements[idx];
  els.statementSelect.value = String(idx);

  state.errors = stmt.errors || [];
  state.errorMarker = firstErrorMarker(state.errors);
  renderErrors();
  renderLineNumbers();

  state.astTree = stmt.ast_tree || buildAstTreeFromText(stmt.ast || "");
  state.astSelectedPath = "";
  els.astOutput.textContent = stmt.ast || "";
  renderAstTree();
  els.generatedCode.textContent = stmt.generated_code || "";

  state.headers = stmt.headers || [];
  state.rows = stmt.rows || [];
  state.page = 1;
  renderResults();

  if (state.errorMarker) {
    els.errorBadge.textContent = formatMarker(state.errorMarker);
  } else {
    els.errorBadge.textContent = stmt.ok ? "Run succeeded" : "Run failed";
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
    const sortMark = state.sortKey === h ? (state.sortAsc ? " ^" : " v") : "";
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
    els.errorBadge.textContent = "No table result to export";
    return;
  }
  if (state.headers.length === 1 && state.headers[0] === "status") {
    els.errorBadge.textContent = "Switch to a SELECT statement result before exporting";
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

function toggleAstRawMode() {
  state.astRawMode = !state.astRawMode;
  els.astVisualWrap.classList.toggle("hidden", state.astRawMode);
  els.astOutput.classList.toggle("hidden", !state.astRawMode);
  els.astToggleRawBtn.textContent = state.astRawMode ? "Show Tree" : "Show Raw";
}

function setAllAstBranches(open) {
  for (const details of els.astTreeView.querySelectorAll("details")) {
    details.open = open;
  }
}

function renderAstTree() {
  if (!state.astTree) {
    state.astSelectedPath = "";
    els.astDetailsName.textContent = "None";
    els.astDetailsPath.textContent = "Path: -";
    els.astDetailsPayload.textContent = "";
    els.astTreeView.innerHTML = '<div class="muted">Run a query to view AST.</div>';
    return;
  }

  if (!state.astSelectedPath) {
    els.astDetailsName.textContent = "None";
    els.astDetailsPath.textContent = "Path: -";
    els.astDetailsPayload.textContent = "";
  }

  const rootList = document.createElement("ul");
  rootList.className = "ast-node-list root";
  const rendered = buildAstNode("root", state.astTree, "$root", 0);
  rootList.appendChild(rendered.element);

  els.astTreeView.innerHTML = "";
  els.astTreeView.appendChild(rootList);
  updateAstSelectionStyles();
}

function buildAstNode(label, value, path, depth) {
  const query = state.astSearch;
  const li = document.createElement("li");
  const isArray = Array.isArray(value);
  const isObject = value && typeof value === "object" && !isArray;

  if (!isObject && !isArray) {
    const row = document.createElement("div");
    row.className = "ast-leaf";
    row.dataset.path = path;
    row.innerHTML = `<span class="ast-key">${escapeHtml(label)}</span>: <span class="ast-scalar">${escapeHtml(formatScalar(value))}</span>`;
    if (matchesSearch(query, `${label} ${formatScalar(value)}`)) {
      row.classList.add("ast-match");
    }
    if (path === state.astSelectedPath) {
      row.classList.add("ast-selected");
    }
    row.addEventListener("click", () => selectAstNode(path, label, value));
    li.appendChild(row);
    return { element: li, matched: row.classList.contains("ast-match") };
  }

  const details = document.createElement("details");
  details.className = "ast-branch";

  const summary = document.createElement("summary");
  summary.className = "ast-summary";
  summary.dataset.path = path;

  if (isArray) {
    summary.innerHTML = `<span class="ast-key">${escapeHtml(label)}</span> <span class="muted">[${value.length}]</span>`;
  } else {
    const type = value.__type__;
    const keys = Object.keys(value).filter((key) => key !== "__type__");
    const typeBadge = type ? `<span class="ast-type-badge">${escapeHtml(type)}</span>` : "";
    summary.innerHTML = `<span class="ast-key">${escapeHtml(label)}</span> ${typeBadge} <span class="muted">{${keys.length}}</span>`;
  }
  details.appendChild(summary);

  const childList = document.createElement("ul");
  childList.className = "ast-node-list";
  let hasMatch = matchesSearch(query, summary.textContent || "");

  if (isArray) {
    value.forEach((item, idx) => {
      const child = buildAstNode(`[${idx}]`, item, `${path}[${idx}]`, depth + 1);
      childList.appendChild(child.element);
      hasMatch = hasMatch || child.matched;
    });
  } else {
    Object.keys(value)
      .filter((key) => key !== "__type__")
      .forEach((key) => {
        const child = buildAstNode(key, value[key], `${path}.${key}`, depth + 1);
        childList.appendChild(child.element);
        hasMatch = hasMatch || child.matched;
      });
  }

  if (hasMatch && query) {
    summary.classList.add("ast-match");
  }
  if (path === state.astSelectedPath) {
    summary.classList.add("ast-selected");
  }

  summary.addEventListener("click", (event) => {
    event.preventDefault();
    details.open = !details.open;
    selectAstNode(path, label, value);
  });

  details.open = depth < 2 || (query && hasMatch);
  details.appendChild(childList);
  li.appendChild(details);

  return { element: li, matched: hasMatch };
}

function selectAstNode(path, label, value) {
  state.astSelectedPath = path;
  els.astDetailsName.textContent = label;
  els.astDetailsPath.textContent = `Path: ${path}`;
  els.astDetailsPayload.textContent = JSON.stringify(value, null, 2);
  updateAstSelectionStyles();
}

function updateAstSelectionStyles() {
  for (const el of els.astTreeView.querySelectorAll(".ast-selected")) {
    el.classList.remove("ast-selected");
  }
  if (!state.astSelectedPath) {
    return;
  }
  const selected = els.astTreeView.querySelector(`[data-path="${cssEscape(state.astSelectedPath)}"]`);
  if (selected) {
    selected.classList.add("ast-selected");
  }
}

function matchesSearch(searchQuery, text) {
  if (!searchQuery) {
    return false;
  }
  return String(text).toLowerCase().includes(searchQuery);
}

function formatScalar(value) {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return `"${value}"`;
  }
  return String(value);
}

function buildAstTreeFromText(astText) {
  const lines = String(astText || "")
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.trim().length > 0);

  if (!lines.length) {
    return null;
  }

  const stack = [];
  let root = null;

  for (const line of lines) {
    const indent = (line.match(/^ */) || [""])[0].length;
    const depth = Math.floor(indent / 2);
    const node = {
      __type__: "AstTextNode",
      text: line.trim(),
      children: [],
    };

    while (stack.length > depth) {
      stack.pop();
    }

    if (stack.length === 0) {
      root = node;
    } else {
      stack[stack.length - 1].children.push(node);
    }

    stack.push(node);
  }

  return root;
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

function cssEscape(value) {
  if (window.CSS && typeof window.CSS.escape === "function") {
    return window.CSS.escape(value);
  }
  return String(value).replace(/["\\.#:[\],()]/g, "\\$&");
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


