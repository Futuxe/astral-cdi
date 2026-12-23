# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Skill source resolvers — Hermes, OpenClaw, generic GitHub."""

from astral.skills.sources.base import ResolvedSkill, SourceResolver
from astral.skills.sources.github import GitHubResolver
from astral.skills.sources.hermes import HERMES_REPO_URL, HermesResolver
from astral.skills.sources.openclaw import OPENCLAW_REPO_URL, OpenClawResolver

__all__ = [
    "GitHubResolver",
    "HERMES_REPO_URL",
    "HermesResolver",
    "OPENCLAW_REPO_URL",
    "OpenClawResolver",
    "ResolvedSkill",
    "SourceResolver",
]
