/**
 * api.js — Centralised API client
 * Falls back to embedded mock data if backend is offline (for standalone demo).
 */

const API_BASE = 'http://localhost:5000/api';
const GOOGLE_MAPS_KEY = 'AIzaSyAL56LEEMtcoCfUmG1JTGUK_ftE4nxuEnI';  // Replace with your key

/* ── Fetch wrapper ─────────────────────────────── */
async function apiFetch(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('API unavailable, using mock data:', err.message);
    return null;
  }
}

/* ── Stations ──────────────────────────────────── */
async function fetchStations({ lat, lon, radius = 10, vendor = '', charging_type = '', limit = 100 } = {}) {
  let url = `${API_BASE}/stations?limit=${limit}`;
  if (lat) url += `&lat=${lat}&lon=${lon}&radius=${radius}`;
  if (vendor) url += `&vendor=${encodeURIComponent(vendor)}`;
  if (charging_type) url += `&charging_type=${encodeURIComponent(charging_type)}`;
  const data = await apiFetch(url);
  if (data) return data;
  // Fallback: use embedded data from stations_data.json loaded via script tag
  return getMockStations({ lat, lon, radius, vendor, charging_type, limit });
}

async function fetchStation(id) {
  const data = await apiFetch(`${API_BASE}/stations/${id}`);
  if (data) return data;
  return getMockStation(id);
}

async function fetchStats() {
  const data = await apiFetch(`${API_BASE}/stats`);
  if (data) return data;
  const stations = await fetchStations({ limit: 9999 });
  const list = stations.stations || [];
  return {
    total_stations: list.length,
    total_chargers: list.reduce((a, s) => a + (s.no_of_chargers || 0), 0),
    total_available: list.reduce((a, s) => a + (s.available || 0), 0),
    total_reservations: getLocalReservations().length,
    vendors: [...new Set(list.map(s => s.vendor).filter(Boolean))],
    cities: [...new Set(list.map(s => s.city).filter(Boolean))],
  };
}

/* ── Reservations ──────────────────────────────── */
async function fetchReservations() {
  const data = await apiFetch(`${API_BASE}/reservations`);
  if (data) return data;
  // Fallback: localStorage
  const list = getLocalReservations();
  const stations = (await fetchStations({ limit: 9999 })).stations || [];
  const stMap = Object.fromEntries(stations.map(s => [s.id, s]));
  list.forEach(r => {
    const st = stMap[r.station_id];
    if (st) {
      r.station_name = st.name;
      r.station_address = st.address;
      r.station_city = st.city;
      r.station_lat = st.latitude;
      r.station_lon = st.longitude;
    }
  });
  return { reservations: list };
}

async function createReservation(payload) {
  const data = await apiFetch(`${API_BASE}/reservations`, {
    method: 'POST', body: JSON.stringify(payload)
  });
  if (data) return data;
  // Fallback: save to localStorage
  const id = Math.random().toString(36).slice(2, 10).toUpperCase();
  const res = { ...payload, id, status: 'confirmed', created_at: new Date().toISOString() };
  const list = getLocalReservations();
  list.push(res);
  localStorage.setItem('ev_reservations', JSON.stringify(list));
  return { success: true, reservation: res };
}

async function cancelReservation(id) {
  const data = await apiFetch(`${API_BASE}/reservations/${id}`, { method: 'DELETE' });
  if (data) return data;
  // Fallback
  const list = getLocalReservations().filter(r => r.id !== id);
  localStorage.setItem('ev_reservations', JSON.stringify(list));
  return { success: true };
}

/* ── Geocoding (browser Geolocation API + Nominatim) ── */
function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject('Geolocation not supported');
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
  });
}

// async function geocodeAddress(address) {
//   try {
//     const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=5&addressdetails=1`;
//     const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
//     const data = await res.json();
//     return data.map(d => ({
//       display_name: d.display_name,
//       lat: parseFloat(d.lat),
//       lon: parseFloat(d.lon),
//     }));
//   } catch {
//     return [];
//   }
// }
async function geocodeAddress(address) {
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${GOOGLE_MAPS_KEY}`;
  const res = await fetch(url);
  const data = await res.json();
  return data.results.map(r => ({
    display_name: r.formatted_address,
    lat: r.geometry.location.lat,
    lon: r.geometry.location.lng
  }));
}

/* ── Distance (Haversine) ─────────────────────────── */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

/* ── Congestion colour ────────────────────────────── */
function congestionColor(pct) {
  if (pct >= 70) return getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#ef4444';
  if (pct >= 40) return getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#f97316';
  return getComputedStyle(document.documentElement).getPropertyValue('--green').trim() || '#22c55e';
}
function congestionStatus(pct) {
  if (pct >= 70) return 'busy';
  if (pct >= 40) return 'moderate';
  return 'available';
}

/* ── Toast ─────────────────────────────────────────── */
function showToast(msg, type = 'success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast ${type}`;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.classList.add('hidden'); }, 3500);
}

/* ── localStorage helpers ────────────────────────── */
function getLocalReservations() {
  try { return JSON.parse(localStorage.getItem('ev_reservations') || '[]'); } catch { return []; }
}

/* ── Mock data helpers ───────────────────────────── */
let _cachedMock = null;
async function _loadMock() {
  if (_cachedMock) return _cachedMock;
  // Try to load from relative path
  try {
    const res = await fetch('../../backend/stations_data.json');
    if (res.ok) { _cachedMock = await res.json(); return _cachedMock; }
  } catch {}
  try {
    const res = await fetch('../backend/stations_data.json');
    if (res.ok) { _cachedMock = await res.json(); return _cachedMock; }
  } catch {}
  _cachedMock = [];
  return _cachedMock;
}

async function getMockStations({ lat, lon, radius = 10, vendor = '', charging_type = '', limit = 100 }) {
  let list = await _loadMock();
  if (vendor) list = list.filter(s => s.vendor?.toLowerCase().includes(vendor.toLowerCase()));
  if (charging_type) list = list.filter(s => s.charging_type?.toLowerCase().includes(charging_type.toLowerCase()));
  if (lat && lon) {
    list = list.map(s => ({ ...s, distance_km: haversineKm(lat, lon, s.latitude, s.longitude) }))
               .filter(s => s.distance_km <= radius)
               .sort((a, b) => a.distance_km - b.distance_km);
  }
  // Add simulated live data
  list = list.slice(0, limit).map(s => ({
    ...s,
    live_congestion: s.congestion,
    status: congestionStatus(s.congestion),
  }));
  return { stations: list, total: list.length };
}

async function getMockStation(id) {
  const list = await _loadMock();
  const s = list.find(s => s.id === id);
  if (!s) return null;
  const forecast = Array.from({ length: 12 }, (_, i) => {
    const h = (new Date().getHours() + i) % 24;
    const pattern = [30,20,20,20,30,50,80,130,140,120,100,110,100,90,90,100,120,140,150,130,110,90,70,50];
    const c = Math.min(100, Math.round(s.congestion * pattern[h] / 100 + (Math.random()-0.5)*10));
    return { hour: `${String(h).padStart(2,'0')}:00`, congestion: c, status: congestionStatus(c) };
  });
  return { ...s, live_congestion: s.congestion, status: congestionStatus(s.congestion), hourly_forecast: forecast };
}
