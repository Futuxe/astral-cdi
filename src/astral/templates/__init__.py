# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Agent template system — pre-configured agent manifests."""

from astral.templates.agent_templates import (
    AgentTemplate,
    discover_templates,
    load_template,
)

__all__ = ["AgentTemplate", "discover_templates", "load_template"]
