"""
API Routes for AI Codebase Intelligence Engine
"""
import logging
from fastapi import APIRouter, HTTPException, BackgroundTasks
from pydantic import BaseModel, HttpUrl
from typing import Optional

from core.analyzer import RepositoryAnalyzer
from core.database import db
from ml.predictor import MLPredictor

logger = logging.getLogger(__name__)
router = APIRouter()


class AnalyzeRequest(BaseModel):
    repo_url: str
    branch: Optional[str] = "main"
    max_files: Optional[int] = 200


class AnalyzeResponse(BaseModel):
    repo_id: str
    status: str
    message: str


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_repository(request: AnalyzeRequest, background_tasks: BackgroundTasks):
    """
    Clone and analyse a GitHub repository.
    Extracts metrics, runs ML predictions, stores results.
    """
    try:
        analyzer = RepositoryAnalyzer()
        repo_id = await analyzer.initialize(request.repo_url, request.branch)

        background_tasks.add_task(
            run_full_analysis,
            repo_id,
            request.repo_url,
            request.branch,
            request.max_files
        )

        return AnalyzeResponse(
            repo_id=repo_id,
            status="processing",
            message="Repository analysis started. Poll /report/{repo_id} for results."
        )
    except Exception as e:
        logger.error(f"Failed to start analysis: {e}")
        raise HTTPException(status_code=500, detail=str(e))


async def run_full_analysis(repo_id: str, repo_url: str, branch: str, max_files: int):
    """Background task: full analysis pipeline."""
    try:
        analyzer = RepositoryAnalyzer()
        features = await analyzer.analyze(repo_id, repo_url, branch, max_files)

        predictor = MLPredictor()
        predictions = predictor.predict(features)

        await db.repositories.update_one(
            {"repo_id": repo_id},
            {"$set": {
                "status": "completed",
                "features": features,
                "predictions": predictions,
                "summary": compute_summary(features, predictions)
            }}
        )
        logger.info(f"Analysis completed for repo_id: {repo_id}")
    except Exception as e:
        logger.error(f"Analysis failed for {repo_id}: {e}")
        await db.repositories.update_one(
            {"repo_id": repo_id},
            {"$set": {"status": "failed", "error": str(e)}}
        )


def compute_summary(features: list, predictions: list) -> dict:
    if not predictions:
        return {}

    risk_scores = [p.get("risk_score", 0) for p in predictions]
    maintainability = [p.get("maintainability_score", 0) for p in predictions]
    debt_counts = {"Low": 0, "Medium": 0, "High": 0}

    for p in predictions:
        debt = p.get("technical_debt", "Low")
        debt_counts[debt] = debt_counts.get(debt, 0) + 1

    return {
        "total_files": len(features),
        "avg_risk_score": round(sum(risk_scores) / len(risk_scores), 2),
        "avg_maintainability": round(sum(maintainability) / len(maintainability), 2),
        "max_risk_score": round(max(risk_scores), 2),
        "debt_distribution": debt_counts,
        "high_risk_files": sum(1 for s in risk_scores if s > 70),
        "overall_health": "Poor" if sum(risk_scores) / len(risk_scores) > 65
                          else "Fair" if sum(risk_scores) / len(risk_scores) > 40
                          else "Good"
    }


@router.get("/report/{repo_id}")
async def get_report(repo_id: str):
    """Get full analysis report for a repository."""
    repo = await db.repositories.find_one({"repo_id": repo_id}, {"_id": 0})
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")
    return repo


@router.get("/risk/{repo_id}/{file_name:path}")
async def get_file_risk(repo_id: str, file_name: str):
    """Get risk details for a specific file."""
    repo = await db.repositories.find_one({"repo_id": repo_id}, {"_id": 0})
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")

    predictions = repo.get("predictions", [])
    file_pred = next((p for p in predictions if p.get("file_name") == file_name), None)

    if not file_pred:
        raise HTTPException(status_code=404, detail=f"File '{file_name}' not found in analysis")

    return file_pred


@router.get("/feature-importance/{repo_id}")
async def get_feature_importance(repo_id: str):
    """Get ML model feature importance scores."""
    predictor = MLPredictor()
    importance = predictor.get_feature_importance()
    return {"repo_id": repo_id, "feature_importance": importance}


@router.get("/repositories")
async def list_repositories():
    """List all analysed repositories."""
    repos = await db.repositories.find(
        {},
        {"_id": 0, "repo_id": 1, "repo_url": 1, "status": 1, "created_at": 1, "summary": 1}
    ).to_list(50)
    return {"repositories": repos}
