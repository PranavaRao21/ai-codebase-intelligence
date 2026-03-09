"""
MongoDB connection and initialization
"""
import os
import logging
from motor.motor_asyncio import AsyncIOMotorClient

logger = logging.getLogger(__name__)

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "codebase_intelligence")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]


async def init_db():
    """Initialize database with indexes."""
    try:
        await db.repositories.create_index("repo_id", unique=True)
        await db.repositories.create_index("repo_url")
        await db.repositories.create_index("created_at")
        logger.info(f"Connected to MongoDB at {MONGO_URL}")
    except Exception as e:
        logger.error(f"Failed to connect to MongoDB: {e}")
        raise
