# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Data source connectors for Deep Research."""

from astral.connectors._stubs import (
    Attachment,
    BaseConnector,
    Document,
    SyncStatus,
)
from astral.connectors.store import KnowledgeStore

__all__ = ["Attachment", "BaseConnector", "Document", "KnowledgeStore", "SyncStatus"]

# Auto-register built-in connectors
import astral.connectors.obsidian  # noqa: F401

try:
    import astral.connectors.gmail  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.gmail_imap  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.gdrive  # noqa: F401
except ImportError:
    pass  # httpx may not be installed

try:
    import astral.connectors.notion  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.granola  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.gcontacts  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.imessage  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.apple_notes  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.apple_music  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.apple_contacts  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.apple_calendar  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.slack_connector  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.outlook  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.imap  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.gcalendar  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.dropbox  # noqa: F401
except ImportError:
    pass  # httpx may not be installed

try:
    import astral.connectors.whatsapp  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.oura  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.apple_health  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.strava  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.spotify  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.google_tasks  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.weather  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.github_notifications  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.hackernews  # noqa: F401
except ImportError:
    pass

try:
    import astral.connectors.news_rss  # noqa: F401
except ImportError:
    pass
