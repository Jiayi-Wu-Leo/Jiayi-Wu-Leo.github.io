"""Reading and validating jobs (``job.json``)."""

import json
import os
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

JOB_FILE = "job.json"
MAX_BACKGROUND = 3
VIDEO_FIELDS = ("normal", "id_code")
IMAGE_FIELDS = ("appearance_canvas", "id_canvas")
KNOWN_FIELDS = VIDEO_FIELDS + IMAGE_FIELDS + ("background", "prompt", "seed")


class JobError(ValueError):
    """A job description is incomplete or inconsistent; the message says how."""


@dataclass
class Job:
    """One job, with absolute paths.

    Attributes:
        name: name of the result files.
        normal: surface-normal video.
        id_code: ID-code video.
        appearance_canvas: appearance canvas image.
        id_canvas: ID-code canvas image.
        background: one to three background reference images.
        prompt: text prompt, ``""`` for none.
        seed: seed of the initial noise, or None for the default.
    """

    name: str
    normal: str
    id_code: str
    appearance_canvas: str
    id_canvas: str
    background: List[str]
    prompt: str = ""
    seed: Optional[int] = None


def _check_files(where: str, paths: Dict[str, str], background: List[str]) -> None:
    for field, path in paths.items():
        if not os.path.isfile(path):
            raise JobError(f"{where}: {field} not found: {path}")
    if not 1 <= len(background) <= MAX_BACKGROUND:
        raise JobError(
            f"{where}: {len(background)} background references given; OmniStage takes 1 to {MAX_BACKGROUND}"
        )
    for path in background:
        if not os.path.isfile(path):
            raise JobError(f"{where}: background reference not found: {path}")


def make_job(
    name: str,
    normal: str,
    id_code: str,
    appearance_canvas: str,
    id_canvas: str,
    background: List[str],
    prompt: str = "",
    seed: Optional[int] = None,
) -> Job:
    """Build a job from paths given directly (relative to the working directory).

    Raises:
        JobError: an input file is missing or the number of background references is not 1 to 3.
    """
    paths = {
        "normal": os.path.abspath(normal),
        "id_code": os.path.abspath(id_code),
        "appearance_canvas": os.path.abspath(appearance_canvas),
        "id_canvas": os.path.abspath(id_canvas),
    }
    background = [os.path.abspath(path) for path in background]
    _check_files(f"job '{name}'", paths, background)
    return Job(name=name, **paths, background=background, prompt=prompt, seed=seed)


def load_job(path: str) -> Job:
    """Read a job from a ``job.json`` file or from a directory that contains one.

    Raises:
        FileNotFoundError: there is no job at ``path``.
        JobError: the description is invalid.
    """
    job_file = os.path.join(path, JOB_FILE) if os.path.isdir(path) else path
    if not os.path.isfile(job_file):
        raise FileNotFoundError(f"no job found at '{path}' (expected a {JOB_FILE} file or a directory containing one)")
    root = os.path.dirname(os.path.abspath(job_file))
    stem = os.path.splitext(os.path.basename(job_file))[0]
    name = os.path.basename(root) if os.path.basename(job_file) == JOB_FILE else stem

    try:
        with open(job_file, encoding="utf-8") as f:
            data: Dict[str, Any] = json.load(f)
    except json.JSONDecodeError as error:
        raise JobError(f"{job_file}: not valid JSON ({error})") from error
    if not isinstance(data, dict):
        raise JobError(f"{job_file}: the top level must be a JSON object")
    unknown = sorted(set(data) - set(KNOWN_FIELDS))
    if unknown:
        raise JobError(f"{job_file}: unknown field(s) {unknown}; the fields are {list(KNOWN_FIELDS)}")

    for field in VIDEO_FIELDS + IMAGE_FIELDS:
        if not isinstance(data.get(field), str) or not data[field]:
            raise JobError(f"{job_file}: '{field}' is required and must be a path")
    background = data.get("background")
    if isinstance(background, str):
        background = [background]
    if not isinstance(background, list) or not all(isinstance(p, str) and p for p in background):
        raise JobError(f"{job_file}: 'background' is required and must be a list of 1 to {MAX_BACKGROUND} image paths")
    prompt = data.get("prompt") or ""
    if not isinstance(prompt, str):
        raise JobError(f"{job_file}: 'prompt' must be a string")
    seed = data.get("seed")
    if seed is not None and (not isinstance(seed, int) or isinstance(seed, bool) or seed < 0):
        raise JobError(f"{job_file}: 'seed' must be a non-negative integer")

    paths = {field: os.path.normpath(os.path.join(root, data[field])) for field in VIDEO_FIELDS + IMAGE_FIELDS}
    background = [os.path.normpath(os.path.join(root, p)) for p in background]
    _check_files(job_file, paths, background)
    return Job(name=name, **paths, background=background, prompt=prompt.strip(), seed=seed)


def find_jobs(path: str) -> List[str]:
    """The job files below ``path``, sorted by name.

    ``path`` may be a json file, a job directory, or a directory whose
    sub-directories are job directories.

    Raises:
        FileNotFoundError: ``path`` holds no job.
    """
    if os.path.isfile(path):
        return [path]
    if os.path.isfile(os.path.join(path, JOB_FILE)):
        return [os.path.join(path, JOB_FILE)]
    if os.path.isdir(path):
        jobs = [
            os.path.join(path, entry, JOB_FILE)
            for entry in sorted(os.listdir(path))
            if os.path.isfile(os.path.join(path, entry, JOB_FILE))
        ]
        if jobs:
            return jobs
    raise FileNotFoundError(
        f"no job found at '{path}': expected a json file, a directory with a {JOB_FILE}, "
        f"or a directory of such directories"
    )
