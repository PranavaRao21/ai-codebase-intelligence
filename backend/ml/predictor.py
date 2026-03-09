"""
ML Predictor Module
Trains and applies Random Forest, XGBoost, and Isolation Forest
to predict bug-proneness, maintainability, and technical debt.

Label Strategy (Synthetic):
  Since labelled bug data is unavailable per-repo, we use a
  rule-based synthetic labelling approach:

  Risk Score (0-100):
    Weighted combination of normalised complexity, churn, LOC,
    nesting depth, and low comment ratio.

  Technical Debt Label:
    High   → risk_score > 65 OR complexity > 15
    Medium → risk_score 35–65
    Low    → risk_score < 35

  Bug-proneness:
    Trained on synthetic labels derived from the above thresholds.
    Isolation Forest detects anomalous/outlier files.

  For production, replace synthetic labels with:
    - NASA MDP dataset (https://promise.site.uottawa.ca/SERepository)
    - PROMISE software defect dataset
"""
import logging
import numpy as np
from typing import List, Dict, Any

from sklearn.ensemble import RandomForestClassifier, IsolationForest
from sklearn.preprocessing import MinMaxScaler
from sklearn.model_selection import cross_val_score
from sklearn.metrics import f1_score
import joblib

try:
    from xgboost import XGBClassifier
    HAS_XGB = True
except ImportError:
    HAS_XGB = False
    logging.warning("XGBoost not available, using Random Forest only.")

logger = logging.getLogger(__name__)

FEATURE_COLS = [
    "loc", "sloc", "complexity", "avg_complexity",
    "nesting_depth", "imports_count", "comment_ratio",
    "churn", "dependency_degree", "file_size_kb",
    "function_count", "class_count", "maintainability_index"
]

FEATURE_LABELS = {
    "loc": "Lines of Code",
    "sloc": "Source Lines",
    "complexity": "Cyclomatic Complexity",
    "avg_complexity": "Avg Complexity",
    "nesting_depth": "Nesting Depth",
    "imports_count": "Import Count",
    "comment_ratio": "Comment Ratio",
    "churn": "Churn Rate",
    "dependency_degree": "Dependency Degree",
    "file_size_kb": "File Size (KB)",
    "function_count": "Function Count",
    "class_count": "Class Count",
    "maintainability_index": "Maintainability Index"
}


