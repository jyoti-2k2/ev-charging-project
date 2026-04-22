"""
ML Module: EV Charging Station Congestion Prediction
=====================================================
Model: Random Forest Regressor
Features: hour_of_day, day_of_week, month, vendor_encoded,
          no_of_chargers, capacity_kw, city_encoded
Target:   congestion (0-100)

Usage:
    python train_model.py          # train and save model
    python train_model.py --eval   # train + print evaluation metrics
"""

import json, joblib, argparse
import numpy as np
import pandas as pd
from datetime import datetime, timedelta
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import mean_absolute_error, r2_score, mean_squared_error
import os

BASE_DIR = os.path.dirname(__file__)
DATA_PATH = os.path.join(BASE_DIR, '..', 'backend', 'stations_data.json')
MODEL_PATH = os.path.join(BASE_DIR, 'congestion_model.pkl')
ENCODERS_PATH = os.path.join(BASE_DIR, 'label_encoders.pkl')

# ── Hourly traffic pattern (0–2 multiplier) ───────────────────────────────
HOURLY_PATTERN = [0.30, 0.20, 0.20, 0.20, 0.30, 0.50, 0.80, 1.30, 1.40,
                  1.20, 1.00, 1.10, 1.00, 0.90, 0.90, 1.00, 1.20, 1.40,
                  1.50, 1.30, 1.10, 0.90, 0.70, 0.50]

WEEKDAY_FACTOR = [1.1, 1.2, 1.2, 1.2, 1.3, 0.9, 0.8]  # Mon-Sun


def generate_synthetic_dataset(stations, samples_per_station=48):
    """
    Generate synthetic time-series congestion data from station metadata.
    In a real deployment, replace this with actual sensor/API log data.
    """
    np.random.seed(42)
    rows = []
    start_date = datetime.now() - timedelta(days=30)

    for s in stations:
        base_congestion = s.get('congestion', 50)
        no_chargers = max(1, s.get('no_of_chargers', 1))
        available = max(0, s.get('available', 1))
        utilization = 1 - (available / no_chargers)

        for _ in range(samples_per_station):
            # Random timestamp in last 30 days
            offset_hours = np.random.randint(0, 30 * 24)
            ts = start_date + timedelta(hours=offset_hours)
            hour = ts.hour
            dow = ts.weekday()
            month = ts.month

            factor = HOURLY_PATTERN[hour] * WEEKDAY_FACTOR[dow]
            noise = np.random.normal(0, 8)
            congestion = np.clip(base_congestion * factor + noise + utilization * 20, 0, 100)

            rows.append({
                'hour_of_day': hour,
                'day_of_week': dow,
                'month': month,
                'is_weekend': int(dow >= 5),
                'is_peak_morning': int(8 <= hour <= 10),
                'is_peak_evening': int(17 <= hour <= 20),
                'no_of_chargers': no_chargers,
                'utilization_ratio': round(utilization, 3),
                'vendor': s.get('vendor', 'Unknown'),
                'city': s.get('city', 'New Delhi'),
                'charging_type': s.get('charging_type', 'Charging'),
                'congestion': round(congestion, 2),
            })

    return pd.DataFrame(rows)


def prepare_features(df, encoders=None, fit=True):
    """Encode categoricals and return feature matrix X and target y."""
    cat_cols = ['vendor', 'city', 'charging_type']
    if encoders is None:
        encoders = {}

    for col in cat_cols:
        if fit:
            le = LabelEncoder()
            df[col + '_enc'] = le.fit_transform(df[col].astype(str))
            encoders[col] = le
        else:
            le = encoders[col]
            df[col + '_enc'] = df[col].astype(str).map(
                lambda x: le.transform([x])[0] if x in le.classes_ else -1
            )

    feature_cols = [
        'hour_of_day', 'day_of_week', 'month',
        'is_weekend', 'is_peak_morning', 'is_peak_evening',
        'no_of_chargers', 'utilization_ratio',
        'vendor_enc', 'city_enc', 'charging_type_enc'
    ]
    X = df[feature_cols].values
    y = df['congestion'].values if 'congestion' in df else None
    return X, y, encoders, feature_cols


def train(eval_mode=False):
    print("Loading station data...")
    with open(DATA_PATH) as f:
        stations = json.load(f)
    print(f"  {len(stations)} stations loaded")

    print("Generating synthetic training data...")
    df = generate_synthetic_dataset(stations, samples_per_station=72)
    print(f"  {len(df)} samples generated")

    X, y, encoders, feature_cols = prepare_features(df, fit=True)
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

    print("Training Random Forest model...")
    model = RandomForestRegressor(
        n_estimators=200,
        max_depth=12,
        min_samples_split=5,
        min_samples_leaf=2,
        random_state=42,
        n_jobs=-1
    )
    model.fit(X_train, y_train)

    if eval_mode:
        y_pred = model.predict(X_test)
        mae = mean_absolute_error(y_test, y_pred)
        rmse = np.sqrt(mean_squared_error(y_test, y_pred))
        r2 = r2_score(y_test, y_pred)
        cv_scores = cross_val_score(model, X, y, cv=5, scoring='r2')
        print("\n── Evaluation Metrics ─────────────────────────")
        print(f"  MAE  : {mae:.2f} percentage points")
        print(f"  RMSE : {rmse:.2f} percentage points")
        print(f"  R²   : {r2:.4f}")
        print(f"  CV R²: {cv_scores.mean():.4f} ± {cv_scores.std():.4f}")
        print("\n── Feature Importances ────────────────────────")
        for feat, imp in sorted(zip(feature_cols, model.feature_importances_), key=lambda x: -x[1]):
            bar = '█' * int(imp * 50)
            print(f"  {feat:<22} {bar} {imp:.4f}")

    joblib.dump(model, MODEL_PATH)
    joblib.dump({'encoders': encoders, 'feature_cols': feature_cols}, ENCODERS_PATH)
    print(f"\nModel saved → {MODEL_PATH}")
    print(f"Encoders saved → {ENCODERS_PATH}")


def predict_congestion(station, hour=None, dow=None, month=None):
    """Load saved model and predict congestion for a station at a given time."""
    model = joblib.load(MODEL_PATH)
    meta = joblib.load(ENCODERS_PATH)
    encoders = meta['encoders']
    feature_cols = meta['feature_cols']

    if hour is None:
        now = datetime.now()
        hour = now.hour
        dow = now.weekday()
        month = now.month

    no_chargers = max(1, station.get('no_of_chargers', 1))
    available = station.get('available', no_chargers // 2)
    utilization = 1 - (available / no_chargers)

    row = {
        'hour_of_day': hour,
        'day_of_week': dow,
        'month': month,
        'is_weekend': int(dow >= 5),
        'is_peak_morning': int(8 <= hour <= 10),
        'is_peak_evening': int(17 <= hour <= 20),
        'no_of_chargers': no_chargers,
        'utilization_ratio': utilization,
        'vendor': station.get('vendor', 'Unknown'),
        'city': station.get('city', 'New Delhi'),
        'charging_type': station.get('charging_type', 'Charging'),
        'congestion': 0  # placeholder
    }
    df = pd.DataFrame([row])
    X, _, _, _ = prepare_features(df, encoders=encoders, fit=False)
    pred = model.predict(X)[0]
    return float(np.clip(pred, 0, 100))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--eval', action='store_true', help='Print evaluation metrics')
    args = parser.parse_args()
    train(eval_mode=args.eval)
