const BLUE = "#1f6f8b";
const GREEN = "#1f9d72";
const RED = "#d64b4b";
const AMBER = "#e39a2d";
const filterElements = [...document.querySelectorAll("[data-filter]")];
const numberFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
let datasetId = "sample";
let currentAnalysis = window.INITIAL_ANALYSIS;
let requestVersion = 0;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
const percentage = (value) => `${(Number(value || 0) * 100).toFixed(1)}%`;
const compact = (value) => value >= 1e7 ? `₹${(value / 1e7).toFixed(1)} Cr` : value >= 1e5 ? `₹${(value / 1e5).toFixed(1)} L` : numberFormat.format(value);

function currentFilters() {
  return Object.fromEntries(filterElements.map((select) => [select.dataset.filter, select.value || "All"]));
}

function renderFilters(analysis, resetOptions = false) {
  filterElements.forEach((select) => {
    const key = select.dataset.filter;
    const selected = resetOptions ? "All" : (analysis.filters[key] || select.value || "All");
    select.replaceChildren(new Option("All", "All"), ...(analysis.options[key] || []).map((value) => new Option(value, value)));
    select.value = [...select.options].some((option) => option.value === selected) ? selected : "All";
  });
}

function renderBarChart(elementId, rows, { percentageValues = false, currency = false, vertical = false } = {}) {
  const element = document.getElementById(elementId);
  const maximum = Math.max(1, ...rows.flatMap((row) => [Number(row.value || 0), Number(row.value2 || 0)]));
  const format = (value) => percentageValues ? percentage(value) : currency ? compact(value) : numberFormat.format(value);
  if (vertical) {
    element.innerHTML = `<div class="vertical-chart">${rows.map((row) => `<div class="v-group"><div class="v-bars"><div class="v-bar" style="height:${Math.max(2, Number(row.value || 0) / maximum * 100)}%;background:${row.color || BLUE}" title="${escapeHtml(row.label)}: ${escapeHtml(format(row.value))}"></div>${row.value2 === undefined ? "" : `<div class="v-bar secondary" style="height:${Math.max(2, Number(row.value2 || 0) / maximum * 100)}%" title="Rejected: ${escapeHtml(format(row.value2))}"></div>`}</div><span>${escapeHtml(row.label)}</span></div>`).join("")}</div>`;
    return;
  }
  element.innerHTML = `<div class="bar-chart">${rows.map((row) => `<div class="bar-row"><span title="${escapeHtml(row.label)}">${escapeHtml(row.label)}</span><div class="bar-track"><i style="width:${Number(row.value || 0) / maximum * 100}%;background:${row.color || BLUE}"></i></div><b>${escapeHtml(format(row.value))}</b></div>`).join("")}</div>`;
}

function renderLineChart(rows) {
  const canvas = document.getElementById("chart-months");
  const width = canvas.clientWidth || 600;
  const height = 220;
  const density = window.devicePixelRatio || 1;
  canvas.width = width * density;
  canvas.height = height * density;
  const context = canvas.getContext("2d");
  context.scale(density, density);
  const values = rows.map((row) => Number(row.value || 0));
  const maximum = Math.max(1, ...values);
  const minimum = Math.min(...values);
  context.clearRect(0, 0, width, height);
  context.strokeStyle = "#d9e3ea";
  context.lineWidth = 1;
  for (let index = 0; index < 4; index += 1) {
    const y = 18 + index * 52;
    context.beginPath(); context.moveTo(28, y); context.lineTo(width - 12, y); context.stroke();
  }
  context.strokeStyle = BLUE;
  context.lineWidth = 3;
  context.beginPath();
  rows.forEach((row, index) => {
    const x = 30 + index * (width - 48) / Math.max(1, rows.length - 1);
    const y = 190 - (Number(row.value || 0) - minimum) / Math.max(1, maximum - minimum) * 155;
    index ? context.lineTo(x, y) : context.moveTo(x, y);
  });
  context.stroke();
  context.fillStyle = "#0b2342";
  context.font = "10px sans-serif";
  rows.forEach((row, index) => {
    if (index % 6 === 0) context.fillText(row.label, 24 + index * (width - 48) / Math.max(1, rows.length - 1), 214);
  });
}

function renderStatus(analysis) {
  const rows = analysis.charts.status;
  const total = Math.max(1, analysis.filtered_count);
  const approved = rows.find((row) => row.label === "Approved")?.value || 0;
  const rejected = rows.find((row) => row.label === "Rejected")?.value || 0;
  const approvedDegrees = approved / total * 360;
  const rejectedDegrees = (approved + rejected) / total * 360;
  document.getElementById("chart-status").innerHTML = `<div class="donut-wrap"><div class="donut" style="background:conic-gradient(${GREEN} 0 ${approvedDegrees}deg,${RED} 0 ${rejectedDegrees}deg,${AMBER} 0)"><span>${percentage(analysis.approval_rate)}<small>approved</small></span></div><div class="legend">${rows.map((row) => `<span><i style="background:${row.color}"></i>${escapeHtml(row.label)}<b>${numberFormat.format(row.value)}</b></span>`).join("")}</div></div>`;
}