class MLPredictor:
    def __init__(self):
        self.scaler = MinMaxScaler()
        self.rf_model = RandomForestClassifier(
            n_estimators=100, max_depth=8, random_state=42, n_jobs=-1
        )
        self.xgb_model = None
        if HAS_XGB:
            self.xgb_model = XGBClassifier(
                n_estimators=100, max_depth=6,
                learning_rate=0.1, random_state=42,
                eval_metric="logloss", use_label_encoder=False
            )
        self.iso_forest = IsolationForest(
            contamination=0.15, random_state=42, n_estimators=100
        )
        self._feature_importance = {}

    def _extract_feature_matrix(self, features: List[Dict]) -> np.ndarray:
        """Convert feature dicts to numpy matrix."""
        matrix = []
        for f in features:
            row = [float(f.get(col, 0) or 0) for col in FEATURE_COLS]
            matrix.append(row)
        return np.array(matrix)

    def _generate_synthetic_labels(self, X_raw: np.ndarray) -> np.ndarray:
        """
        Synthetic labelling strategy for bug-proneness (binary: 0/1).

        Rules (domain-driven heuristics from software engineering research):
          - High complexity (>10) → bug-prone
          - High churn (>5 commits) → bug-prone
          - High LOC (>300) → moderately bug-prone
          - Low comment ratio (<0.05) → slightly bug-prone
          - High nesting (>4) → bug-prone
          
        Final label = 1 if weighted score > threshold.
        """
        col = {name: i for i, name in enumerate(FEATURE_COLS)}

        complexity  = X_raw[:, col["complexity"]]
        churn       = X_raw[:, col["churn"]]
        loc         = X_raw[:, col["loc"]]
        nesting     = X_raw[:, col["nesting_depth"]]
        comment     = X_raw[:, col["comment_ratio"]]
        mi          = X_raw[:, col["maintainability_index"]]

        # Normalise each signal to 0–1
        def norm(arr):
            rng = arr.max() - arr.min()
            return (arr - arr.min()) / rng if rng > 0 else arr * 0

        score = (
            0.30 * norm(complexity) +
            0.25 * norm(churn) +
            0.15 * norm(loc) +
            0.15 * norm(nesting) +
            0.10 * (1 - norm(comment)) +
            0.05 * (1 - norm(mi))
        )
        labels = (score > 0.45).astype(int)
        return labels, score

    def _compute_risk_score(self, X_raw: np.ndarray, score: np.ndarray,
                             anomaly_labels: np.ndarray) -> np.ndarray:
        """Convert score (0–1) to risk score (0–100), boosted by anomaly detection."""
        risk = score * 100
        # Boost anomalous files by up to 15 points
        anomaly_boost = np.where(anomaly_labels == -1, 15, 0)
        risk = np.clip(risk + anomaly_boost, 0, 100)
        return np.round(risk, 1)

    def _compute_maintainability(self, X_raw: np.ndarray) -> np.ndarray:
        """Compute maintainability score (0–100) from MI index and complexity."""
        col = {name: i for i, name in enumerate(FEATURE_COLS)}
        mi = np.clip(X_raw[:, col["maintainability_index"]], 0, 100)
        complexity = X_raw[:, col["complexity"]]
        max_cc = max(complexity.max(), 1)
        cc_penalty = (complexity / max_cc) * 30
        score = np.clip(mi - cc_penalty, 0, 100)
        return np.round(score, 1)

    def _classify_debt(self, risk_scores: np.ndarray, X_raw: np.ndarray) -> List[str]:
        """Classify technical debt as Low / Medium / High."""
        col = {name: i for i, name in enumerate(FEATURE_COLS)}
        complexity = X_raw[:, col["complexity"]]
        labels = []
        for i, rs in enumerate(risk_scores):
            if rs > 65 or complexity[i] > 15:
                labels.append("High")
            elif rs > 35:
                labels.append("Medium")
            else:
                labels.append("Low")
        return labels

    def predict(self, features: List[Dict]) -> List[Dict[str, Any]]:
        """
        Run full ML pipeline:
        1. Extract feature matrix
        2. Generate synthetic labels
        3. Train RF + XGBoost classifiers
        4. Run Isolation Forest anomaly detection
        5. Compute risk/maintainability/debt predictions
        6. Return per-file predictions
        """
        if not features:
            return []

        X_raw = self._extract_feature_matrix(features)

        if X_raw.shape[0] < 5:
            logger.warning("Too few files for robust ML training, using heuristics only.")

        # Synthetic labels
        labels, scores = self._generate_synthetic_labels(X_raw)

        # Scale features
        X_scaled = self.scaler.fit_transform(X_raw)

        # Train models
        self.rf_model.fit(X_scaled, labels)
        rf_probs = self.rf_model.predict_proba(X_scaled)[:, 1]

        xgb_probs = rf_probs.copy()
        if self.xgb_model and X_scaled.shape[0] >= 10:
            self.xgb_model.fit(X_scaled, labels)
            xgb_probs = self.xgb_model.predict_proba(X_scaled)[:, 1]

        # Ensemble: average RF + XGBoost probabilities
        failure_probs = (rf_probs + xgb_probs) / 2

        # Anomaly detection
        anomaly_labels = self.iso_forest.fit_predict(X_scaled)

        # Risk and maintainability
        risk_scores = self._compute_risk_score(X_raw, scores, anomaly_labels)
        maintainability_scores = self._compute_maintainability(X_raw)
        debt_labels = self._classify_debt(risk_scores, X_raw)

        # Feature importance from RF
        importances = self.rf_model.feature_importances_
        self._feature_importance = {
            FEATURE_LABELS.get(col, col): round(float(imp), 4)
            for col, imp in zip(FEATURE_COLS, importances)
        }

        # Cross-validation (only if enough samples)
        cv_score = None
        if X_scaled.shape[0] >= 10:
            try:
                cv_scores = cross_val_score(
                    RandomForestClassifier(n_estimators=50, random_state=42),
                    X_scaled, labels, cv=min(5, X_scaled.shape[0]),
                    scoring="f1"
                )
                cv_score = round(float(cv_scores.mean()), 3)
            except Exception:
                pass

        # Build per-file predictions
        results = []
        for i, f in enumerate(features):
            is_anomaly = bool(anomaly_labels[i] == -1)
            pred = {
                "file_name": f["file_name"],
                "language": f.get("language", "Unknown"),
                "risk_score": float(risk_scores[i]),
                "failure_probability": round(float(failure_probs[i]), 3),
                "maintainability_score": float(maintainability_scores[i]),
                "technical_debt": debt_labels[i],
                "is_anomaly": is_anomaly,
                "metrics": {col: f.get(col, 0) for col in FEATURE_COLS},
                "cv_f1_score": cv_score,
                "model": "RF+XGBoost Ensemble" if self.xgb_model else "Random Forest"
            }
            results.append(pred)

        # Sort by risk descending
        results.sort(key=lambda x: x["risk_score"], reverse=True)
        return results

    def get_feature_importance(self) -> Dict[str, float]:
        if not self._feature_importance:
            return {FEATURE_LABELS.get(c, c): 0.0 for c in FEATURE_COLS}
        return dict(sorted(self._feature_importance.items(),
                            key=lambda x: x[1], reverse=True))
