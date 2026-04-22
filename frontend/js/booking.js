/**
 * booking.js — Slot booking form logic
 */

/* ── Populate time slots ─────────────────────────── */
function populateTimeSlots() {
  const sel = document.getElementById('bTimeSlot');
  if (!sel) return;
  sel.innerHTML = '<option value="">Select time</option>';
  for (let h = 6; h <= 22; h++) {
    ['00', '30'].forEach(m => {
      const label = `${String(h).padStart(2,'0')}:${m}`;
      const opt = document.createElement('option');
      opt.value = label; opt.textContent = label;
      sel.appendChild(opt);
    });
  }

  // Update cost estimate on duration change
  ['bDuration', 'bTimeSlot'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', updateCostEstimate);
  });
}

function updateCostEstimate() {
  const station = typeof getModalStation === 'function' ? getModalStation() : null;
  if (!station) return;
  const dur = parseInt(document.getElementById('bDuration')?.value || '1');
  const cpu = parseFloat(station.cost_per_unit || '0');
  const cap = parseFloat(String(station.capacity || '3.3').replace(/[^0-9.]/g,'')) || 3.3;
  const est = document.getElementById('costEstimate');
  if (!est) return;
  if (cpu > 0) {
    const cost = (cpu * cap * dur).toFixed(2);
    est.textContent = `💰 Estimated cost: ₹${cost} (${dur}h × ${cap}kW × ₹${cpu}/unit)`;
    est.classList.remove('hidden');
  } else {
    est.textContent = '💰 Cost: Contact the station for pricing';
    est.classList.remove('hidden');
  }
}

/* ── Submit booking ──────────────────────────────── */
async function submitBooking(e) {
  e.preventDefault();
  const station = typeof getModalStation === 'function' ? getModalStation() : null;
  if (!station) { showToast('Please select a station first', 'error'); return; }

  const payload = {
    station_id: station.id,
    user_name: document.getElementById('bName')?.value?.trim(),
    user_phone: document.getElementById('bPhone')?.value?.trim(),
    vehicle_type: document.getElementById('bVehicle')?.value,
    vehicle_number: document.getElementById('bVehicleNum')?.value?.trim(),
    date: document.getElementById('bDate')?.value,
    time_slot: document.getElementById('bTimeSlot')?.value,
    duration_hours: parseInt(document.getElementById('bDuration')?.value || '1'),
    charger_type: station.charger_type,
    user_id: 'user_' + (localStorage.getItem('ev_user_id') || _initUserId()),
  };

  // Validate
  if (!payload.user_name) { showToast('Please enter your name', 'error'); return; }
  if (!payload.vehicle_type) { showToast('Please select vehicle type', 'error'); return; }
  if (!payload.date) { showToast('Please select a date', 'error'); return; }
  if (!payload.time_slot) { showToast('Please select a time slot', 'error'); return; }

  // Check date is not past
  if (new Date(payload.date) < new Date(new Date().toDateString())) {
    showToast('Please select a future date', 'error'); return;
  }

  const btn = document.querySelector('#bookingForm button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Booking…'; }

  try {
    const result = await createReservation(payload);
    if (result.success) {
      showToast(`✅ Reservation ${result.reservation.id} confirmed!`);
      closeModal();
      // Reset form
      document.getElementById('bookingForm')?.reset();
      document.getElementById('costEstimate')?.classList.add('hidden');
    } else {
      showToast('Booking failed. Please try again.', 'error');
    }
  } catch (err) {
    showToast('Booking failed: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Confirm Reservation'; }
  }
}

function _initUserId() {
  const id = Math.random().toString(36).slice(2, 10);
  localStorage.setItem('ev_user_id', id);
  return id;
}
