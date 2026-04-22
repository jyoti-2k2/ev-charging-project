/**
 * analytics.js — Charts and stats for analytics page
 */

document.addEventListener('DOMContentLoaded', async () => {
  const [statsData, stationsData] = await Promise.all([
    fetchStats(),
    fetchStations({ limit: 999 }),
  ]);

  const stations = stationsData.stations || [];

  // KPIs
  document.getElementById('kpiStations').textContent = statsData?.total_stations?.toLocaleString() || stations.length;
  document.getElementById('kpiChargers').textContent = statsData?.total_chargers?.toLocaleString() || '–';
  document.getElementById('kpiAvail').textContent = statsData?.total_available?.toLocaleString() || '–';
  document.getElementById('kpiRes').textContent = statsData?.total_reservations?.toLocaleString() || '0';

  renderHourlyChart(stations);
  renderVendorChart(stations);
  renderCityChart(stations);
  renderTypeChart(stations);
  renderAvailChart(stations);
  renderCongestedTable(stations);
  renderBestTable(stations);
});

/* Chart defaults */
Chart.defaults.color = '#64748b';
Chart.defaults.borderColor = '#1e2d45';
Chart.defaults.font.family = 'DM Sans, sans-serif';

const ACCENT = '#00e5a0';
const ACCENT2 = '#00c4ff';
const RED = '#ef4444';
const ORANGE = '#f97316';

