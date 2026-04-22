/**
 * map.js — Leaflet map initialisation, markers, location search
 */

let map, markersLayer, userMarker;
let allStations = [];
let currentUserLat = 28.6139, currentUserLon = 77.2090; // Default: New Delhi

/* ── Init Map ────────────────────────────────────── */
function initMap() {
  map = L.map('map', {
    center: [28.6139, 77.2090],
    zoom: 12,
    zoomControl: true,
  });

  L.tileLayer(`https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=${GOOGLE_MAPS_KEY}`, {
  subdomains: '0123',
  attribution: '© Google Maps',
  maxZoom: 20,
}).addTo(map);

  markersLayer = L.layerGroup().addTo(map);
}

/* ── Load all stations & render ─────────────────── */
async function loadStations(lat, lon, radius) {
  const opts = lat ? { lat, lon, radius: radius || 10 } : { limit: 200 };
  const data = await fetchStations(opts);
  allStations = (data.stations || []);
  renderSidebar(allStations);
  renderMarkers(allStations);
  updateCount(allStations.length);
}

/* ── Render sidebar list ─────────────────────────── */
function renderSidebar(stations) {
  const list = document.getElementById('stationList');
  if (!list) return;
  if (!stations.length) {
    list.innerHTML = '<div style="padding:2rem;text-align:center;color:var(--muted)">No stations found in this area</div>';
    return;
  }
  list.innerHTML = stations.map(s => `
    <div class="station-card" id="sc-${s.id}" onclick="selectStation('${s.id}')">
      <div class="sc-top">
        <div>
          <div class="sc-name">${escHtml(s.name)}</div>
          <div class="sc-vendor">${escHtml(s.vendor)}</div>
        </div>
        <div class="status-badge ${s.status}">${s.status}</div>
      </div>
      <div class="sc-addr">${escHtml(s.address?.substring(0, 60))}${s.address?.length > 60 ? '…' : ''}</div>
      <div class="sc-meta">
        ${s.distance_km !== undefined ? `<span class="sc-dist">${s.distance_km.toFixed(1)} km</span>` : ''}
        <span class="sc-chargers">${s.no_of_chargers} chargers</span>
        <div class="sc-cbar-mini">
          <div class="sc-cbar-fill" style="width:${s.live_congestion || s.congestion}%;background:${congestionColor(s.live_congestion || s.congestion)}"></div>
        </div>
        <span class="sc-cbar-pct" style="color:${congestionColor(s.live_congestion||s.congestion)}">${s.live_congestion||s.congestion}%</span>
      </div>
    </div>
  `).join('');
}

