"""
EV Charging Station Congestion Prediction - Backend API
Flask REST API with endpoints for stations, reservations, and ML predictions.
"""

from flask import Flask, jsonify, request
from flask_cors import CORS
import json, os, uuid, random
from datetime import datetime, timedelta
from math import radians, cos, sin, asin, sqrt

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(__file__)
STATIONS_FILE = os.path.join(BASE_DIR, 'stations_data.json')
RESERVATIONS_FILE = os.path.join(BASE_DIR, 'reservations.json')

# ── Load Data ──────────────────────────────────────────────────────────────

def load_stations():
    with open(STATIONS_FILE, 'r') as f:
        return json.load(f)

def load_reservations():
    if not os.path.exists(RESERVATIONS_FILE):
        return []
    with open(RESERVATIONS_FILE, 'r') as f:
        return json.load(f)

def save_reservations(data):
    with open(RESERVATIONS_FILE, 'w') as f:
        json.dump(data, f, indent=2)

# ── Haversine Distance (km) ────────────────────────────────────────────────

def haversine(lat1, lon1, lat2, lon2):
    R = 6371
    lat1, lon1, lat2, lon2 = map(radians, [lat1, lon1, lat2, lon2])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = sin(dlat/2)**2 + cos(lat1)*cos(lat2)*sin(dlon/2)**2
    return 2 * R * asin(sqrt(a))

# ── Congestion Simulation ─────────────────────────────────────────────────

