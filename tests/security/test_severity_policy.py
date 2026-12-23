# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
from __future__ import annotations


def test_severity_policy_block():
    from astral.security.severity_policy import SeverityPolicy
    from astral.security.types import ThreatLevel

    policy = SeverityPolicy()
    assert policy.action_for(ThreatLevel.CRITICAL) == "block"


def test_severity_policy_warn():
    from astral.security.severity_policy import SeverityPolicy
    from astral.security.types import ThreatLevel

    policy = SeverityPolicy()
    assert policy.action_for(ThreatLevel.HIGH) == "warn"


def test_severity_policy_sanitize():
    from astral.security.severity_policy import SeverityPolicy
    from astral.security.types import ThreatLevel

    policy = SeverityPolicy()
    assert policy.action_for(ThreatLevel.MEDIUM) == "sanitize"


def test_severity_policy_log():
    from astral.security.severity_policy import SeverityPolicy
    from astral.security.types import ThreatLevel

    policy = SeverityPolicy()
    assert policy.action_for(ThreatLevel.LOW) == "log"
