/**
 * modal.js — Station detail modal (info, forecast, booking tabs)
 */

let _modalStation = null;

/* ── Open modal ─────────────────────────────────── */
async function openStationModal(stationId) {
  const station = await fetchStation(stationId);
  if (!station) { showToast('Station not found', 'error'); return; }

  _modalStation = station;
  if (typeof _currentModalStation !== 'undefined') _currentModalStation = station;

  const congestion = station.live_congestion ?? station.congestion ?? 0;
  const status = station.status || congestionStatus(congestion);
  const color = congestionColor(congestion);

  // Fill basic info
  setText('mName', station.name || `Station ${station.id}`);
  setText('mVendor', `${station.vendor} · ${station.city}`);
  setText('mAddress', station.address || '–');
  setText('mTiming', station.timing || `${station.open} – ${station.close}`);
  setText('mChargerType', station.charger_type || '–');
  setText('mChargers', station.no_of_chargers || '–');
  setText('mAvailable', `${station.available} / ${station.no_of_chargers}`);
  setText('mCost', station.cost_per_unit ? `₹${station.cost_per_unit}/unit` : 'Contact station');
  setText('mPayment', station.payment_modes || '–');
  setText('mStaff', station.staff || '–');
  setText('mContact', station.contact_number || 'Not listed');
  setText('mChargingType', station.charging_type || '–');

  // Status badge
  const badge = document.getElementById('mStatusBadge');
  if (badge) {
    badge.className = `status-badge ${status}`;
    badge.textContent = status.charAt(0).toUpperCase() + status.slice(1);
  }

  // Congestion bar
  setText('mCongestion', `${congestion}%`);
  const bar = document.getElementById('mCongestionBar');
  if (bar) {
    bar.style.width = congestion + '%';
    bar.style.background = color;
  }
  const waitEl = document.getElementById('mWait');
  if (waitEl) {
    const wait = station.predicted_wait_time || 0;
    waitEl.textContent = congestion >= 70
      ? ` Estimated wait: ${wait || '15+'} minutes`
      : congestion >= 40
      ? `⏱ Moderate load — ${wait || 5}–10 min wait possible`
      : ' Currently available — minimal wait expected';
  }

  // Forecast
  renderForecast(station.hourly_forecast || []);

  // Reset to info tab
  switchTab('info');

  // Show modal
  document.getElementById('stationModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('stationModal').classList.add('hidden');
  document.body.style.overflow = '';
}

/* ── Tab switching ───────────────────────────────── */
function switchTab(name) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.mtab').forEach(b => b.classList.remove('active'));
  const panel = document.getElementById(`tab-${name}`);
  if (panel) panel.classList.remove('hidden');
  // Find button with onclick matching name
  document.querySelectorAll('.mtab').forEach(b => {
    if (b.getAttribute('onclick')?.includes(`'${name}'`)) b.classList.add('active');
  });
}

/* ── Forecast chart ──────────────────────────────── */
function renderForecast(forecast) {
  const container = document.getElementById('forecastChart');
  if (!container || !forecast.length) return;

  const max = Math.max(...forecast.map(f => f.congestion), 1);
  container.innerHTML = forecast.map(f => {
    const h = Math.max(8, (f.congestion / max) * 100);
    const color = f.congestion >= 70 ? '#ef4444' : f.congestion >= 40 ? '#f97316' : '#22c55e';
    return `
      <div class="fc-bar-wrap" title="${f.hour}: ${f.congestion}% congestion">
        <div class="fc-bar" style="height:${h}%;background:${color};opacity:0.85"></div>
        <span class="fc-label">${f.hour}</span>
      </div>`;
  }).join('');
}

/* ── Helper ──────────────────────────────────────── */
function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val ?? '–';
}

/* ── Keyboard close ──────────────────────────────── */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});

/* Expose getter for booking.js */
function getModalStation() { return _modalStation; }
