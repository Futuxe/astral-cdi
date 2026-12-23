# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""MCP (Model Context Protocol) layer for Astral."""

from astral.mcp.client import MCPClient
from astral.mcp.protocol import MCPError, MCPNotification, MCPRequest, MCPResponse
from astral.mcp.server import MCPServer
from astral.mcp.transport import (
    InProcessTransport,
    MCPTransport,
    SSETransport,
    StdioTransport,
    StreamableHTTPTransport,
)

__all__ = [
    "MCPClient",
    "MCPError",
    "MCPNotification",
    "MCPRequest",
    "MCPResponse",
    "MCPServer",
    "MCPTransport",
    "InProcessTransport",
    "SSETransport",
    "StdioTransport",
    "StreamableHTTPTransport",
]
