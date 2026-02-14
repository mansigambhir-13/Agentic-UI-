#!/bin/bash
# Production entrypoint with process supervision.
# Monitors langgraph, keepalive proxy, and nginx.
# Features: crash counting, memory monitoring, graceful shutdown.

set -o pipefail

# --- Crash tracking ---
LG_CRASH_COUNT=0
KA_CRASH_COUNT=0
NX_CRASH_COUNT=0
MAX_CRASH_WARN=10  # Log warning after this many crashes

# --- Memory threshold (bytes) — warn at 3.5GB of 4GB ---
MEM_WARN_THRESHOLD=$((3500 * 1024 * 1024))

start_langgraph() {
    echo "[supervisor] Starting LangGraph API on port 8001..."
    # CRITICAL: Disable the file watcher (watchfiles) that fires "3 changes detected"
    # every 10 seconds. This watcher can trigger uvicorn reloads mid-stream, killing
    # active SSE connections. In production Docker, there are no code changes to watch.
    export WATCHFILES_FORCE_POLLING=false
    export LANGSMITH_TRACING=false
    langgraph dev --host 0.0.0.0 --port 8001 --no-reload 2>/dev/null &
    LANGGRAPH_PID=$!
    # If --no-reload isn't supported, fall back without it
    sleep 2
    if ! kill -0 $LANGGRAPH_PID 2>/dev/null; then
        echo "[supervisor] --no-reload not supported, starting without it..."
        langgraph dev --host 0.0.0.0 --port 8001 &
        LANGGRAPH_PID=$!
    fi
}

start_keepalive() {
    echo "[supervisor] Starting SSE keepalive proxy on port 8002..."
    python3 /deps/keepalive_proxy.py &
    KEEPALIVE_PID=$!
}

start_nginx() {
    echo "[supervisor] Starting nginx on port 8000..."
    nginx -c /etc/nginx/nginx.conf &
    NGINX_PID=$!
}

check_memory() {
    # Read RSS of all processes in KB, convert to bytes
    local total_kb
    total_kb=$(ps -eo rss --no-headers 2>/dev/null | awk '{s+=$1} END {print s}')
    if [ -n "$total_kb" ]; then
        local total_bytes=$((total_kb * 1024))
        if [ "$total_bytes" -gt "$MEM_WARN_THRESHOLD" ]; then
            local total_mb=$((total_kb / 1024))
            echo "[supervisor] WARNING: High memory usage: ${total_mb}MB"
        fi
    fi
}

# --- Graceful shutdown ---
cleanup() {
    echo "[supervisor] Shutting down..."
    kill $LANGGRAPH_PID $KEEPALIVE_PID $NGINX_PID 2>/dev/null
    wait
    exit 0
}
trap cleanup SIGTERM SIGINT

# --- Initial startup ---

start_langgraph

# Wait for LangGraph to be ready (up to 120 seconds — first start can be slow)
echo "[supervisor] Waiting for LangGraph to be ready..."
for i in $(seq 1 120); do
    if curl -sf http://127.0.0.1:8001/ok > /dev/null 2>&1; then
        echo "[supervisor] LangGraph ready after ${i}s"
        break
    fi
    if ! kill -0 $LANGGRAPH_PID 2>/dev/null; then
        echo "[supervisor] LangGraph died during startup, retrying..."
        start_langgraph
    fi
    sleep 1
done

start_keepalive

# Wait for keepalive proxy to be ready (up to 15 seconds)
for i in $(seq 1 15); do
    if curl -sf http://127.0.0.1:8002/ok > /dev/null 2>&1; then
        echo "[supervisor] Keepalive proxy ready after ${i}s"
        break
    fi
    sleep 1
done

start_nginx
echo "[supervisor] All processes started. Monitoring..."

# --- Process supervisor loop ---
# Check every 5 seconds. If any process died, restart it.
LOOP_COUNT=0

while true; do
    sleep 5
    LOOP_COUNT=$((LOOP_COUNT + 1))

    # Check langgraph
    if ! kill -0 $LANGGRAPH_PID 2>/dev/null; then
        LG_CRASH_COUNT=$((LG_CRASH_COUNT + 1))
        echo "[supervisor] LangGraph (PID $LANGGRAPH_PID) died! Crash #${LG_CRASH_COUNT}. Restarting..."
        if [ "$LG_CRASH_COUNT" -ge "$MAX_CRASH_WARN" ]; then
            echo "[supervisor] WARNING: LangGraph has crashed $LG_CRASH_COUNT times"
        fi
        start_langgraph
        # Wait for it to come back (up to 60s for restart)
        for i in $(seq 1 60); do
            if curl -sf http://127.0.0.1:8001/ok > /dev/null 2>&1; then
                echo "[supervisor] LangGraph restarted after ${i}s"
                break
            fi
            sleep 1
        done
    fi

    # Check keepalive proxy
    if ! kill -0 $KEEPALIVE_PID 2>/dev/null; then
        KA_CRASH_COUNT=$((KA_CRASH_COUNT + 1))
        echo "[supervisor] Keepalive proxy (PID $KEEPALIVE_PID) died! Crash #${KA_CRASH_COUNT}. Restarting..."
        start_keepalive
    fi

    # Check nginx
    if ! kill -0 $NGINX_PID 2>/dev/null; then
        NX_CRASH_COUNT=$((NX_CRASH_COUNT + 1))
        echo "[supervisor] nginx (PID $NGINX_PID) died! Crash #${NX_CRASH_COUNT}. Restarting..."
        start_nginx
    fi

    # Check memory every 60 seconds (12 loops * 5s)
    if [ $((LOOP_COUNT % 12)) -eq 0 ]; then
        check_memory
    fi
done