def get_live_congestion(station):
    """Simulate live congestion based on hour-of-day pattern."""
    hour = datetime.now().hour
    base = station.get('congestion', 50)
    # Peak hours: 8-10am, 5-8pm
    if 8 <= hour <= 10 or 17 <= hour <= 20:
        factor = 1.3
    elif 0 <= hour <= 6:
        factor = 0.4
    else:
        factor = 1.0
    congestion = min(100, int(base * factor + random.randint(-5, 5)))
    wait = max(0, (congestion - 50) // 10) * 5
    return congestion, wait

# ── Routes ────────────────────────────────────────────────────────────────

@app.route('/api/stations', methods=['GET'])
def get_stations():
    """Get all stations or filter by location + radius."""
    stations = load_stations()
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius = request.args.get('radius', default=10, type=float)  # km
    limit = request.args.get('limit', default=50, type=int)
    vendor = request.args.get('vendor', '')
    charging_type = request.args.get('charging_type', '')

    result = []
    for s in stations:
        if vendor and vendor.lower() not in s.get('vendor','').lower():
            continue
        if charging_type and charging_type.lower() not in s.get('charging_type','').lower():
            continue

        if lat and lon:
            dist = haversine(lat, lon, s['latitude'], s['longitude'])
            if dist > radius:
                continue
            s = dict(s)
            s['distance_km'] = round(dist, 2)
        
        congestion, wait = get_live_congestion(s)
        s = dict(s)
        s['live_congestion'] = congestion
        s['predicted_wait_time'] = wait
        s['status'] = 'busy' if congestion >= 70 else 'moderate' if congestion >= 40 else 'available'
        result.append(s)

    if lat and lon:
        result.sort(key=lambda x: x.get('distance_km', 999))

    return jsonify({'stations': result[:limit], 'total': len(result)})


@app.route('/api/stations/<station_id>', methods=['GET'])
def get_station(station_id):
    """Get a single station by ID."""
    stations = load_stations()
    for s in stations:
        if s['id'] == station_id:
            congestion, wait = get_live_congestion(s)
            s = dict(s)
            s['live_congestion'] = congestion
            s['predicted_wait_time'] = wait
            s['status'] = 'busy' if congestion >= 70 else 'moderate' if congestion >= 40 else 'available'
            # Hourly forecast (next 12 hours)
            s['hourly_forecast'] = _generate_forecast(s)
            return jsonify(s)
    return jsonify({'error': 'Station not found'}), 404


@app.route('/api/stations/<station_id>/predict', methods=['GET'])
def predict_congestion(station_id):
    """Predict congestion for a specific station over 24h."""
    stations = load_stations()
    for s in stations:
        if s['id'] == station_id:
            forecast = _generate_forecast(s, hours=24)
            return jsonify({'station_id': station_id, 'forecast': forecast})
    return jsonify({'error': 'Station not found'}), 404


def _generate_forecast(station, hours=12):
    """Generate hourly congestion forecast."""
    base = station.get('congestion', 50)
    now = datetime.now()
    pattern = [0.3,0.2,0.2,0.2,0.3,0.5,0.8,1.3,1.4,1.2,1.0,1.1,
                1.0,0.9,0.9,1.0,1.2,1.4,1.5,1.3,1.1,0.9,0.7,0.5]
    forecast = []
    for i in range(hours):
        t = now + timedelta(hours=i)
        h = t.hour
        factor = pattern[h]
        val = min(100, max(0, int(base * factor + random.randint(-5, 5))))
        forecast.append({
            'hour': t.strftime('%H:00'),
            'datetime': t.strftime('%Y-%m-%d %H:%M'),
            'congestion': val,
            'status': 'busy' if val >= 70 else 'moderate' if val >= 40 else 'available'
        })
    return forecast


@app.route('/api/reservations', methods=['GET'])
def get_reservations():
    """Get all reservations (optionally filter by user_id via query param)."""
    reservations = load_reservations()
    user_id = request.args.get('user_id', '')
    if user_id:
        reservations = [r for r in reservations if r.get('user_id') == user_id]
    # Enrich with station info
    stations = {s['id']: s for s in load_stations()}
    for r in reservations:
        sid = r.get('station_id')
        if sid in stations:
            st = stations[sid]
            r['station_name'] = st['name']
            r['station_address'] = st['address']
            r['station_city'] = st['city']
            r['station_lat'] = st['latitude']
            r['station_lon'] = st['longitude']
    return jsonify({'reservations': reservations})


@app.route('/api/reservations', methods=['POST'])
def create_reservation():
    """Create a new reservation."""
    data = request.json
    if not data:
        return jsonify({'error': 'No data provided'}), 400
    
    required = ['station_id', 'user_name', 'vehicle_type', 'date', 'time_slot']
    for field in required:
        if field not in data:
            return jsonify({'error': f'Missing field: {field}'}), 400

    stations = load_stations()
    station = next((s for s in stations if s['id'] == data['station_id']), None)
    if not station:
        return jsonify({'error': 'Station not found'}), 404

    reservation = {
        'id': str(uuid.uuid4())[:8].upper(),
        'station_id': data['station_id'],
        'user_id': data.get('user_id', 'guest'),
        'user_name': data['user_name'],
        'user_phone': data.get('user_phone', ''),
        'vehicle_type': data['vehicle_type'],
        'vehicle_number': data.get('vehicle_number', ''),
        'date': data['date'],
        'time_slot': data['time_slot'],
        'duration_hours': data.get('duration_hours', 1),
        'charger_type': data.get('charger_type', station.get('charger_type', '')),
        'status': 'confirmed',
        'created_at': datetime.now().isoformat(),
        'estimated_cost': _estimate_cost(station, data.get('duration_hours', 1)),
    }

    reservations = load_reservations()
    reservations.append(reservation)
    save_reservations(reservations)

    return jsonify({'success': True, 'reservation': reservation}), 201


@app.route('/api/reservations/<res_id>', methods=['DELETE'])
def cancel_reservation(res_id):
    """Cancel a reservation."""
    reservations = load_reservations()
    updated = [r for r in reservations if r['id'] != res_id]
    if len(updated) == len(reservations):
        return jsonify({'error': 'Reservation not found'}), 404
    save_reservations(updated)
    return jsonify({'success': True, 'message': 'Reservation cancelled'})


def _estimate_cost(station, hours):
    try:
        cpu = float(station.get('cost_per_unit', 0) or 0)
        capacity_kw = float(str(station.get('capacity', '3.3')).replace('kw','').replace('KW','') or 3.3)
        return round(cpu * capacity_kw * hours, 2)
    except:
        return 0.0


@app.route('/api/search/location', methods=['GET'])
def search_by_location():
    """Geocode-search proxy: given lat/lon return nearby stations."""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    if not lat or not lon:
        return jsonify({'error': 'lat and lon are required'}), 400
    radius = request.args.get('radius', default=15, type=float)
    return get_stations()  # reuses the filter logic


@app.route('/api/stats', methods=['GET'])
def get_stats():
    """Dashboard statistics."""
    stations = load_stations()
    reservations = load_reservations()
    total = len(stations)
    total_chargers = sum(s.get('no_of_chargers', 0) for s in stations)
    total_available = sum(s.get('available', 0) for s in stations)
    vendors = list(set(s.get('vendor','') for s in stations if s.get('vendor')))
    cities = list(set(s.get('city','') for s in stations if s.get('city')))
    return jsonify({
        'total_stations': total,
        'total_chargers': total_chargers,
        'total_available': total_available,
        'total_reservations': len(reservations),
        'vendors': vendors,
        'cities': cities,
    })


if __name__ == '__main__':
    app.run(debug=True, port=5000)
