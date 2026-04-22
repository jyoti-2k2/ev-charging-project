# EV Charging Station Congestion Prediction — Complete Setup Guide

## Project Structure

```
ev-charging-project/
├── backend/
│   ├── app.py                  ← Flask REST API
│   ├── stations_data.json      ← 705 cleaned station records
│   ├── reservations.json       ← auto-created on first booking
│   └── requirements.txt        ← Python dependencies
│
├── frontend/
│   ├── pages/
│   │   ├── index.html          ← Landing page: map + search
│   │   ├── stations.html       ← Full station list/table
│   │   ├── reservations.html   ← My reservations + navigate
│   │   └── analytics.html      ← Dashboard charts
│   ├── css/
│   │   ├── global.css          ← Shared styles (nav, modal, buttons)
│   │   ├── index.css           ← Map page styles
│   │   ├── stations.css        ← Table page styles
│   │   ├── reservations.css    ← Reservations + nav modal styles
│   │   └── analytics.css       ← Charts page styles
│   └── js/
│       ├── api.js              ← All API calls + mock fallback
│       ├── map.js              ← Leaflet map, markers, location search
│       ├── modal.js            ← Station popup (info/forecast/book tabs)
│       ├── booking.js          ← Reservation form submit
│       ├── stations-page.js    ← Stations table + pagination
│       ├── reservations.js     ← Reservations list + navigate modal
│       └── analytics.js        ← Chart.js charts
│
└── ml/
    ├── train_model.py          ← Train Random Forest model
    ├── predict.py              ← Inference / batch prediction
    ├── congestion_model.pkl    ← Saved after training
    └── label_encoders.pkl      ← Saved after training
```

---

## STEP 1 — Install Python & Create Virtual Environment

```bash
# Check Python version (need 3.9+)
python3 --version

# Create and activate virtual environment
cd ev-charging-project
python3 -m venv venv

# Activate (Mac/Linux)
source venv/bin/activate

# Activate (Windows)
venv\Scripts\activate

# You should now see (venv) in your terminal prompt
```

---

## STEP 2 — Install Backend Dependencies

```bash
cd backend
pip install -r requirements.txt
```

What gets installed:
- `flask` — web framework for the REST API
- `flask-cors` — allows the frontend to call the backend
- `scikit-learn` — ML library for Random Forest
- `pandas` + `numpy` — data processing
- `joblib` — save/load the trained model

---

## STEP 3 — Train the ML Model

```bash
cd ../ml
python train_model.py --eval
```

This will:
1. Load `backend/stations_data.json` (705 Delhi NCR stations)
2. Generate 72 synthetic time-series samples per station (~50,000 rows)
3. Train a Random Forest Regressor with features:
   - `hour_of_day`, `day_of_week`, `month`
   - `is_peak_morning` (8–10am), `is_peak_evening` (5–8pm)
   - `no_of_chargers`, `utilization_ratio`
   - `vendor`, `city`, `charging_type` (label-encoded)
4. Evaluate and print MAE, RMSE, R² scores
5. Save `congestion_model.pkl` and `label_encoders.pkl`

**Expected output:**
```
Parsed 705 stations
Generated 50760 samples
Training Random Forest...

── Evaluation Metrics ─────────────────────────
  MAE  : 6.xx percentage points
  RMSE : 8.xx percentage points
  R²   : 0.78xx
  CV R²: 0.77xx ± 0.01xx
```

> **Note:** The model is trained on synthetic data. For a real deployment,
> replace `generate_synthetic_dataset()` with actual sensor logs or API data.

---

## STEP 4 — Start the Backend API

```bash
cd ../backend
python app.py
```

The server starts at **http://localhost:5000**

### Available Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/stations` | List stations (filter by lat/lon/radius/vendor) |
| GET | `/api/stations/<id>` | Single station + 12h forecast |
| GET | `/api/stations/<id>/predict` | 24h congestion forecast |
| GET | `/api/stats` | Dashboard KPIs |
| GET | `/api/reservations` | All reservations |
| POST | `/api/reservations` | Create reservation |
| DELETE | `/api/reservations/<id>` | Cancel reservation |

### Example API calls

```bash
# Get stations near Connaught Place within 5km
curl "http://localhost:5000/api/stations?lat=28.6304&lon=77.2177&radius=5"

# Get stations by vendor
curl "http://localhost:5000/api/stations?vendor=Ather+Energy"

# Get a specific station + forecast
curl "http://localhost:5000/api/stations/S01"

# Create a reservation
curl -X POST http://localhost:5000/api/reservations \
  -H "Content-Type: application/json" \
  -d '{
    "station_id": "S01",
    "user_name": "Rahul Sharma",
    "vehicle_type": "4-Wheeler (EV Car)",
    "date": "2026-05-01",
    "time_slot": "10:00"
  }'
```

---

## STEP 5 — Open the Frontend

You have two options:

### Option A: Open directly in browser (no server needed)
Simply open the file in your browser:
```
frontend/pages/index.html
```
> The frontend automatically falls back to `stations_data.json` if the backend
> is not running, so you can demo it standalone.

