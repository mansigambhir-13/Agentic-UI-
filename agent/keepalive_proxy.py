#!/usr/bin/env python3
"""
SSE Keepalive Proxy

Sits between nginx (:8000) and langgraph (:8001).
Listens on :8002, proxies all requests to :8001.
For SSE (text/event-stream) responses, injects `: keepalive\n\n` comments
every 15 seconds when no data is flowing.

This prevents App Runner's 120-second idle connection timeout from killing
long-running SSE streams during agent operations (Bedrock thinking, npm builds).
"""

import asyncio
import logging
import time

from aiohttp import web, ClientSession, ClientTimeout

UPSTREAM = "http://127.0.0.1:8001"
LISTEN_HOST = "127.0.0.1"
LISTEN_PORT = 8002
KEEPALIVE_INTERVAL = 15  # seconds

logging.basicConfig(level=logging.INFO, format="[keepalive] %(message)s")
log = logging.getLogger(__name__)

# Headers we should NOT forward (hop-by-hop)
HOP_BY_HOP = frozenset([
    "transfer-encoding", "connection", "keep-alive",
    "proxy-authenticate", "proxy-authorization",
    "te", "trailer", "upgrade",
])


async def proxy_handler(request: web.Request) -> web.StreamResponse:
    """Proxy every request to upstream; inject SSE keepalives for streaming."""
    upstream_url = f"{UPSTREAM}{request.path_qs}"

    # Build upstream headers (strip hop-by-hop)
    fwd_headers = {
        k: v for k, v in request.headers.items()
        if k.lower() not in HOP_BY_HOP and k.lower() != "host"
    }
    fwd_headers["Host"] = "127.0.0.1:8001"

    body = await request.read()

    timeout = ClientTimeout(total=600, connect=10, sock_read=580)

    async with ClientSession(timeout=timeout) as session:
        try:
            async with session.request(
                request.method,
                upstream_url,
                headers=fwd_headers,
                data=body if body else None,
                allow_redirects=False,
            ) as upstream_resp:
                content_type = upstream_resp.headers.get("Content-Type", "")
                is_sse = "text/event-stream" in content_type

                if not is_sse:
                    # Non-streaming: read entire response and forward
                    resp_body = await upstream_resp.read()
                    resp = web.Response(
                        status=upstream_resp.status,
                        headers={
                            k: v for k, v in upstream_resp.headers.items()
                            if k.lower() not in HOP_BY_HOP
                        },
                        body=resp_body,
                    )
                    return resp

                # SSE streaming: forward with keepalive injection
                resp = web.StreamResponse(
                    status=upstream_resp.status,
                    headers={
                        k: v for k, v in upstream_resp.headers.items()
                        if k.lower() not in HOP_BY_HOP
                    },
                )
                resp.enable_chunked_encoding()
                await resp.prepare(request)

                last_write = time.monotonic()
                stop_keepalive = asyncio.Event()

                async def keepalive_sender():
                    """Send SSE comment heartbeats when no data flows."""
                    while not stop_keepalive.is_set():
                        await asyncio.sleep(KEEPALIVE_INTERVAL)
                        elapsed = time.monotonic() - last_write
                        if elapsed >= KEEPALIVE_INTERVAL - 1:
                            try:
                                await resp.write(b": keepalive\n\n")
                            except (ConnectionError, ConnectionResetError):
                                break

                keepalive_task = asyncio.create_task(keepalive_sender())

                try:
                    async for chunk in upstream_resp.content.iter_any():
                        last_write = time.monotonic()
                        await resp.write(chunk)
                except (ConnectionError, ConnectionResetError, asyncio.CancelledError):
                    pass
                finally:
                    stop_keepalive.set()
                    keepalive_task.cancel()
                    try:
                        await keepalive_task
                    except asyncio.CancelledError:
                        pass

                try:
                    await resp.write_eof()
                except Exception:
                    pass

                return resp

        except Exception as exc:
            log.error("Proxy error: %s", exc)
            return web.Response(status=502, text=f"Proxy error: {exc}")


async def health_check(request: web.Request) -> web.Response:
    """Health check for process supervisor."""
    return web.Response(text="ok")


app = web.Application()
app.router.add_get("/ok", health_check)
app.router.add_route("*", "/{path_info:.*}", proxy_handler)

if __name__ == "__main__":
    log.info("Starting SSE keepalive proxy on %s:%d -> %s", LISTEN_HOST, LISTEN_PORT, UPSTREAM)
    web.run_app(app, host=LISTEN_HOST, port=LISTEN_PORT, print=None)