/* ── Render map markers ──────────────────────────── */
function renderMarkers(stations) {
  markersLayer.clearLayers();
  stations.forEach(s => {
    const congestion = s.live_congestion || s.congestion || 0;
    const color = congestion >= 70 ? '#ef4444' : congestion >= 40 ? '#f97316' : '#22c55e';
    const icon = L.divIcon({
      className: '',
      html: `<div style="
        width:28px;height:28px;border-radius:50%;
        background:${color};border:2.5px solid white;
        display:flex;align-items:center;justify-content:center;
        font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,0.5);
        cursor:pointer;transition:transform 0.2s;
      ">⚡</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    const marker = L.marker([s.latitude, s.longitude], { icon })
      .addTo(markersLayer)
      .bindPopup(`
        <div style="min-width:200px">
          <div class="popup-title">${escHtml(s.name)}</div>
          <div class="popup-vendor">${escHtml(s.vendor)}</div>
          <div class="popup-meta">
            ${escHtml(s.address?.substring(0,50))}…<br/>
            ${s.no_of_chargers} chargers · ${s.available} available<br/>
            Congestion: <strong style="color:${color}">${congestion}%</strong>
            ${s.distance_km !== undefined ? `<br/>${s.distance_km.toFixed(1)} km away` : ''}
          </div>
          <button class="popup-btn" onclick="openStationModal('${s.id}')">View Details & Book</button>
        </div>
      `, { maxWidth: 260 });

    marker.on('click', () => {
      // Highlight sidebar card
      document.querySelectorAll('.station-card').forEach(c => c.classList.remove('active'));
      const card = document.getElementById(`sc-${s.id}`);
      if (card) { card.classList.add('active'); card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    });
  });
}

/* ── Select station from sidebar ─────────────────── */
function selectStation(id) {
  const s = allStations.find(s => s.id === id);
  if (!s) return;
  map.flyTo([s.latitude, s.longitude], 15, { duration: 0.8 });
  document.querySelectorAll('.station-card').forEach(c => c.classList.remove('active'));
  const card = document.getElementById(`sc-${id}`);
  if (card) card.classList.add('active');
  // Open popup on map
  markersLayer.eachLayer(l => {
    if (l.getLatLng && l.getLatLng().lat.toFixed(4) === String(s.latitude).substring(0,7)) {
      l.openPopup();
    }
  });
}

/* ── Location search ──────────────────────────────── */
async function searchLocation() {
  const input = document.getElementById('locationInput');
  if (!input) return;
  const query = input.value.trim();
  if (!query) { showToast('Please enter a location', 'error'); return; }

  const results = await geocodeAddress(query + ', Delhi NCR, India');
  if (!results.length) { showToast('Location not found. Try a different query.', 'error'); return; }

  const { lat, lon, display_name } = results[0];
  currentUserLat = lat; currentUserLon = lon;
  setUserMarker(lat, lon);

  const radius = parseInt(document.getElementById('filterRadius')?.value || '10');
  map.flyTo([lat, lon], 13, { duration: 1 });
  await loadStations(lat, lon, radius);

  document.getElementById('sidebarTitle').textContent = `Near "${query}"`;
  hideAutocomplete();
}

/* ── Autocomplete suggestions ─────────────────────── */
let _acTimer;
document.addEventListener('DOMContentLoaded', () => {
  const inp = document.getElementById('locationInput');
  if (!inp) return;
  inp.addEventListener('input', () => {
    clearTimeout(_acTimer);
    _acTimer = setTimeout(() => showAutocomplete(inp.value), 350);
  });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') searchLocation(); });
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-bar')) hideAutocomplete();
  });
});

async function showAutocomplete(q) {
  if (q.length < 3) { hideAutocomplete(); return; }
  const list = document.getElementById('autocomplete-list');
  if (!list) return;
  const results = await geocodeAddress(q + ', India');
  if (!results.length) { hideAutocomplete(); return; }
  list.innerHTML = results.slice(0, 5).map(r => `
    <div class="ac-item" onclick="selectAutocomplete(${r.lat},${r.lon},'${escHtml(r.display_name.split(',')[0])}')">
       ${escHtml(r.display_name.substring(0, 70))}
    </div>
  `).join('');
  list.classList.remove('hidden');
}

async function selectAutocomplete(lat, lon, label) {
  document.getElementById('locationInput').value = label;
  hideAutocomplete();
  currentUserLat = lat; currentUserLon = lon;
  setUserMarker(lat, lon);
  const radius = parseInt(document.getElementById('filterRadius')?.value || '10');
  map.flyTo([lat, lon], 13, { duration: 1 });
  await loadStations(lat, lon, radius);
}

function hideAutocomplete() {
  const list = document.getElementById('autocomplete-list');
  if (list) list.classList.add('hidden');
}

/* ── Locate me ─────────────────────────────────────── */
async function locateMe() {
  try {
    showToast('Getting your location…');
    const pos = await getCurrentPosition();
    const { latitude: lat, longitude: lon } = pos.coords;
    currentUserLat = lat; currentUserLon = lon;
    setUserMarker(lat, lon);
    map.flyTo([lat, lon], 14, { duration: 1 });
    const radius = parseInt(document.getElementById('filterRadius')?.value || '10');
    await loadStations(lat, lon, radius);
    document.getElementById('sidebarTitle').textContent = 'Near Your Location';
    showToast('Showing stations near you ✓');
  } catch (e) {
    showToast('Could not get location. Please search manually.', 'error');
  }
}

/* ── User location marker ─────────────────────────── */
function setUserMarker(lat, lon) {
  if (userMarker) map.removeLayer(userMarker);
  const icon = L.divIcon({
    className: '',
    html: `<div style="
      width:20px;height:20px;border-radius:50%;
      background:#00e5a0;border:3px solid white;
      box-shadow:0 0 0 4px rgba(0,229,160,0.3);
    "></div>`,
    iconSize: [20, 20], iconAnchor: [10, 10],
  });
  userMarker = L.marker([lat, lon], { icon }).addTo(map)
    .bindPopup('<strong style="color:#0b0f1a"> Your Location</strong>');
}

/* ── Apply filters ────────────────────────────────── */
async function applyFilters() {
  const radius = parseInt(document.getElementById('filterRadius')?.value || '10');
  const vendor = document.getElementById('filterVendor')?.value || '';
  const chType = document.getElementById('filterType')?.value || '';
  const status = document.getElementById('filterStatus')?.value || '';

  const opts = currentUserLat ? { lat: currentUserLat, lon: currentUserLon, radius, vendor, charging_type: chType } : { vendor, charging_type: chType, limit: 200 };
  const data = await fetchStations(opts);
  let filtered = data.stations || [];
  if (status) filtered = filtered.filter(s => s.status === status);
  renderSidebar(filtered);
  renderMarkers(filtered);
  updateCount(filtered.length);
}

/* ── Load stats ───────────────────────────────────── */
async function loadStats() {
  const stats = await fetchStats();
  if (!stats) return;
  const el = id => document.getElementById(id);
  if (el('statTotal')) el('statTotal').textContent = stats.total_stations?.toLocaleString() || '–';
  if (el('statAvail')) el('statAvail').textContent = stats.total_available?.toLocaleString() || '–';
  if (el('statChargers')) el('statChargers').textContent = stats.total_chargers?.toLocaleString() || '–';
}

/* ── Populate vendor filter ───────────────────────── */
async function loadVendorFilter() {
  const stats = await fetchStats();
  if (!stats?.vendors) return;
  const sel = document.getElementById('filterVendor');
  if (!sel) return;
  stats.vendors.sort().forEach(v => {
    const opt = document.createElement('option');
    opt.value = v; opt.textContent = v;
    sel.appendChild(opt);
  });
}

/* ── Update count badge ──────────────────────────── */
function updateCount(n) {
  const el = document.getElementById('sidebarCount');
  if (el) el.textContent = n;
}

/* ── Escape HTML ─────────────────────────────────── */
function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Navigate to station ─────────────────────────── */
let _currentModalStation = null;

function navigateToStation() {
  if (!_currentModalStation) return;
  const { latitude: lat, longitude: lon, name } = _currentModalStation;
  const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
  window.open(url, '_blank');
}
