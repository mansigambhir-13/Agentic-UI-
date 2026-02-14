"""Frontend Agent factory."""

import logging
import os
import sys
import time
from pathlib import Path
from typing import Any
from uuid import UUID

import botocore.config
from deepagents import create_deep_agent
from deepagents.backends import StateBackend
from langchain_aws import ChatBedrock
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.messages import BaseMessage
from langchain_core.outputs import LLMResult

from src.prompts import SYSTEM_PROMPT
from src.skills import SkillsMiddleware
from src.subagents import SUBAGENTS
from src.tools import build_app, fetch_url, http_request, web_search

# Configure root logger for agent visibility
logging.basicConfig(
    level=logging.INFO,
    format="[agent] %(asctime)s %(levelname)s %(message)s",
    datefmt="%H:%M:%S",
    stream=sys.stdout,
    force=True,
)
logger = logging.getLogger("agent")


class AgentStepLogger(BaseCallbackHandler):
    """Logs every LLM call and tool invocation to stdout for CloudWatch."""

    def __init__(self) -> None:
        self._llm_starts: dict[UUID, float] = {}
        self._tool_starts: dict[UUID, float] = {}
        self._step = 0

    def on_llm_start(self, serialized: dict[str, Any], prompts: list[str], *, run_id: UUID, **kwargs: Any) -> None:
        self._llm_starts[run_id] = time.time()
        self._step += 1
        msg_count = len(prompts) if prompts else 0
        logger.info("STEP %d: LLM call started (messages=%d)", self._step, msg_count)

    def on_chat_model_start(self, serialized: dict[str, Any], messages: list[list[BaseMessage]], *, run_id: UUID, **kwargs: Any) -> None:
        self._llm_starts[run_id] = time.time()
        self._step += 1
        msg_count = sum(len(m) for m in messages) if messages else 0
        logger.info("STEP %d: Bedrock call started (messages=%d)", self._step, msg_count)

    def on_llm_end(self, response: LLMResult, *, run_id: UUID, **kwargs: Any) -> None:
        elapsed = time.time() - self._llm_starts.pop(run_id, time.time())
        # Extract tool calls from response if present
        tool_calls = []
        if response and response.generations:
            for gen_list in response.generations:
                for gen in gen_list:
                    msg = getattr(gen, "message", None)
                    if msg and hasattr(msg, "tool_calls") and msg.tool_calls:
                        tool_calls = [tc.get("name", "?") for tc in msg.tool_calls]
        if tool_calls:
            logger.info("STEP %d: Bedrock responded in %.1fs → tool_calls: %s", self._step, elapsed, ", ".join(tool_calls))
        else:
            # Get text length
            text_len = 0
            if response and response.generations:
                for gen_list in response.generations:
                    for gen in gen_list:
                        text_len += len(gen.text) if gen.text else 0
            logger.info("STEP %d: Bedrock responded in %.1fs → text (%d chars)", self._step, elapsed, text_len)

    def on_llm_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        elapsed = time.time() - self._llm_starts.pop(run_id, time.time())
        logger.error("STEP %d: Bedrock ERROR after %.1fs: %s", self._step, elapsed, error)

    def on_tool_start(self, serialized: dict[str, Any], input_str: str, *, run_id: UUID, **kwargs: Any) -> None:
        self._tool_starts[run_id] = time.time()
        tool_name = serialized.get("name", "unknown")
        # Truncate long inputs
        display_input = input_str[:200] + "..." if len(input_str) > 200 else input_str
        logger.info("STEP %d: Tool '%s' started: %s", self._step, tool_name, display_input)

    def on_tool_end(self, output: str, *, run_id: UUID, **kwargs: Any) -> None:
        elapsed = time.time() - self._tool_starts.pop(run_id, time.time())
        output_preview = str(output)[:300] + "..." if len(str(output)) > 300 else str(output)
        logger.info("STEP %d: Tool finished in %.1fs: %s", self._step, elapsed, output_preview)

    def on_tool_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        elapsed = time.time() - self._tool_starts.pop(run_id, time.time())
        logger.error("STEP %d: Tool ERROR after %.1fs: %s", self._step, elapsed, error)


# Skills directory path
SKILLS_DIR = Path(__file__).parent.parent / "skills"
ASSISTANT_ID = "frontend-agent"

# Default Bedrock model ID (cross-region inference profile for on-demand invocation)
DEFAULT_BEDROCK_MODEL = "us.anthropic.claude-sonnet-4-5-20250929-v1:0"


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

    # Increase connection pool from default 10 to 50 to prevent
    # "Connection pool is full, discarding connection" warnings
    bedrock_config = botocore.config.Config(
        max_pool_connections=50,
        connect_timeout=10,
        read_timeout=300,
        retries={"max_attempts": 3, "mode": "adaptive"},
    )

    step_logger = AgentStepLogger()

    model = ChatBedrock(
        model_id=model_id,
        region_name=region,
        model_kwargs={"max_tokens": 20000},
        streaming=True,
        config=bedrock_config,
        callbacks=[step_logger],
    )

    logger.info("Agent created: model=%s region=%s", model_id, region)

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
