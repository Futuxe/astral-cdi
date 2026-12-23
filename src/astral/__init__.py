# Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
"""Astral — modular AI assistant backend with composable intelligence primitives."""

from __future__ import annotations

from importlib.metadata import PackageNotFoundError
from importlib.metadata import version as _pkg_version
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from astral.sdk import MemoryHandle, SystemBuilder, Astral, AstralSystem

try:
    __version__ = _pkg_version("astral-assistant")
except PackageNotFoundError:  # pragma: no cover — uninstalled source tree
    __version__ = "0.0.0+unknown"

__all__ = ["Astral", "AstralSystem", "MemoryHandle", "SystemBuilder", "__version__"]

_SDK_EXPORTS = {"Astral", "AstralSystem", "MemoryHandle", "SystemBuilder"}


def __getattr__(name: str) -> Any:
    """Load SDK exports lazily so lightweight CLI diagnostics can start safely."""
    if name not in _SDK_EXPORTS:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")

    from astral import sdk

    value = getattr(sdk, name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(set(globals()) | _SDK_EXPORTS)
