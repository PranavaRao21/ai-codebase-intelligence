"""
Repository Analyzer Module
Clones GitHub repos, detects languages, extracts AST-based metrics.
"""
import os
import ast
import uuid
import shutil
import logging
import tempfile
from datetime import datetime
from pathlib import Path
from typing import List, Dict, Any, Optional
from collections import defaultdict

import git
from radon.complexity import cc_visit
from radon.metrics import mi_visit
from radon.raw import analyze

from core.database import db

logger = logging.getLogger(__name__)

SUPPORTED_EXTENSIONS = {
    ".py": "Python",
    ".js": "JavaScript",
    ".ts": "TypeScript",
    ".java": "Java",
    ".go": "Go",
    ".rb": "Ruby",
    ".cpp": "C++",
    ".c": "C",
    ".cs": "C#",
    ".rs": "Rust",
}


class RepositoryAnalyzer:
    def __init__(self):
        self.tmp_dir = None
        self.repo = None

    async def initialize(self, repo_url: str, branch: str) -> str:
        """Register a new repo analysis task and return repo_id."""
        repo_id = str(uuid.uuid4())
        await db.repositories.insert_one({
            "repo_id": repo_id,
            "repo_url": repo_url,
            "branch": branch,
            "status": "queued",
            "created_at": datetime.utcnow().isoformat(),
            "features": [],
            "predictions": [],
            "summary": {}
        })
        return repo_id

    async def analyze(self, repo_id: str, repo_url: str, branch: str, max_files: int) -> List[Dict]:
        """Full analysis pipeline: clone → parse → extract metrics."""
        self.tmp_dir = tempfile.mkdtemp(prefix="codebase_intel_")
        features = []

        try:
            logger.info(f"Cloning {repo_url} (branch: {branch})")
            await db.repositories.update_one(
                {"repo_id": repo_id},
                {"$set": {"status": "cloning"}}
            )
            self.repo = git.Repo.clone_from(repo_url, self.tmp_dir, branch=branch, depth=50)

            await db.repositories.update_one(
                {"repo_id": repo_id},
                {"$set": {"status": "analyzing"}}
            )

            # Get git churn data
            churn_map = self._compute_churn()

            # Collect files
            all_files = self._collect_files(max_files)
            logger.info(f"Found {len(all_files)} files to analyse")

            # Build dependency map
            dep_map = self._build_dependency_graph(all_files)

            for file_path in all_files:
                rel_path = os.path.relpath(file_path, self.tmp_dir)
                try:
                    metrics = self._extract_metrics(file_path, rel_path, churn_map, dep_map)
                    if metrics:
                        features.append(metrics)
                except Exception as e:
                    logger.warning(f"Failed to extract metrics from {rel_path}: {e}")

            logger.info(f"Extracted metrics from {len(features)} files")
            return features

        finally:
            if self.tmp_dir and os.path.exists(self.tmp_dir):
                shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _collect_files(self, max_files: int) -> List[str]:
        """Walk directory and collect supported source files."""
        files = []
        skip_dirs = {".git", "node_modules", "__pycache__", ".venv", "venv",
                     "dist", "build", ".idea", ".vscode", "vendor"}

        for root, dirs, filenames in os.walk(self.tmp_dir):
            dirs[:] = [d for d in dirs if d not in skip_dirs]
            for fname in filenames:
                ext = Path(fname).suffix.lower()
                if ext in SUPPORTED_EXTENSIONS:
                    files.append(os.path.join(root, fname))
                    if len(files) >= max_files:
                        return files
        return files

    def _compute_churn(self) -> Dict[str, int]:
        """Compute file churn from git commit history."""
        churn = defaultdict(int)
        try:
            for commit in self.repo.iter_commits(max_count=100):
                for item in commit.stats.files:
                    churn[item] += 1
        except Exception as e:
            logger.warning(f"Could not compute churn: {e}")
        return dict(churn)

    def _build_dependency_graph(self, files: List[str]) -> Dict[str, int]:
        """Build import dependency graph and compute in-degree for each file."""
        file_names = {Path(f).stem for f in files}
        degree = defaultdict(int)

        for file_path in files:
            ext = Path(file_path).suffix.lower()
            if ext != ".py":
                continue
            try:
                with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                    source = f.read()
                tree = ast.parse(source)
                for node in ast.walk(tree):
                    if isinstance(node, (ast.Import, ast.ImportFrom)):
                        if isinstance(node, ast.ImportFrom) and node.module:
                            mod = node.module.split(".")[0]
                            if mod in file_names:
                                degree[mod] += 1
            except Exception:
                pass
        return dict(degree)

    def _extract_metrics(self, file_path: str, rel_path: str,
                          churn_map: Dict, dep_map: Dict) -> Optional[Dict[str, Any]]:
        """Extract all metrics from a single file."""
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            source = f.read()

        if not source.strip():
            return None

        ext = Path(file_path).suffix.lower()
        lang = SUPPORTED_EXTENSIONS.get(ext, "Unknown")
        file_size = os.path.getsize(file_path)

        # Default metrics
        metrics = {
            "file_name": rel_path,
            "language": lang,
            "loc": 0,
            "sloc": 0,
            "comment_ratio": 0.0,
            "complexity": 0,
            "avg_complexity": 0.0,
            "nesting_depth": 0,
            "imports_count": 0,
            "function_count": 0,
            "class_count": 0,
            "file_size_kb": round(file_size / 1024, 2),
            "churn": churn_map.get(rel_path, churn_map.get(rel_path.replace("\\", "/"), 0)),
            "dependency_degree": dep_map.get(Path(file_path).stem, 0),
            "maintainability_index": 100.0,
        }

        # Python-specific deep analysis
        if ext == ".py":
            metrics.update(self._analyze_python(source))
        else:
            # Generic line-based analysis for other languages
            lines = source.splitlines()
            metrics["loc"] = len(lines)
            comment_lines = sum(1 for l in lines if l.strip().startswith(("//", "#", "/*", "*")))
            metrics["comment_ratio"] = round(comment_lines / max(len(lines), 1), 3)
            metrics["imports_count"] = sum(1 for l in lines
                                           if any(l.strip().startswith(k)
                                                  for k in ("import ", "require(", "from ", "using ", "#include")))

        return metrics

    def _analyze_python(self, source: str) -> Dict[str, Any]:
        """Deep Python analysis using radon and ast."""
        result = {}
        try:
            raw = analyze(source)
            result["loc"] = raw.loc
            result["sloc"] = raw.sloc
            comment_ratio = raw.comments / max(raw.loc, 1)
            result["comment_ratio"] = round(comment_ratio, 3)
        except Exception:
            lines = source.splitlines()
            result["loc"] = len(lines)
            result["sloc"] = len([l for l in lines if l.strip()])
            result["comment_ratio"] = 0.0

        try:
            complexities = cc_visit(source)
            if complexities:
                total_cc = sum(c.complexity for c in complexities)
                result["complexity"] = total_cc
                result["avg_complexity"] = round(total_cc / len(complexities), 2)
            else:
                result["complexity"] = 1
                result["avg_complexity"] = 1.0
        except Exception:
            result["complexity"] = 0
            result["avg_complexity"] = 0.0

        try:
            mi = mi_visit(source, multi=True)
            result["maintainability_index"] = round(mi, 2)
        except Exception:
            result["maintainability_index"] = 50.0

        try:
            tree = ast.parse(source)
            result["imports_count"] = sum(1 for n in ast.walk(tree)
                                          if isinstance(n, (ast.Import, ast.ImportFrom)))
            result["function_count"] = sum(1 for n in ast.walk(tree)
                                            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)))
            result["class_count"] = sum(1 for n in ast.walk(tree)
                                         if isinstance(n, ast.ClassDef))
            result["nesting_depth"] = self._compute_nesting_depth(tree)
        except Exception:
            pass

        return result

    def _compute_nesting_depth(self, tree: ast.AST) -> int:
        """Compute maximum nesting depth of control structures."""
        max_depth = [0]

        def walk(node, depth):
            if isinstance(node, (ast.If, ast.For, ast.While, ast.With,
                                  ast.Try, ast.ExceptHandler)):
                depth += 1
                max_depth[0] = max(max_depth[0], depth)
            for child in ast.iter_child_nodes(node):
                walk(child, depth)

        walk(tree, 0)
        return max_depth[0]
