"""
predict.py  –  Inference wrapper for the trained congestion model.

Can be imported by the Flask backend or called standalone:
    python predict.py --station_id S0001 --hour 18
"""

import json, joblib, argparse, os
import numpy as np
import pandas as pd
from datetime import datetime, timedelta

BASE_DIR = os.path.dirname(__file__)
MODEL_PATH = os.path.join(BASE_DIR, 'congestion_model.pkl')
ENCODERS_PATH = os.path.join(BASE_DIR, 'label_encoders.pkl')
DATA_PATH = os.path.join(BASE_DIR, '..', 'backend', 'stations_data.json')


def _build_row(station, hour, dow, month):
    no_c = max(1, station.get('no_of_chargers', 1))
    avail = station.get('available', no_c // 2)
    return {
        'hour_of_day': hour,
        'day_of_week': dow,
        'month': month,
        'is_weekend': int(dow >= 5),
        'is_peak_morning': int(8 <= hour <= 10),
        'is_peak_evening': int(17 <= hour <= 20),
        'no_of_chargers': no_c,
        'utilization_ratio': 1 - (avail / no_c),
        'vendor': station.get('vendor', 'Unknown'),
        'city': station.get('city', 'New Delhi'),
        'charging_type': station.get('charging_type', 'Charging'),
        'congestion': 0,
    }


def load_model():
    model = joblib.load(MODEL_PATH)
    meta = joblib.load(ENCODERS_PATH)
    return model, meta['encoders'], meta['feature_cols']


def predict_now(station):
    """Predict congestion for a station right now."""
    now = datetime.now()
    return predict_at(station, now.hour, now.weekday(), now.month)


def predict_at(station, hour, dow, month):
    """Predict congestion at a specific hour/day/month."""
    model, encoders, feature_cols = load_model()
    row = _build_row(station, hour, dow, month)
    df = pd.DataFrame([row])
    for col in ['vendor', 'city', 'charging_type']:
        le = encoders[col]
        df[col + '_enc'] = df[col].astype(str).apply(
            lambda x: le.transform([x])[0] if x in le.classes_ else 0
        )
    X = df[feature_cols].values
    pred = model.predict(X)[0]
    return float(np.clip(pred, 0, 100))


def predict_24h_forecast(station):
    """Return 24-hour congestion forecast for a station."""
    now = datetime.now()
    model, encoders, feature_cols = load_model()
    forecast = []

    for offset in range(24):
        t = now + timedelta(hours=offset)
        row = _build_row(station, t.hour, t.weekday(), t.month)
        df = pd.DataFrame([row])
        for col in ['vendor', 'city', 'charging_type']:
            le = encoders[col]
            df[col + '_enc'] = df[col].astype(str).apply(
                lambda x: le.transform([x])[0] if x in le.classes_ else 0
            )
        X = df[feature_cols].values
        congestion = float(np.clip(model.predict(X)[0], 0, 100))
        forecast.append({
            'hour': t.strftime('%H:00'),
            'datetime': t.strftime('%Y-%m-%d %H:%M'),
            'congestion': round(congestion, 1),
            'status': 'busy' if congestion >= 70 else 'moderate' if congestion >= 40 else 'available',
            'wait_minutes': max(0, int((congestion - 50) // 10) * 5),
        })
    return forecast


def predict_batch(station_ids: list) -> dict:
    """Return current congestion predictions for a list of station IDs."""
    with open(DATA_PATH) as f:
        all_stations = {s['id']: s for s in json.load(f)}

    model, encoders, feature_cols = load_model()
    now = datetime.now()
    results = {}

    rows = []
    ids = []
    for sid in station_ids:
        if sid not in all_stations:
            continue
        s = all_stations[sid]
        rows.append(_build_row(s, now.hour, now.weekday(), now.month))
        ids.append(sid)

    if not rows:
        return {}

    df = pd.DataFrame(rows)
    for col in ['vendor', 'city', 'charging_type']:
        le = encoders[col]
        df[col + '_enc'] = df[col].astype(str).apply(
            lambda x: le.transform([x])[0] if x in le.classes_ else 0
        )
    X = df[feature_cols].values
    preds = model.predict(X)

    for sid, pred in zip(ids, preds):
        c = float(np.clip(pred, 0, 100))
        results[sid] = {
            'congestion': round(c, 1),
            'status': 'busy' if c >= 70 else 'moderate' if c >= 40 else 'available',
            'wait_minutes': max(0, int((c - 50) // 10) * 5),
        }
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--station_id', default='S01')
    parser.add_argument('--hour', type=int, default=datetime.now().hour)
    args = parser.parse_args()

    with open(DATA_PATH) as f:
        stations = {s['id']: s for s in json.load(f)}

    if args.station_id not in stations:
        print(f"Station {args.station_id} not found")
    else:
        s = stations[args.station_id]
        now = datetime.now()
        result = predict_at(s, args.hour, now.weekday(), now.month)
        print(f"Station: {s['name']}")
        print(f"Predicted Congestion at {args.hour:02d}:00 → {result:.1f}%")
        status = 'Busy' if result >= 70 else 'Moderate' if result >= 40 else 'Available'
        print(f"Status: {status}")
