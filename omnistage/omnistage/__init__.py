"""OmniStage: directable video generation by routing unaligned appearance references to coarse 3D geometry.

Typical use::

    from omnistage import OmniStagePipeline, build_conditioning, load_job

    pipeline = OmniStagePipeline.from_pretrained("path/to/Wan2.2-Fun-A14B-Control", "path/to/OmniStage")
    cond = build_conditioning(load_job("path/to/job"))
    video = pipeline(cond)          # (1, 3, F, H, W) float32 in [0, 1]
"""

import importlib
from typing import Any, List

__version__ = "1.0.0"

_EXPORTS = {
    "OmniStagePipeline": "omnistage.pipeline",
    "build_conditioning": "omnistage.conditioning",
    "load_job": "omnistage.job",
    "make_job": "omnistage.job",
    "find_jobs": "omnistage.job",
}

__all__ = ["__version__", *_EXPORTS]


def __getattr__(name: str) -> Any:
    if name not in _EXPORTS:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    value = getattr(importlib.import_module(_EXPORTS[name]), name)
    globals()[name] = value
    return value


def __dir__() -> List[str]:
    return sorted(set(globals()) | set(_EXPORTS))
