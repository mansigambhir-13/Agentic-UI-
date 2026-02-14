"""End-to-end test for the deployed agent backend.

Tests the full flow:
1. Create a thread
2. Send a user message
3. Stream the SSE response
4. Validate: model, designer sub-agent call, file creation, build
"""

import json
import sys
import time
import requests

BACKEND_URL = "https://a5saphwb8u.us-east-1.awsapprunner.com"
ASSISTANT_ID = "frontend"  # graph_id from langgraph.json
TEST_PROMPT = "Create a simple landing page for a coffee shop called 'Bean & Brew'. Keep it minimal — just a hero section with a headline, tagline, and a CTA button."

# Test result tracking
results = {
    "thread_created": False,
    "run_started": False,
    "stream_received_events": 0,
    "model_confirmed": False,
    "designer_subagent_called": False,
    "files_created": [],
    "todos_created": False,
    "build_triggered": False,
    "build_succeeded": False,
    "agent_responded": False,
    "errors": [],
}


def log(msg):
    print(f"[TEST] {msg}", flush=True)


def test_health():
    """Test 0: Health check."""
    log("--- Health Check ---")
    resp = requests.get(f"{BACKEND_URL}/ok", timeout=10)
    assert resp.status_code == 200, f"Health check failed: {resp.status_code}"
    log(f"  OK: {resp.json()}")


def test_assistants():
    """Test 1: Verify assistant/graph is registered."""
    log("--- Checking Assistants ---")
    resp = requests.post(
        f"{BACKEND_URL}/assistants/search",
        json={},
        headers={"Content-Type": "application/json"},
        timeout=10,
    )
    assert resp.status_code == 200, f"Assistants search failed: {resp.status_code}"
    assistants = resp.json()
    log(f"  Found {len(assistants)} assistant(s)")
    for a in assistants:
        log(f"    - {a['name']} (graph_id={a['graph_id']}, id={a['assistant_id']})")
    assert any(a["graph_id"] == ASSISTANT_ID for a in assistants), (
        f"No assistant with graph_id='{ASSISTANT_ID}' found"
    )
    log("  OK: 'frontend' graph registered")


def create_thread():
    """Test 2: Create a thread."""
    log("--- Creating Thread ---")
    resp = requests.post(
        f"{BACKEND_URL}/threads",
        json={},
        headers={"Content-Type": "application/json"},
        timeout=10,
    )
    assert resp.status_code == 200, f"Thread creation failed: {resp.status_code}"
    thread = resp.json()
    thread_id = thread["thread_id"]
    log(f"  Thread: {thread_id}")
    results["thread_created"] = True
    return thread_id


def stream_run(thread_id: str):
    """Test 3: Send message and stream the response via SSE."""
    log("--- Sending Message & Streaming ---")
    log(f"  Prompt: {TEST_PROMPT[:80]}...")

    payload = {
        "assistant_id": ASSISTANT_ID,
        "input": {
            "messages": [
                {
                    "role": "human",
                    "content": TEST_PROMPT,
                }
            ]
        },
        "config": {
            "recursion_limit": 150,
        },
        "stream_mode": ["values"],
    }

    resp = requests.post(
        f"{BACKEND_URL}/threads/{thread_id}/runs/stream",
        json=payload,
        headers={"Content-Type": "application/json", "Accept": "text/event-stream"},
        stream=True,
        timeout=600,  # 10 min — agent can take a while
    )

    assert resp.status_code == 200, f"Run failed to start: {resp.status_code} {resp.text[:500]}"
    results["run_started"] = True
    log("  Stream started, processing events...")

    event_type = None
    event_data_lines = []
    last_files = {}
    last_todos = []
    last_messages = []
    event_count = 0

    for raw_line in resp.iter_lines(decode_unicode=True):
        if raw_line is None:
            continue

        line = raw_line

        # SSE parsing
        if line.startswith("event:"):
            event_type = line[len("event:"):].strip()
            event_data_lines = []
            continue

        if line.startswith("data:"):
            event_data_lines.append(line[len("data:"):].strip())
            continue

        if line == "" and event_type and event_data_lines:
            # End of event — process it
            event_count += 1
            results["stream_received_events"] = event_count
            raw_data = "\n".join(event_data_lines)

            try:
                data = json.loads(raw_data)
            except json.JSONDecodeError:
                event_type = None
                event_data_lines = []
                continue

            # --- Process event types ---
            if event_type == "metadata":
                run_id = data.get("run_id", "?")
                log(f"  [metadata] run_id={run_id}")

            elif event_type == "values":
                # Extract messages
                messages = data.get("messages", [])
                if messages:
                    last_messages = messages
                    # Check latest AI message for tool calls
                    for msg in reversed(messages):
                        if msg.get("type") == "ai" or msg.get("role") == "assistant":
                            content = msg.get("content", "")
                            tool_calls = msg.get("tool_calls", [])

                            # Check for designer sub-agent call
                            for tc in tool_calls:
                                tc_name = tc.get("name", "")
                                tc_args = tc.get("args", {})
                                if tc_name == "task":
                                    subagent = tc_args.get("subagent_type", "") if isinstance(tc_args, dict) else ""
                                    if subagent == "designer":
                                        results["designer_subagent_called"] = True
                                        log("  >>> Designer sub-agent CALLED!")
                                    elif subagent == "image-researcher":
                                        log("  >>> Image researcher sub-agent called")

                                if tc_name == "build_app":
                                    results["build_triggered"] = True
                                    log("  >>> build_app CALLED!")

                                if tc_name == "write_todos":
                                    results["todos_created"] = True
                                    log("  >>> write_todos CALLED!")

                                if tc_name == "write_file":
                                    path = tc_args.get("path", "?") if isinstance(tc_args, dict) else "?"
                                    log(f"  >>> write_file: {path}")

                            # If it's a text response (final answer)
                            if isinstance(content, str) and len(content) > 50 and not tool_calls:
                                results["agent_responded"] = True
                                log(f"  [AI response] {content[:150]}...")

                            break  # Only check latest AI message

                # Extract files
                files = data.get("files", {})
                if files and files != last_files:
                    new_files = set(files.keys()) - set(last_files.keys())
                    for f in new_files:
                        results["files_created"].append(f)
                        log(f"  [file created] {f}")
                    last_files = files

                # Extract todos
                todos = data.get("todos", [])
                if todos and todos != last_todos:
                    log(f"  [todos] {len(todos)} items")
                    last_todos = todos

            elif event_type == "error":
                error_msg = data.get("message", data.get("error", str(data)))
                results["errors"].append(error_msg)
                log(f"  [ERROR] {error_msg}")

            elif event_type == "end":
                log("  [end] Stream complete")

            # Reset for next event
            event_type = None
            event_data_lines = []

    # Check for build success in tool messages
    for msg in last_messages:
        if msg.get("type") == "tool" and msg.get("name") == "build_app":
            content = msg.get("content", "")
            if isinstance(content, str) and ("success" in content.lower() or "compiled" in content.lower() or "build succeeded" in content.lower()):
                results["build_succeeded"] = True
                log("  >>> Build SUCCEEDED!")
            elif isinstance(content, str) and "error" in content.lower():
                log(f"  >>> Build had errors: {content[:200]}")

    return last_files, last_messages


