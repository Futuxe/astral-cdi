# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Agent-to-Agent protocol — Google A2A spec implementation."""

from astral.a2a.client import A2AClient
from astral.a2a.protocol import A2ARequest, A2AResponse, A2ATask, AgentCard
from astral.a2a.server import A2AServer
from astral.a2a.tool import A2AAgentTool

__all__ = [
    "A2AAgentTool",
    "A2AClient",
    "A2ARequest",
    "A2AResponse",
    "A2AServer",
    "A2ATask",
    "AgentCard",
]