/* ── Hourly Congestion Pattern ─────────────────────── */
function renderHourlyChart(stations) {
  const pattern = [30,20,20,20,30,50,80,130,140,120,100,110,100,90,90,100,120,140,150,130,110,90,70,50];
  const avgBase = stations.length ? stations.reduce((a,s) => a + (s.congestion||50), 0) / stations.length : 60;
  const values = pattern.map(p => Math.min(100, Math.round(avgBase * p / 100)));
  const labels = Array.from({length:24}, (_,h) => `${String(h).padStart(2,'0')}:00`);
  const colors = values.map(v => v >= 70 ? RED : v >= 40 ? ORANGE : ACCENT);

  new Chart(document.getElementById('hourlyChart'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Avg Congestion %', data: values, backgroundColor: colors, borderRadius: 4 }] },
    options: {
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.raw}% congestion` } } },
      scales: {
        y: { min: 0, max: 100, grid: { color: '#1e2d45' }, ticks: { callback: v => v + '%' } },
        x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }
      }
    }
  });
}

/* ── Vendor donut ───────────────────────────────────── */
function renderVendorChart(stations) {
  const counts = {};
  stations.forEach(s => { counts[s.vendor || 'Unknown'] = (counts[s.vendor||'Unknown'] || 0) + 1; });
  const sorted = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const palette = ['#00e5a0','#00c4ff','#f97316','#8b5cf6','#ec4899','#22d3ee','#84cc16','#f59e0b'];

  new Chart(document.getElementById('vendorChart'), {
    type: 'doughnut',
    data: {
      labels: sorted.map(e=>e[0]),
      datasets: [{ data: sorted.map(e=>e[1]), backgroundColor: palette, borderWidth: 0, hoverOffset: 4 }]
    },
    options: { plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } }, cutout: '65%' }
  });
}

/* ── City bar ────────────────────────────────────────── */
function renderCityChart(stations) {
  const counts = {};
  stations.forEach(s => { counts[s.city||'Unknown'] = (counts[s.city||'Unknown']||0) + 1; });
  const sorted = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8);

  new Chart(document.getElementById('cityChart'), {
    type: 'bar',
    data: {
      labels: sorted.map(e=>e[0]),
      datasets: [{ label: 'Stations', data: sorted.map(e=>e[1]), backgroundColor: ACCENT2, borderRadius: 4 }]
    },
    options: {
      indexAxis: 'y',
      plugins: { legend: { display: false } },
      scales: { x: { grid: { color: '#1e2d45' } }, y: { grid: { display: false } } }
    }
  });
}

/* ── Charging type donut ──────────────────────────────── */
function renderTypeChart(stations) {
  const counts = {};
  stations.forEach(s => { const t = s.charging_type||'Charging'; counts[t]=(counts[t]||0)+1; });
  const entries = Object.entries(counts);

  new Chart(document.getElementById('typeChart'), {
    type: 'doughnut',
    data: {
      labels: entries.map(e=>e[0]),
      datasets: [{ data: entries.map(e=>e[1]), backgroundColor: [ACCENT, ORANGE, '#8b5cf6'], borderWidth: 0, hoverOffset: 4 }]
    },
    options: { plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } }, cutout: '65%' }
  });
}

/* ── Availability distribution ────────────────────────── */
function renderAvailChart(stations) {
  const buckets = { 'Full (0%)': 0, 'Busy (1-30%)': 0, 'Moderate (31-60%)': 0, 'Available (61-99%)': 0, 'Empty (100%)': 0 };
  stations.forEach(s => {
    const pct = s.no_of_chargers ? Math.round(s.available / s.no_of_chargers * 100) : 0;
    if (pct === 0) buckets['Full (0%)']++;
    else if (pct <= 30) buckets['Busy (1-30%)']++;
    else if (pct <= 60) buckets['Moderate (31-60%)']++;
    else if (pct < 100) buckets['Available (61-99%)']++;
    else buckets['Empty (100%)']++;
  });
  const colors = [RED, ORANGE, '#f59e0b', ACCENT, '#64748b'];

  new Chart(document.getElementById('availChart'), {
    type: 'pie',
    data: {
      labels: Object.keys(buckets),
      datasets: [{ data: Object.values(buckets), backgroundColor: colors, borderWidth: 0, hoverOffset: 4 }]
    },
    options: { plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 8 } } } }
  });
}

/* ── Tables ───────────────────────────────────────────── */
function renderCongestedTable(stations) {
  const top = [...stations].sort((a,b) => (b.congestion||0)-(a.congestion||0)).slice(0,8);
  const tbody = document.getElementById('congestedBody');
  tbody.innerHTML = top.map(s => {
    const c = s.congestion || 0; const color = c>=70?RED:c>=40?ORANGE:ACCENT;
    return `<tr>
      <td class="at-name">${escHtml(s.name)}</td>
      <td style="color:var(--accent);font-size:0.82rem">${escHtml(s.vendor)}</td>
      <td>${escHtml(s.city)}</td>
      <td>
        <div class="at-mini-bar">
          <div class="at-bar-track"><div class="at-bar-fill" style="width:${c}%;background:${color}"></div></div>
          <span class="at-pct" style="color:${color}">${c}%</span>
        </div>
      </td>
      <td style="color:${color}">${s.predicted_wait_time ? s.predicted_wait_time+'min' : '–'}</td>
      <td><button class="btn-sm primary" onclick="window.location.href='index.html'">View Map</button></td>
    </tr>`;
  }).join('');
}

function renderBestTable(stations) {
  const best = [...stations].sort((a,b) => b.available - a.available).slice(0,8);
  const tbody = document.getElementById('bestBody');
  tbody.innerHTML = best.map(s => {
    const c = s.congestion || 0; const color = c>=70?RED:c>=40?ORANGE:ACCENT;
    return `<tr>
      <td class="at-name">${escHtml(s.name)}</td>
      <td style="color:var(--accent);font-size:0.82rem">${escHtml(s.vendor)}</td>
      <td>${escHtml(s.city)}</td>
      <td style="color:var(--green);font-weight:600">${s.available}</td>
      <td>
        <div class="at-mini-bar">
          <div class="at-bar-track"><div class="at-bar-fill" style="width:${c}%;background:${color}"></div></div>
          <span class="at-pct" style="color:${color}">${c}%</span>
        </div>
      </td>
      <td><button class="btn-sm primary" onclick="window.location.href='index.html'">View Map</button></td>
    </tr>`;
  }).join('');
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
