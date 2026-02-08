"""Frontend Agent factory."""

import os
from pathlib import Path

from deepagents import create_deep_agent
from deepagents.backends import StateBackend
from langchain_aws import ChatBedrock

from src.prompts import SYSTEM_PROMPT
from src.skills import SkillsMiddleware
from src.subagents import SUBAGENTS
from src.tools import build_app, fetch_url, http_request, web_search

# Skills directory path
SKILLS_DIR = Path(__file__).parent.parent / "skills"
ASSISTANT_ID = "frontend-agent"

# Default Bedrock model ID (Anthropic Claude on AWS Bedrock)
DEFAULT_BEDROCK_MODEL = "anthropic.claude-3-5-sonnet-20241022-v2:0"


def create_frontend_agent():
    """Create frontend development agent with StateBackend.

    All files stored in LangGraph state and streamed to UI.
    File organization by path convention:
    - /memory/* → Agent memory files (shown in memory panel)
    - Everything else → App/code files (shown in filesystem panel)

    No persistent filesystem - everything is per-session and virtual.

    LLM: AWS Bedrock (ChatBedrock). Uses AWS credentials (env or IAM role)
    and MODEL / AWS_REGION env vars.
    """
    tools = [http_request, web_search, fetch_url, build_app]

    # Single StateBackend - paths are preserved as-is
    def backend_factory(rt):
        return StateBackend(rt)

    middleware = [
        SkillsMiddleware(
            skills_dir=SKILLS_DIR,
            assistant_id=ASSISTANT_ID,
            auto_inject_skills=["frontend-design"],  # Always inject this skill
        ),
    ]

    # Bedrock model ID, e.g. anthropic.claude-3-5-sonnet-20241022-v2:0
    model_id = (os.environ.get("MODEL") or DEFAULT_BEDROCK_MODEL).strip()

    region = os.environ.get("AWS_REGION", "us-east-1")

    model = ChatBedrock(
        model_id=model_id,
        region_name=region,
        model_kwargs={"max_tokens": 20000},
    )

    return create_deep_agent(
        model=model,
        system_prompt=SYSTEM_PROMPT,
        tools=tools,
        middleware=middleware,
        backend=backend_factory,
        subagents=SUBAGENTS,
    )


# Entry point for langgraph.json
agent = create_frontend_agent()
