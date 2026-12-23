# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Learning primitive -- router policies, reward functions, learning."""

from __future__ import annotations

from astral.learning._stubs import (
    QueryAnalyzer,
    RewardFunction,
    RouterPolicy,
    RoutingContext,
)
from astral.learning.agents.agent_evolver import AgentConfigEvolver
from astral.learning.learning_orchestrator import LearningOrchestrator
from astral.learning.optimize.llm_optimizer import LLMOptimizer
from astral.learning.optimize.optimizer import OptimizationEngine
from astral.learning.optimize.store import OptimizationStore
from astral.learning.routing.complexity import (
    ComplexityQueryAnalyzer,
    score_complexity,
)
from astral.learning.routing.heuristic_reward import HeuristicRewardFunction
from astral.learning.routing.router import (
    HeuristicRouter,
    build_routing_context,
)
from astral.learning.training.data import TrainingDataMiner
from astral.learning.training.lora import HAS_TORCH, LoRATrainer, LoRATrainingConfig


def ensure_registered() -> None:
    """Ensure all learning policies are registered in RouterPolicyRegistry."""
    from astral.learning.routing.heuristic_policy import (
        ensure_registered as _reg_heuristic,
    )

    _reg_heuristic()

    from astral.learning.routing.learned_router import (
        ensure_registered as _reg_learned,
    )

    _reg_learned()

    # Intelligence training (optional deps)
    try:
        import astral.learning.intelligence  # noqa: F401
    except ImportError:
        pass

    # Orchestrator-specific training (optional deps)
    try:
        import astral.learning.intelligence.orchestrator  # noqa: F401
    except ImportError:
        pass

    # Agent optimizers (optional deps)
    try:
        import astral.learning.agents.dspy_optimizer  # noqa: F401
    except ImportError:
        pass
    try:
        import astral.learning.agents.gepa_optimizer  # noqa: F401
    except ImportError:
        pass
    try:
        import astral.learning.agents.ace_optimizer  # noqa: F401
    except ImportError:
        pass


__all__ = [
    "AgentConfigEvolver",
    "ComplexityQueryAnalyzer",
    "HAS_TORCH",
    "HeuristicRewardFunction",
    "HeuristicRouter",
    "LLMOptimizer",
    "LearningOrchestrator",
    "LoRATrainer",
    "LoRATrainingConfig",
    "OptimizationEngine",
    "OptimizationStore",
    "QueryAnalyzer",
    "RewardFunction",
    "RouterPolicy",
    "RoutingContext",
    "TrainingDataMiner",
    "build_routing_context",
    "ensure_registered",
    "score_complexity",
]
