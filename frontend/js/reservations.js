/**
 * reservations.js — Reservations list + navigate-to-station
 */

let allReservations = [];
let activeFilter = 'all';
let _navStation = null;
let _cancelId = null;
let navMap = null;

document.addEventListener('DOMContentLoaded', async () => {
  await loadReservations();
});

async function loadReservations() {
  const data = await fetchReservations();
  allReservations = data.reservations || [];
  renderReservations();
}

function filterByStatus(status) {
  activeFilter = status;
  document.querySelectorAll('.rtab').forEach(b => {
    b.classList.toggle('active', b.getAttribute('onclick')?.includes(`'${status}'`));
  });
  renderReservations();
}

function renderReservations() {
  const container = document.getElementById('reservationsList');
  const emptyState = document.getElementById('emptyState');

  let list = allReservations;
  if (activeFilter !== 'all') list = list.filter(r => r.status === activeFilter);

  // Sort: upcoming first
  list = [...list].sort((a, b) => {
    if (a.date !== b.date) return a.date > b.date ? 1 : -1;
    return a.time_slot > b.time_slot ? 1 : -1;
  });

  if (!list.length) {
    container.innerHTML = '';
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  container.innerHTML = list.map(r => buildResCard(r)).join('');
}

function buildResCard(r) {
  const statusColor = r.status === 'confirmed' ? 'var(--green)' : r.status === 'cancelled' ? 'var(--red)' : 'var(--muted)';
  const isPast = r.date < new Date().toISOString().split('T')[0];
  const canCancel = r.status === 'confirmed' && !isPast;
  const stationName = r.station_name || r.station_id;
  const stationAddr = r.station_address || r.station_city || '';

  return `
    <div class="res-card ${r.status}">
      <div class="res-card-top">
        <span class="res-id">#${r.id}</span>
        <span class="status-badge ${r.status}" style="font-size:0.75rem">${r.status}</span>
      </div>
      <div class="res-station-name">⚡ ${escHtml(stationName)}</div>
      <div class="res-station-addr">📍 ${escHtml(stationAddr)}</div>
      <div class="res-details">
        <div class="rd-item"><span class="rd-label">📅 Date</span><span class="rd-value">${r.date}</span></div>
        <div class="rd-item"><span class="rd-label">🕐 Time</span><span class="rd-value">${r.time_slot} · ${r.duration_hours}h</span></div>
        <div class="rd-item"><span class="rd-label">👤 Name</span><span class="rd-value">${escHtml(r.user_name)}</span></div>
        <div class="rd-item"><span class="rd-label">🚗 Vehicle</span><span class="rd-value">${escHtml(r.vehicle_type || '–')}</span></div>
        ${r.vehicle_number ? `<div class="rd-item"><span class="rd-label">🔢 Plate</span><span class="rd-value">${escHtml(r.vehicle_number)}</span></div>` : ''}
        ${r.estimated_cost ? `<div class="rd-item"><span class="rd-label">💰 Est. Cost</span><span class="rd-value">₹${r.estimated_cost}</span></div>` : ''}
      </div>
      <div class="res-card-actions">
        <button class="btn-navigate" onclick="openNavModal('${r.station_id}','${escAttr(stationName)}','${escAttr(stationAddr)}',${r.station_lat||0},${r.station_lon||0})">
          🗺 Navigate
        </button>
        ${canCancel ? `<button class="btn-cancel-res" onclick="showCancelConfirm('${r.id}')">✕ Cancel</button>` : ''}
      </div>
    </div>`;
}

/* ── Navigation Modal ─────────────────────────────── */
async function openNavModal(stationId, name, addr, lat, lon) {
  _navStation = { stationId, name, addr, lat: parseFloat(lat), lon: parseFloat(lon) };

  document.getElementById('navStationName').textContent = name;
  document.getElementById('navStationAddr').textContent = addr;

  // Build map URLs
  const gUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
  const aUrl = `http://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`;
  const wUrl = `https://waze.com/ul?ll=${lat},${lon}&navigate=yes`;
  document.getElementById('navGoogleLink').href = gUrl;
  document.getElementById('navAppleLink').href = aUrl;
  document.getElementById('navWazeLink').href = wUrl;

  // Show modal first
  document.getElementById('navModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  // Init leaflet nav map
  setTimeout(() => initNavMap(lat, lon), 100);

  // Get user location for distance
  try {
    const pos = await getCurrentPosition();
    const userLat = pos.coords.latitude;
    const userLon = pos.coords.longitude;
    const dist = haversineKm(userLat, userLon, lat, lon);
    const speedKmh = 30; // avg city speed
    const mins = Math.round((dist / speedKmh) * 60);

    document.getElementById('navDistance').textContent = dist.toFixed(1) + ' km';
    document.getElementById('navDuration').textContent = mins < 60 ? `~${mins} min` : `~${(mins/60).toFixed(1)} hr`;

    // Update directions URL with origin
    const gUrlWithOrigin = `https://www.google.com/maps/dir/?api=1&origin=${userLat},${userLon}&destination=${lat},${lon}&travelmode=driving`;
    document.getElementById('navGoogleLink').href = gUrlWithOrigin;

    // Add user marker to nav map
    if (navMap) {
      const uIcon = L.divIcon({
        className: '',
        html: '<div style="width:14px;height:14px;border-radius:50%;background:#00e5a0;border:2px solid white"></div>',
        iconSize: [14,14], iconAnchor: [7,7]
      });
      L.marker([userLat, userLon], { icon: uIcon }).addTo(navMap)
        .bindPopup('📍 You are here');
      // Draw line
      L.polyline([[userLat, userLon], [lat, lon]], { color: '#00e5a0', weight: 2, dashArray: '5,5' }).addTo(navMap);
      navMap.fitBounds([[userLat, userLon], [lat, lon]], { padding: [40, 40] });
    }
  } catch {
    document.getElementById('navDistance').textContent = '–';
    document.getElementById('navDuration').textContent = '–';
  }

  // Station status
  try {
    const station = await fetchStation(stationId);
    if (station) {
      document.getElementById('navStatus').textContent = (station.status || 'available').charAt(0).toUpperCase() + station.status.slice(1);
    }
  } catch {}
}

function initNavMap(lat, lon) {
  if (navMap) { navMap.remove(); navMap = null; }
  navMap = L.map('navMap', { center: [lat, lon], zoom: 14, zoomControl: false });
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '© OpenStreetMap © Carto', subdomains: 'abcd', maxZoom: 19,
  }).addTo(navMap);

  const icon = L.divIcon({
    className: '',
    html: '<div style="width:24px;height:24px;border-radius:50%;background:#ef4444;border:3px solid white;display:flex;align-items:center;justify-content:center;font-size:11px">⚡</div>',
    iconSize: [24,24], iconAnchor: [12,12]
  });
  L.marker([lat, lon], { icon }).addTo(navMap).bindPopup('<strong>Charging Station</strong>').openPopup();
}

function closeNavModal() {
  document.getElementById('navModal').classList.add('hidden');
  document.body.style.overflow = '';
  if (navMap) { navMap.remove(); navMap = null; }
}

/* ── Cancel flow ──────────────────────────────────── */
function showCancelConfirm(resId) {
  _cancelId = resId;
  document.getElementById('cancelResId').textContent = resId;
  document.getElementById('cancelModal').classList.remove('hidden');
}

function closeCancelModal() {
  document.getElementById('cancelModal').classList.add('hidden');
  _cancelId = null;
}

async function confirmCancel() {
  if (!_cancelId) return;
  const result = await cancelReservation(_cancelId);
  closeCancelModal();
  if (result.success) {
    showToast('Reservation cancelled ✓');
    allReservations = allReservations.map(r => r.id === _cancelId ? { ...r, status: 'cancelled' } : r);
    renderReservations();
  } else {
    showToast('Failed to cancel reservation', 'error');
  }
}

/* ── Helpers ─────────────────────────────────────── */
function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escAttr(str) {
  if (!str) return '';
  return String(str).replace(/'/g,"\\'").replace(/</g,'&lt;');
}
