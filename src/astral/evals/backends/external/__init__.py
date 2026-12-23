# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""External-framework subprocess backends (Hermes Agent, OpenClaw)."""

from astral.evals.backends.external.hermes_agent import HermesBackend
from astral.evals.backends.external.openclaw import OpenClawBackend

__all__ = ["HermesBackend", "OpenClawBackend"]