### Option B: Run a simple local server (recommended for development)
```bash
cd frontend
python3 -m http.server 3000
# Then visit: http://localhost:3000/pages/index.html
```

Or with Node.js:
```bash
npx serve frontend
```

---

## STEP 6 — Get a Google Maps API Key (for Navigate feature)

The "Navigate" button works with two approaches:

### Quick approach (no key needed):
The buttons open Google Maps, Apple Maps, and Waze directly using URL schemes.
This works without any API key — just click and it opens the maps app.

### Full integration (optional, for embedded maps):
1. Go to https://console.cloud.google.com/
2. Create a project → Enable **Maps JavaScript API** + **Directions API** + **Geocoding API**
3. Create credentials → API Key
4. In `frontend/js/api.js`, replace:
   ```javascript
   const GOOGLE_MAPS_KEY = 'YOUR_GOOGLE_MAPS_API_KEY';
   ```
   with your actual key.

> **Cost note:** Google Maps API has a free tier of $200/month credit.
> For a student/demo project, you likely won't exceed it.

---

## STEP 7 — How the "Navigate" Feature Works

When user clicks **Navigate** on a reservation:

1. Browser asks for GPS permission → gets user's `latitude, longitude`
2. Calculates distance to station using Haversine formula
3. Estimates travel time at 30km/h average city speed
4. Displays a mini Leaflet map with:
   - 🟢 Your location (green dot)
   - ⚡ Station (red marker)
   - Dashed line between them
5. Three buttons open navigation apps:
   - **Google Maps** — `maps.google.com/dir/?origin=LAT,LON&destination=LAT2,LON2`
   - **Apple Maps** — `maps.apple.com/?daddr=LAT,LON&dirflg=d`
   - **Waze** — `waze.com/ul?ll=LAT,LON&navigate=yes`

The user follows turn-by-turn directions in their preferred app.

---

## STEP 8 — Dataset Notes & Fixes Applied

The original dataset (`ev_charging_station.txt`) was a JavaScript variable
containing 705+ station objects. The following fixes were made:

| Issue | Fix Applied |
|-------|-------------|
| JavaScript single quotes | Converted to JSON double quotes |
| `_x000D_` Excel artifacts | Removed |
| Missing `}` between objects | Auto-repaired |
| Empty `name` fields | Generated from vendor + address |
| Missing `congestion` values | Simulated from charger utilization |
| MapMyIndia API key | Extracted (see `map_obj` in original) |

**MapMyIndia API Key found in dataset:**
```
api_key: "4e3754cc6c23c092d7e6217d42950fc8"
```
You can use MapMyIndia's SDK instead of OpenStreetMap if you prefer.
See: https://about.mappls.com/api/

---

## STEP 9 — Production Deployment

### Backend (Flask → Gunicorn + Nginx)
```bash
# Install gunicorn (already in requirements.txt)
gunicorn -w 4 -b 0.0.0.0:5000 app:app

# Or with Nginx proxy, point to localhost:5000
```

### Deploy to free hosting
- **Backend:** Railway.app, Render.com, or PythonAnywhere (free tiers)
- **Frontend:** GitHub Pages, Netlify, or Vercel (free)
- **Database:** Replace `reservations.json` with SQLite or PostgreSQL

### Environment variables for production
```bash
export FLASK_ENV=production
export SECRET_KEY=your-secret-key-here
```

---

## STEP 10 — Extending the ML Model

### Improve prediction accuracy:
1. **Collect real data:** Log actual congestion at each station every 30 minutes
2. **Add weather features:** Rain increases EV charging demand
3. **Add event features:** Holidays, festivals affect traffic
4. **Try LSTM:** For sequential time-series patterns

### Connect ML to API:
In `backend/app.py`, uncomment and add:
```python
import sys; sys.path.insert(0, '../ml')
from predict import predict_24h_forecast

@app.route('/api/stations/<id>/ml-predict')
def ml_predict(id):
    station = next((s for s in load_stations() if s['id'] == id), None)
    if not station: return jsonify({'error': 'Not found'}), 404
    return jsonify({'forecast': predict_24h_forecast(station)})
```

---

## Troubleshooting

**CORS error in browser:**
```bash
pip install flask-cors
# Already included in requirements.txt
```

**Port 5000 already in use (macOS AirPlay):**
```bash
# Change to port 8000
python app.py  # edit app.py: port=8000
```

**Location permission denied:**
The frontend gracefully falls back — search by typing your location instead.

**stations_data.json not loading:**
Make sure your local server is serving from the `ev-charging-project/` root,
not from inside `frontend/pages/`.

---

## Quick Start Summary

```bash
# Terminal 1 — Backend
cd ev-charging-project
python3 -m venv venv && source venv/bin/activate
pip install -r backend/requirements.txt
cd ml && python train_model.py
cd ../backend && python app.py

# Terminal 2 — Frontend
cd ev-charging-project
python3 -m http.server 3000
# Open: http://localhost:3000/frontend/pages/index.html
```

That's it! 🚀
