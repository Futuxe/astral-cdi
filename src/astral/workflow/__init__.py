# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Workflow engine — DAG-based multi-agent pipelines."""

from astral.workflow.builder import WorkflowBuilder
from astral.workflow.engine import WorkflowEngine
from astral.workflow.graph import WorkflowGraph
from astral.workflow.loader import load_workflow
from astral.workflow.types import (
    WorkflowEdge,
    WorkflowNode,
    WorkflowResult,
    WorkflowStepResult,
)

__all__ = [
    "WorkflowBuilder",
    "WorkflowEdge",
    "WorkflowEngine",
    "WorkflowGraph",
    "WorkflowNode",
    "WorkflowResult",
    "WorkflowStepResult",
    "load_workflow",
]
