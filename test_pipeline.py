"""
Sample test script for AI Codebase Intelligence Engine
Tests the full pipeline against a public GitHub repository.
"""
import asyncio
import httpx
import time


API = "http://localhost:8000/api/v1"

# Use a small, public Python repo for quick testing
TEST_REPO = "https://github.com/psf/requests"
TEST_BRANCH = "main"


async def run_test():
    async with httpx.AsyncClient(timeout=30) as client:
        print("1. Health check...")
        r = await client.get("http://localhost:8000/health")
        assert r.status_code == 200
        print(f"   ✓ {r.json()}")

        print(f"\n2. Submitting analysis for: {TEST_REPO}")
        r = await client.post(f"{API}/analyze", json={
            "repo_url": TEST_REPO,
            "branch": TEST_BRANCH,
            "max_files": 30
        })
        assert r.status_code == 200
        data = r.json()
        repo_id = data["repo_id"]
        print(f"   ✓ repo_id: {repo_id}")

        print("\n3. Polling for results...")
        for i in range(60):
            await asyncio.sleep(5)
            r = await client.get(f"{API}/report/{repo_id}")
            d = r.json()
            status = d.get("status")
            print(f"   [{i*5}s] status: {status}")
            if status == "completed":
                print(f"\n4. Analysis complete!")
                summary = d.get("summary", {})
                print(f"   Total files:      {summary.get('total_files')}")
                print(f"   Avg risk score:   {summary.get('avg_risk_score')}")
                print(f"   Overall health:   {summary.get('overall_health')}")
                print(f"   High risk files:  {summary.get('high_risk_files')}")

                preds = d.get("predictions", [])
                if preds:
                    top = preds[0]
                    print(f"\n5. Highest-risk file:")
                    print(f"   File:            {top['file_name']}")
                    print(f"   Risk Score:      {top['risk_score']}")
                    print(f"   Technical Debt:  {top['technical_debt']}")
                    print(f"   Maintainability: {top['maintainability_score']}")
                    print(f"   Anomaly:         {top['is_anomaly']}")

                print("\n6. Feature Importance:")
                r2 = await client.get(f"{API}/feature-importance/{repo_id}")
                fi = r2.json()
                for feat, imp in list(fi["feature_importance"].items())[:5]:
                    print(f"   {feat}: {imp}")

                print("\n✅ All tests passed!")
                return
            elif status == "failed":
                print(f"   ✗ Analysis failed: {d.get('error')}")
                return

        print("✗ Timed out waiting for analysis")


if __name__ == "__main__":
    asyncio.run(run_test())
