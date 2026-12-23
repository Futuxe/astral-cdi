# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Structural protocols for substituting fakes in place of AstralSystem."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, List, Optional, Protocol

if TYPE_CHECKING:
    from astral.core.config import AstralConfig
    from astral.core.events import EventBus
    from astral.engine._stubs import InferenceEngine
    from astral.security.capabilities import CapabilityPolicy
    from astral.sessions.session import SessionStore
    from astral.tools._stubs import BaseTool
    from astral.tools.storage._stubs import MemoryBackend
    from astral.traces.collector import TraceCollector
    from astral.traces.store import TraceStore


class OrchestratorDeps(Protocol):
    """Minimum surface of AstralSystem that QueryOrchestrator depends on.

    Tests can satisfy this with a lightweight class — no need to construct
    the full AstralSystem dataclass or materialize every subsystem.
    """

    config: AstralConfig
    bus: EventBus
    engine: InferenceEngine
    engine_key: str
    model: str
    agent_name: str
    tools: List[BaseTool]
    memory_backend: Optional[MemoryBackend]
    capability_policy: Optional[CapabilityPolicy]
    rate_limiter: Optional[Any]
    session_store: Optional[SessionStore]
    trace_store: Optional[TraceStore]
    trace_collector: Optional[TraceCollector]  # written by _run_agent

    # Optional attribute (getattr with default) — declared for type clarity.
    _skill_few_shot_examples: Any