function renderRecords(analysis) {
  document.getElementById("record-count").textContent = `Showing the first 8 of ${numberFormat.format(analysis.filtered_count)} records.`;
  document.getElementById("record-body").innerHTML = analysis.records.map((row) => `<tr><td>${escapeHtml(row.id)}</td><td>${escapeHtml(row.date)}</td><td>${escapeHtml(row.purpose)}</td><td>${escapeHtml(row.employment)}</td><td>${escapeHtml(row.income)}</td><td>${escapeHtml(row.credit)}</td><td>${escapeHtml(row.amount)}</td><td><span class="pill ${escapeHtml(row.status.toLowerCase())}">${escapeHtml(row.status)}</span></td><td>${escapeHtml(row.default_status)}</td></tr>`).join("");
}

function render(analysis, resetOptions = false) {
  currentAnalysis = analysis;
  document.getElementById("dataset-count").textContent = numberFormat.format(analysis.dataset_count);
  document.getElementById("matching-count").textContent = `${numberFormat.format(analysis.filtered_count)} matching applications`;
  renderFilters(analysis, resetOptions);
  document.getElementById("kpi-grid").innerHTML = analysis.kpis.map(([label, value, tone]) => `<article class="kpi ${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></article>`).join("");
  renderStatus(analysis);
  renderBarChart("chart-status-amount", analysis.charts.status_amount, { currency: true });
  renderBarChart("chart-purpose", analysis.charts.purpose);
  renderBarChart("chart-credit-approval", analysis.charts.credit_approval, { percentageValues: true, vertical: true });
  renderBarChart("chart-income-amount", analysis.charts.income_amount, { currency: true });
  renderBarChart("chart-credit-default", analysis.charts.credit_default, { percentageValues: true, vertical: true });
  renderBarChart("chart-employment-amount", analysis.charts.employment_amount, { currency: true });
  renderLineChart(analysis.charts.months);
  renderBarChart("chart-gender", analysis.charts.gender, { vertical: true });
  renderBarChart("chart-purpose-default", analysis.charts.purpose_default, { percentageValues: true });
  renderBarChart("chart-loan-distribution", analysis.charts.loan_distribution, { vertical: true });
  renderBarChart("chart-dti", analysis.charts.dti, { percentageValues: true, vertical: true });
  document.getElementById("insight-list").innerHTML = analysis.insights.map(([label, value], index) => `<article><span>${String(index + 1).padStart(2, "0")}</span><div><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div></article>`).join("");
  renderRecords(analysis);
}

async function refreshAnalysis() {
  const version = ++requestVersion;
  try {
    const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataset_id: datasetId, filters: currentFilters() }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The dashboard could not be refreshed.");
    if (version === requestVersion) render(result);
  } catch (error) {
    showUploadError(error.message);
  }
}

function showUploadError(message = "") {
  const error = document.getElementById("upload-error");
  error.textContent = message;
  error.hidden = !message;
}

filterElements.forEach((select) => select.addEventListener("change", refreshAnalysis));
document.getElementById("reset-filters").addEventListener("click", () => {
  filterElements.forEach((select) => { select.value = "All"; });
  refreshAnalysis();
});

document.getElementById("excel-upload").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  showUploadError();
  document.getElementById("upload-message").textContent = `Reading ${file.name}…`;
  const form = new FormData();
  form.append("file", file);
  try {
    const response = await fetch("/api/upload", { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The selected file could not be read.");
    datasetId = result.dataset_id;
    document.getElementById("source-name").textContent = result.source_name;
    document.getElementById("upload-message").textContent = result.message;
    document.getElementById("restore-sample").hidden = false;
    render(result.analysis, true);
  } catch (error) {
    document.getElementById("upload-message").textContent = "Upload failed. The sample data is still available.";
    showUploadError(error.message);
  }
});

document.getElementById("restore-sample").addEventListener("click", async () => {
  datasetId = "sample";
  document.getElementById("source-name").textContent = "Built-in synthetic dataset";
  document.getElementById("upload-message").textContent = "Sample dataset restored.";
  document.getElementById("restore-sample").hidden = true;
  showUploadError();
  filterElements.forEach((select) => { select.value = "All"; });
  await refreshAnalysis();
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderLineChart(currentAnalysis.charts.months), 120);
});

render(currentAnalysis, true);
