"""Turning a job into the conditioning inputs of the model."""

from dataclasses import dataclass
from typing import List, Optional, Tuple

import cv2
import numpy as np
import torch
import torch.nn.functional as F

from .job import Job

DEFAULT_SEED = 42
DEFAULT_HEIGHT, DEFAULT_WIDTH = 720, 1280
DEFAULT_NUM_FRAMES = 81
MIN_FRAMES = 5
SIZE_MULTIPLE = 16


@dataclass
class Conditioning:
    """The inputs of one generation.

    Attributes:
        name: name of the job.
        normal: (F, H, W, 3) uint8 surface-normal video.
        id_code: (F, H, W, 3) uint8 ID-code video.
        appearance_canvas: (H, W, 3) uint8 appearance canvas.
        id_canvas: (H, W, 3) uint8 ID-code canvas.
        background: (K, H / 2, W / 2, 3) uint8 background references, K in 1..3.
        prompt: text prompt, ``""`` for none.
        seed: seed of the initial noise.
    """

    name: str
    normal: np.ndarray
    id_code: np.ndarray
    appearance_canvas: np.ndarray
    id_canvas: np.ndarray
    background: np.ndarray
    prompt: str
    seed: int

    @property
    def num_frames(self) -> int:
        return self.normal.shape[0]

    @property
    def height(self) -> int:
        return self.normal.shape[1]

    @property
    def width(self) -> int:
        return self.normal.shape[2]

    @property
    def num_background(self) -> int:
        return self.background.shape[0]


def _cover_geometry(height: int, width: int, target_height: int, target_width: int) -> Tuple[int, int, int, int]:
    """Size after scaling to cover the target, and the top-left corner of the centre crop."""
    scale = max(target_height / height, target_width / width)
    new_height = max(target_height, int(round(height * scale)))
    new_width = max(target_width, int(round(width * scale)))
    return new_height, new_width, (new_height - target_height) // 2, (new_width - target_width) // 2


def _fit(array: np.ndarray, height: int, width: int, nearest: bool = False) -> np.ndarray:
    """Scale an (H, W, 3) array to cover (height, width) and centre-crop it.

    An array of the target size is returned as it is. ``nearest`` keeps the
    colours of ID codes exact.
    """
    if array.shape[:2] == (height, width):
        return array
    new_height, new_width, top, left = _cover_geometry(array.shape[0], array.shape[1], height, width)
    if nearest:
        interpolation = cv2.INTER_NEAREST
    else:
        shrinking = new_height < array.shape[0] or new_width < array.shape[1]
        interpolation = cv2.INTER_AREA if shrinking else cv2.INTER_CUBIC
    resized = cv2.resize(array, (new_width, new_height), interpolation=interpolation)
    return resized[top : top + height, left : left + width]


def _read_video(path: str, max_frames: int) -> List[np.ndarray]:
    """The first ``max_frames`` frames of a video as (H, W, 3) uint8 RGB arrays."""
    capture = cv2.VideoCapture(path)
    frames = []
    while len(frames) < max_frames:
        ok, frame = capture.read()
        if not ok:
            break
        frames.append(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    capture.release()
    if not frames:
        raise ValueError(f"cannot read the video {path}")
    return frames


def _read_image(path: str) -> np.ndarray:
    """An image file as an (H, W, 3) uint8 RGB array."""
    image = cv2.imread(path, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"cannot read the image {path}")
    return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)


def build_conditioning(
    job: Job,
    height: int = DEFAULT_HEIGHT,
    width: int = DEFAULT_WIDTH,
    num_frames: int = DEFAULT_NUM_FRAMES,
    seed: Optional[int] = None,
) -> Conditioning:
    """Read the media of a job and prepare the inputs of the model.

    Args:
        job: the job, from :func:`~omnistage.job.load_job` or :func:`~omnistage.job.make_job`.
        height, width: working resolution, multiples of 16.
        num_frames: number of frames to generate, of the form 4k+1; shorter
            videos use the frames they have.
        seed: seed of the initial noise; overrides the job's seed (default 42).

    Raises:
        ValueError: an input cannot be read or the inputs do not fit together.
    """
    if height % SIZE_MULTIPLE or width % SIZE_MULTIPLE:
        raise ValueError(f"height and width must be multiples of {SIZE_MULTIPLE}, got {height} x {width}")

    normal_frames = _read_video(job.normal, num_frames)
    used = (min(len(normal_frames), num_frames) - 1) // 4 * 4 + 1
    if used < MIN_FRAMES:
        raise ValueError(f"{job.normal} has {len(normal_frames)} frame(s); at least {MIN_FRAMES} are needed")
    id_frames = _read_video(job.id_code, used)
    if len(id_frames) < used:
        raise ValueError(
            f"the ID-code video {job.id_code} has {len(id_frames)} frame(s) but {used} frames of the "
            f"normal video are used; it needs one frame per normal frame"
        )

    normal = np.stack([_fit(frame, height, width) for frame in normal_frames[:used]])
    id_code = np.stack([_fit(frame, height, width, nearest=True) for frame in id_frames[:used]])
    appearance_canvas = _fit(_read_image(job.appearance_canvas), height, width)
    id_canvas = _fit(_read_image(job.id_canvas), height, width, nearest=True)
    background = np.stack([_fit(_read_image(path), height // 2, width // 2) for path in job.background])

    if seed is None:
        seed = DEFAULT_SEED if job.seed is None else job.seed
    return Conditioning(
        name=job.name,
        normal=normal,
        id_code=id_code,
        appearance_canvas=appearance_canvas,
        id_canvas=id_canvas,
        background=background,
        prompt=job.prompt,
        seed=seed,
    )


def overview(cond: Conditioning, video: Optional[torch.Tensor] = None) -> torch.Tensor:
    """The conditioning inputs, and optionally the result, as one video.

    Panels at half resolution, 4 per row::

        normal video | ID-code video | appearance canvas | ID-code canvas
        background 1 | background 2  | background 3      | result

    Absent panels are black.

    Args:
        cond: the conditioning inputs.
        video: the generated video, (1, 3, F, H, W) in [0, 1].

    Returns:
        (1, 3, F, H, 2 * W) float32 in [0, 1].
    """
    num_frames, height, width = cond.num_frames, cond.height, cond.width

    def frames(array: np.ndarray) -> torch.Tensor:  # (F, H, W, 3) uint8 -> (F, 3, H / 2, W / 2)
        return F.avg_pool2d(torch.from_numpy(array).permute(0, 3, 1, 2).float() / 255.0, kernel_size=2)

    def still(array: np.ndarray) -> torch.Tensor:  # (h, w, 3) uint8 -> (F, 3, h, w)
        return (torch.from_numpy(array).permute(2, 0, 1).float() / 255.0)[None].expand(num_frames, -1, -1, -1)

    def half(array: np.ndarray) -> torch.Tensor:  # (H, W, 3) uint8 -> (F, 3, H / 2, W / 2)
        return F.avg_pool2d(still(array), kernel_size=2)

    black = torch.zeros(num_frames, 3, height // 2, width // 2)
    top = [frames(cond.normal), frames(cond.id_code), half(cond.appearance_canvas), half(cond.id_canvas)]
    bottom = [still(image) for image in cond.background] + [black] * (3 - cond.num_background)
    bottom.append(black if video is None else F.avg_pool2d(video[0].permute(1, 0, 2, 3).float().cpu(), kernel_size=2))

    grid = torch.cat([torch.cat(top, dim=3), torch.cat(bottom, dim=3)], dim=2)  # (F, 3, H, 2W)
    return grid.permute(1, 0, 2, 3)[None].contiguous()
