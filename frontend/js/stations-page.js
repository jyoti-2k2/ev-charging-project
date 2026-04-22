/**
 * stations-page.js — Stations list/table page logic
 */

let allStationsData = [];
let filteredData = [];
let currentPage = 1;
const PER_PAGE = 25;

document.addEventListener('DOMContentLoaded', async () => {
  await loadAllStations();
  await populateFilters();
  document.getElementById('bDate').min = new Date().toISOString().split('T')[0];
  populateTimeSlots();
});

async function loadAllStations() {
  const data = await fetchStations({ limit: 999 });
  allStationsData = data.stations || [];
  filteredData = [...allStationsData];
  document.getElementById('totalCount').textContent = allStationsData.length;
  renderTable();
}

async function populateFilters() {
  const cities = [...new Set(allStationsData.map(s => s.city).filter(Boolean))].sort();
  const vendors = [...new Set(allStationsData.map(s => s.vendor).filter(Boolean))].sort();

  const cityF = document.getElementById('cityFilter');
  cities.forEach(c => { const o = new Option(c, c); cityF.appendChild(o); });

  const vendorF = document.getElementById('vendorFilter');
  vendors.forEach(v => { const o = new Option(v, v); vendorF.appendChild(o); });
}

function filterTable() {
  const search = document.getElementById('searchInput').value.toLowerCase();
  const city = document.getElementById('cityFilter').value;
  const vendor = document.getElementById('vendorFilter').value;
  const status = document.getElementById('statusFilter').value;
  const sortBy = document.getElementById('sortBy').value;

  filteredData = allStationsData.filter(s => {
    const txt = `${s.name} ${s.address} ${s.vendor} ${s.city}`.toLowerCase();
    if (search && !txt.includes(search)) return false;
    if (city && s.city !== city) return false;
    if (vendor && s.vendor !== vendor) return false;
    if (status && s.status !== status) return false;
    return true;
  });

  filteredData.sort((a, b) => {
    if (sortBy === 'congestion') return (b.live_congestion || b.congestion) - (a.live_congestion || a.congestion);
    if (sortBy === 'chargers') return b.no_of_chargers - a.no_of_chargers;
    if (sortBy === 'available') return b.available - a.available;
    return (a.name || '').localeCompare(b.name || '');
  });

  currentPage = 1;
  renderTable();
  renderPagination();
}

function renderTable() {
  const tbody = document.getElementById('stationsBody');
  const start = (currentPage - 1) * PER_PAGE;
  const page = filteredData.slice(start, start + PER_PAGE);

  if (!page.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="loading-row">No stations match your filters</td></tr>';
    return;
  }

  tbody.innerHTML = page.map(s => {
    const congestion = s.live_congestion || s.congestion || 0;
    const color = congestionColor(congestion);
    const status = s.status || congestionStatus(congestion);

    return `<tr>
      <td>
        <div class="st-name">${escHtml(s.name)}</div>
        <div class="st-addr">${escHtml(s.address?.substring(0, 45))}${s.address?.length > 45 ? '…' : ''}</div>
      </td>
      <td><span style="color:var(--accent);font-size:0.82rem">${escHtml(s.vendor)}</span></td>
      <td>${escHtml(s.city)}</td>
      <td>${s.no_of_chargers}</td>
      <td>${s.available}</td>
      <td>
        <div class="mini-bar">
          <div class="mini-bar-track">
            <div class="mini-bar-fill" style="width:${congestion}%;background:${color}"></div>
          </div>
          <span class="mini-bar-pct" style="color:${color}">${congestion}%</span>
        </div>
      </td>
      <td><span class="status-badge ${status}">${status}</span></td>
      <td style="font-size:0.78rem;color:var(--muted)">${escHtml(s.timing?.substring(0,17))}</td>
      <td>
        <div class="td-actions">
          <button class="btn-sm primary" onclick="openStationModal('${s.id}')">Details</button>
        </div>
      </td>
    </tr>`;
  }).join('');
  renderPagination();
}

function renderPagination() {
  const total = Math.ceil(filteredData.length / PER_PAGE);
  const container = document.getElementById('pagination');
  if (!container || total <= 1) { if (container) container.innerHTML = ''; return; }

  let html = '';
  if (currentPage > 1) html += `<button class="page-btn" onclick="goPage(${currentPage-1})">‹</button>`;

  const start = Math.max(1, currentPage - 2);
  const end = Math.min(total, currentPage + 2);
  for (let i = start; i <= end; i++) {
    html += `<button class="page-btn ${i === currentPage ? 'active' : ''}" onclick="goPage(${i})">${i}</button>`;
  }
  if (currentPage < total) html += `<button class="page-btn" onclick="goPage(${currentPage+1})">›</button>`;
  html += `<span style="padding:8px;color:var(--muted);font-size:0.8rem">${filteredData.length} stations</span>`;
  container.innerHTML = html;
}

function goPage(n) {
  currentPage = n;
  renderTable();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
