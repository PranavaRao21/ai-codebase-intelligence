# ⬡ AI Codebase Intelligence Engine

> Analyse any GitHub repository and predict module-level risk, maintainability score, and technical debt using machine learning.

![Architecture](https://via.placeholder.com/900x200/060d14/00c896?text=AI+Codebase+Intelligence+Engine)

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    React Dashboard (Port 3000)               │
│          Risk Heatmap │ Charts │ File Table │ Feature Importance │
└─────────────────────────────┬───────────────────────────────┘
                              │ REST API
┌─────────────────────────────▼───────────────────────────────┐
│                  FastAPI Backend (Port 8000)                  │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │  Repo        │  │  Feature     │  │  ML Predictor     │  │
│  │  Analyzer    │→ │  Extractor   │→ │  RF + XGBoost +   │  │
│  │  (GitPython  │  │  (AST+Radon) │  │  Isolation Forest │  │
│  │  + AST)      │  │              │  │                   │  │
│  └──────────────┘  └──────────────┘  └───────────────────┘  │
└─────────────────────────────┬───────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────┐
│                        MongoDB                               │
│          repositories collection (features + predictions)    │
└─────────────────────────────────────────────────────────────┘
```

---

## 📁 Folder Structure

```
ai-codebase-intelligence/
├── backend/
│   ├── main.py                 # FastAPI application entry
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── api/
│   │   └── routes.py           # REST API endpoints
│   ├── core/
│   │   ├── analyzer.py         # Repo cloning + metric extraction
│   │   └── database.py         # MongoDB connection
│   └── ml/
│       └── predictor.py        # ML pipeline (RF, XGBoost, IsoForest)
├── frontend/
│   ├── src/
│   │   ├── App.jsx             # Main dashboard (all-in-one)
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   ├── nginx.conf
│   └── Dockerfile
├── docker-compose.yml
└── README.md
```

---

## 🚀 Quick Start

### Option 1: Docker Compose (Recommended)

```bash
git clone <this-repo>
cd ai-codebase-intelligence

# Start all services
docker compose up --build

# Dashboard → http://localhost:3000
# API Docs  → http://localhost:8000/docs
```

### Option 2: Local Development

#### Backend
```bash
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Start MongoDB (or use Atlas connection string)
# Set env vars
export MONGO_URL=mongodb://localhost:27017
export DB_NAME=codebase_intelligence

# Run server
uvicorn main:app --reload --port 8000
```

#### Frontend
```bash
cd frontend
npm install
npm run dev   # → http://localhost:3000
```

---

## 📡 API Reference

### `POST /api/v1/analyze`
Start repository analysis (async).

```json
{
  "repo_url": "https://github.com/pallets/flask",
  "branch": "main",
  "max_files": 150
}
```

**Response:**
```json
{
  "repo_id": "uuid-here",
  "status": "processing",
  "message": "Repository analysis started. Poll /report/{repo_id} for results."
}
```

---

### `GET /api/v1/report/{repo_id}`
Get full analysis report.

**Response includes:**
- `status`: `queued | cloning | analyzing | completed | failed`
- `features`: raw extracted metrics per file
- `predictions`: ML predictions per file (risk, debt, maintainability)
- `summary`: aggregate stats

---

### `GET /api/v1/risk/{repo_id}/{file_name}`
Get detailed risk prediction for a specific file.

---

### `GET /api/v1/feature-importance/{repo_id}`
Get ML model feature importance scores.

---

### `GET /api/v1/repositories`
List all analysed repositories.

---

## 🤖 ML Pipeline

### Models Used

| Model | Purpose | Output |
|-------|---------|--------|
| Random Forest | Bug-proneness classification | Probability 0–1 |
| XGBoost | Ensemble member | Probability 0–1 |
| Isolation Forest | Anomaly detection | -1 (anomaly) / 1 (normal) |

### Label Strategy (Synthetic)

Since per-file bug labels are unavailable for arbitrary repos, we use **domain-driven synthetic labelling**:

```python
risk_score = (
  0.30 × norm(cyclomatic_complexity) +
  0.25 × norm(churn_rate) +
  0.15 × norm(lines_of_code) +
  0.15 × norm(nesting_depth) +
  0.10 × (1 − norm(comment_ratio)) +
  0.05 × (1 − norm(maintainability_index))
)

# Labels
bug_prone = risk_score > 0.45
technical_debt = "High" if risk_score > 0.65 else "Medium" if risk_score > 0.35 else "Low"
```

**This approach is grounded in:**
- McCabe's complexity research (complexity > 10 correlates with defects)
- Nagappan & Ball (2005): churn is a strong defect predictor
- Radon's Maintainability Index (MI < 20 = low maintainability)

**For production labelling, replace with:**
- [NASA MDP Dataset](https://nasa.github.io/building-intelligent-systems)  
- [PROMISE Defect Dataset](https://promise.site.uottawa.ca/SERepository)

### Metrics Extracted

| Metric | Description | Source |
|--------|-------------|--------|
| `loc` | Total lines of code | Radon |
| `sloc` | Source lines (no blanks/comments) | Radon |
| `complexity` | Total cyclomatic complexity | Radon CC |
| `avg_complexity` | Average per function | Radon CC |
| `maintainability_index` | Halstead-based MI (0–100) | Radon MI |
| `nesting_depth` | Max control flow nesting | Python AST |
| `imports_count` | Number of imports | AST |
| `function_count` | Number of functions/methods | AST |
| `class_count` | Number of class definitions | AST |
| `comment_ratio` | Comments / total lines | Radon |
| `churn` | Times file modified in git history | GitPython |
| `dependency_degree` | In-degree in import graph | Custom |
| `file_size_kb` | File size in kilobytes | OS |

### Evaluation

- **Cross-validation**: 5-fold CV with F1 scoring (when ≥ 10 files)
- **Feature importance**: Random Forest Gini importance
- **Anomaly detection**: Isolation Forest with 15% contamination

---

## 🎨 Dashboard Features

- **Risk Heatmap**: Visual grid of top 30 files coloured by risk
- **Feature Importance**: Horizontal bar chart of ML feature weights
- **High-Risk Bar Chart**: Side-by-side risk vs maintainability
- **Technical Debt Distribution**: Animated progress bars
- **Summary Cards**: Quick-glance health metrics
- **File Detail Modal**: Per-file radar chart + all raw metrics
- **Full File Table**: Sortable, clickable, risk bars inline

---

## 🐳 Deployment (AWS EC2 / Render)

### AWS EC2
```bash
# SSH into instance
ssh -i key.pem ec2-user@<your-ip>

# Install Docker
sudo yum install -y docker
sudo service docker start
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

# Deploy
git clone <repo>
cd ai-codebase-intelligence
docker-compose up -d --build
```

### Render
1. Create two Web Services (backend, frontend)
2. Add MongoDB Atlas connection string as env var
3. Deploy from GitHub

---

## 🧪 Testing

```bash
# Unit tests
cd backend
python -m pytest tests/ -v

# Test the API manually
curl -X POST http://localhost:8000/api/v1/analyze \
  -H "Content-Type: application/json" \
  -d '{"repo_url": "https://github.com/pallets/flask", "branch": "main"}'

# Test with a public repo
# flask, requests, httpx, fastapi itself all work well as test subjects
```

### Recommended Test Repositories
| Repo | Language | Files | Notes |
|------|----------|-------|-------|
| `pallets/flask` | Python | ~80 | Clean, well-maintained |
| `psf/requests` | Python | ~50 | Good churn variety |
| `tiangolo/fastapi` | Python | ~200 | Complex, high MI |
| `expressjs/express` | JS | ~60 | Multi-language test |

---

## ⚙️ Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MONGO_URL` | `mongodb://localhost:27017` | MongoDB connection string |
| `DB_NAME` | `codebase_intelligence` | Database name |

---

## 📄 License

MIT License — built for learning and production use.