def check_files(files: dict):
    """Test 4: Validate essential files were created."""
    log("--- Checking Created Files ---")

    essential_files = [
        "package.json",
        "tailwind.config",
        "globals.css",
        "layout.tsx",
        "page.tsx",
        "utils.ts",
    ]

    all_paths = list(files.keys())
    log(f"  Total files: {len(all_paths)}")
    for p in sorted(all_paths):
        log(f"    {p}")

    for pattern in essential_files:
        found = any(pattern in p for p in all_paths)
        status = "OK" if found else "MISSING"
        log(f"  [{status}] {pattern}")

    # Check package.json has correct Next.js version
    for path, content in files.items():
        if "package.json" in path and isinstance(content, str):
            try:
                pkg = json.loads(content)
                next_ver = pkg.get("dependencies", {}).get("next", "?")
                log(f"  Next.js version: {next_ver}")
                if "14.2.15" in next_ver:
                    log("  OK: Next.js 14.2.15 (matches prompt)")
                else:
                    log(f"  WARN: Expected 14.2.15, got {next_ver}")
            except json.JSONDecodeError:
                pass


def check_messages_for_model(messages: list):
    """Check if any message metadata reveals the model used."""
    log("--- Checking Model Info ---")
    for msg in messages:
        metadata = msg.get("response_metadata", {})
        model = metadata.get("model_id", metadata.get("model", ""))
        if model:
            log(f"  Model: {model}")
            if "sonnet-4-5" in model or "claude-sonnet-4-5" in model:
                results["model_confirmed"] = True
                log("  OK: Claude Sonnet 4.5 confirmed!")
                return
    log("  INFO: Model not in message metadata (normal for Bedrock)")


def print_summary():
    """Print test results summary."""
    log("")
    log("=" * 60)
    log("  END-TO-END TEST RESULTS")
    log("=" * 60)

    checks = [
        ("Thread created", results["thread_created"]),
        ("Run started (SSE stream)", results["run_started"]),
        ("Stream events received", results["stream_received_events"] > 0),
        ("Designer sub-agent called", results["designer_subagent_called"]),
        ("Todos created (write_todos)", results["todos_created"]),
        ("Files created", len(results["files_created"]) > 0),
        ("Build triggered (build_app)", results["build_triggered"]),
        ("Build succeeded", results["build_succeeded"]),
        ("Agent gave final response", results["agent_responded"]),
        ("No errors", len(results["errors"]) == 0),
    ]

    passed = 0
    failed = 0
    for label, ok in checks:
        status = "PASS" if ok else "FAIL"
        if ok:
            passed += 1
        else:
            failed += 1
        extra = ""
        if label == "Stream events received":
            extra = f" ({results['stream_received_events']} events)"
        if label == "Files created":
            extra = f" ({len(results['files_created'])} files)"
        log(f"  [{status}] {label}{extra}")

    if results["errors"]:
        log("")
        log("  Errors encountered:")
        for e in results["errors"]:
            log(f"    - {e[:200]}")

    log("")
    log(f"  Result: {passed}/{passed+failed} checks passed")
    log("=" * 60)

    return failed == 0


def main():
    log("Starting end-to-end test against deployed backend")
    log(f"Backend: {BACKEND_URL}")
    log("")

    try:
        test_health()
        test_assistants()
        thread_id = create_thread()
        files, messages = stream_run(thread_id)
        check_files(files)
        check_messages_for_model(messages)
        all_passed = print_summary()
        sys.exit(0 if all_passed else 1)
    except Exception as e:
        log(f"FATAL: {e}")
        import traceback
        traceback.print_exc()
        print_summary()
        sys.exit(1)


if __name__ == "__main__":
    main()
