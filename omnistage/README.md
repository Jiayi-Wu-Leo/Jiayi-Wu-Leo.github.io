<div align="center">

# OmniStage: Directable Video Generation by Routing Unaligned Appearance References to Coarse 3D Geometry

<p>
  Jiayi Wu<sup>1,2</sup> &nbsp;·&nbsp;
  Zhimin Chen<sup>2</sup> &nbsp;·&nbsp;
  Rui Zhao<sup>2</sup> &nbsp;·&nbsp;
  Florian Schiffers<sup>2</sup> &nbsp;·&nbsp;
  Xinjie Li<sup>2</sup> &nbsp;·&nbsp;
  Zhenyu Liao<sup>2</sup> &nbsp;·&nbsp;
  Yezhou Yang<sup>2</sup> &nbsp;·&nbsp;
  Vimal Bhat<sup>2</sup>
</p>

<sup>1</sup>**University of Maryland, College Park** &nbsp;·&nbsp; <sup>2</sup>**Amazon**

This work was done during Jiayi Wu's internship at Amazon.

[![Project Page](https://img.shields.io/badge/Project-Page-yellow?logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJ5ZWxsb3ciIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjEyIiByPSIxMCIvPjxsaW5lIHgxPSIyIiB5MT0iMTIiIHgyPSIyMiIgeTI9IjEyIi8+PHBhdGggZD0iTTEyIDJhMTUuMyAxNS4zIDAgMCAxIDQgMTAgMTUuMyAxNS4zIDAgMCAxLTQgMTAgMTUuMyAxNS4zIDAgMCAxLTQtMTAgMTUuMyAxNS4zIDAgMCAxIDQtMTB6Ii8+PC9zdmc+)](https://jiayi-wu-leo.github.io/omnistage/)
[![Paper](https://img.shields.io/badge/Paper-arXiv-b31b1b?logo=arxiv&logoColor=red)](https://jiayi-wu-leo.github.io/)
[![Hugging Face](https://img.shields.io/badge/%F0%9F%A4%97%20Hugging%20Face-Model-blue)](https://huggingface.co/JiayiWuLeo/OmniStage)
[![Code](https://img.shields.io/badge/Code-GitHub-181717?logo=github)](https://github.com/jiayi-wu-umd/OmniStage)

</div>

---

> **TL;DR** — OmniStage is a directable video generation model: cast in 2D, direct in 3D.
> Users arrange and animate coarse 3D human and object models, specify a camera
> trajectory, and independently assign unaligned appearance references to each foreground
> subject and to the background. Instance IDs link each foreground reference to its coarse
> 3D asset, so a single video diffusion model jointly learns appearance routing and video
> synthesis under 3D scene and camera control, without intermediate keyframe alignment.

<div align="center">
<img src="assets/teaser.jpg" alt="OmniStage teaser" width="100%">
</div>

This repository contains the inference code. The model weights are hosted on
[Hugging Face](https://huggingface.co/JiayiWuLeo/OmniStage).

## Installation

```bash
git clone https://github.com/jiayi-wu-umd/OmniStage.git
cd OmniStage

conda create -n omnistage python=3.10 -y
conda activate omnistage
pip install -r requirements.txt
```

If you need a specific CUDA build of PyTorch, install it first by following the
instructions on [pytorch.org](https://pytorch.org/get-started/locally/). `flash-attn` is
optional and is used automatically when it is installed.

Tested on Linux with Python 3.10 and PyTorch 2.11.

## Model weights

Download the base model and the OmniStage weights into `models/`:

```bash
hf download alibaba-pai/Wan2.2-Fun-A14B-Control --local-dir models/Wan2.2-Fun-A14B-Control
hf download JiayiWuLeo/OmniStage --local-dir models/OmniStage
```

Expected layout:

```
models/
├── Wan2.2-Fun-A14B-Control/
│   ├── high_noise_model/        config.json, diffusion_pytorch_model.safetensors
│   ├── low_noise_model/         config.json, diffusion_pytorch_model.safetensors
│   ├── Wan2.1_VAE.pth
│   ├── models_t5_umt5-xxl-enc-bf16.pth
│   └── google/umt5-xxl/
└── OmniStage/
    ├── config.json
    ├── omnistage_high_noise.safetensors
    └── omnistage_low_noise.safetensors
```

## Quick start

Give the inputs of a scene directly on the command line:

```bash
python inference.py \
    --base_model models/Wan2.2-Fun-A14B-Control \
    --weights models/OmniStage \
    --normal scene.mp4 \
    --id_code scene_id_code.mp4 \
    --appearance_canvas scene_appearance.png \
    --id_canvas scene_id_canvas.png \
    --background street_a.png street_b.png \
    --prompt "Two people talk on a sidewalk while the camera slowly pushes in ..." \
    --output outputs
```

This writes `outputs/scene_generated.mp4`.

| Argument | Meaning |
|---|---|
| `--normal` | the masked surface-normal sequence, as a video: the surface normals of the foreground instances, rendered from the coarse 3D scene along the camera trajectory, 16 fps |
| `--id_code` | the ID-code sequence, as a video: every foreground instance has its own ID, and its region in every frame is filled with the code of that ID |
| `--appearance_canvas` | the appearance canvas: the foreground reference images, cut out and packed on one canvas |
| `--id_canvas` | the ID-code canvas: the layout of the appearance canvas, with the mask of each reference filled with the ID code of the instance it is assigned to |
| `--background` | one to three background reference images |
| `--prompt` | text with additional visual details |

<details>
<summary>Options of <code>inference.py</code> (also shown by <code>python inference.py --help</code>)</summary>

| Option | Default | Meaning |
|---|---|---|
| `--normal`, `--id_code`, `--appearance_canvas`, `--id_canvas`, `--background`, `--prompt` | | the inputs of one scene, see above |
| `--input` | | for [batch inference](#batch-inference): a directory of job directories; a single job directory or json file also works |
| `--output` | | directory for the results |
| `--base_model`, `--weights` | | the two model folders |
| `--seed` | 42 | seed of the initial noise; in batch inference it overrides the seeds of the `job.json` files |
| `--height`, `--width` | 720, 1280 | working resolution, multiples of 16; the model was trained at 720×1280 |
| `--num_frames` | 81 | frames to generate, of the form `4k + 1` |
| `--steps` | 25 | denoising steps |
| `--guidance_scale` | 4.5 | classifier-free guidance on the text prompt; values up to 1 disable it |
| `--fps` | 16 | frame rate of the saved videos |
| `--expert_swap` | `auto` | `on` keeps only the expert in use (high-noise or low-noise) on the GPU, which fits 80 GB cards; `off` keeps both there; `auto` picks `on` for GPUs with less than 100 GB |
| `--save_grid` | | also save the inputs next to the result |
| `--overwrite` | | redo jobs whose result already exists |

</details>

## Batch inference

To run many scenes in one call, with the model loaded once, give each scene its own
directory with a `job.json` and pass the parent directory as `--input`:

```
jobs/
├── scene_a/
│   ├── job.json
│   ├── normal.mp4
│   ├── id_code.mp4
│   ├── appearance_canvas.png
│   ├── id_canvas.png
│   └── background/
└── scene_b/
    └── ...
```

```bash
python inference.py \
    --base_model models/Wan2.2-Fun-A14B-Control \
    --weights models/OmniStage \
    --input jobs --output outputs
```

A `job.json` names the inputs of one scene, with paths relative to its directory:

```json
{
  "normal": "normal.mp4",
  "id_code": "id_code.mp4",
  "appearance_canvas": "appearance_canvas.png",
  "id_canvas": "id_canvas.png",
  "background": ["background/0.png", "background/1.png"],
  "prompt": "A muscular adult with a full black beard wears a loose white cotton karate gi ...",
  "seed": 42
}
```

`normal`, `id_code`, `appearance_canvas`, `id_canvas`, `background` and `prompt` are the
inputs described under [Quick start](#quick-start); `seed` is optional (default 42). The
results are named after the job directories: `scene_a_generated.mp4`,
`scene_b_generated.mp4`.

## Examples

`examples/` holds four jobs, with one or two background references:

<div align="center">
<img src="assets/examples.jpg" alt="The four examples: inputs and result" width="100%">
</div>

For each example, the first row shows the surface-normal sequence, the ID-code sequence,
the appearance canvas and the ID-code canvas, and the second row shows the background
references and three frames of the result.

Run them as a batch:

```bash
python inference.py \
    --base_model models/Wan2.2-Fun-A14B-Control \
    --weights models/OmniStage \
    --input examples --output outputs
```

or a single one with `--input examples/karate_practice`.

## Preparing your own inputs

1. **Masked surface-normal sequence** (`--normal`). Arrange and animate coarse 3D human
   and object models, set a camera trajectory, and render the surface normals of the
   scene as a video: 81 frames at 16 fps, 1280×720. Normals are in view space (x right,
   y up, z towards the camera) and stored as RGB `(n + 1) / 2`; pixels that belong to no
   foreground instance are black.
2. **ID-code sequence** (`--id_code`). Give every foreground instance its own ID. Render
   the instance-ID map of the same frames and fill the region of each instance with the
   code of its ID; all other pixels get the no-ID code. An instance without a reference
   on the appearance canvas keeps its normals and gets the no-ID code here. The codes are
   RGB values: `palette_uint8()` in `omnistage/palette.py` returns them, and the no-ID
   code is (128, 128, 128). Use distinct entries among the first 32, in any assignment
   (with more than 32 instances, among the first entries up to the number of instances).
   Save the video losslessly in RGB, for example with ffmpeg `-c:v libx264rgb -crf 0`, so
   that the codes stay exact.
3. **Appearance canvas and ID-code canvas** (`--appearance_canvas`, `--id_canvas`). Cut
   out one or more reference images of each foreground instance and place them on a
   1280×720 gray canvas, in any layout and without overlap. Several references may show
   the same instance, for example a body view and a face view of a person; the model is
   trained with up to 12 references on a canvas. The ID-code canvas has the same layout,
   with the mask of every reference filled with the ID code of its instance and the no-ID
   code elsewhere. The references do not need to match the poses, viewpoints or layout of
   the scene.
4. **Background references** (`--background`). One to three images of the environment,
   without the foreground subjects. They do not need to match the camera views of the
   scene.
5. **Text** (`--prompt`). Optional text that adds visual details: the subjects and their
   actions, the environment, the camera and the look of the footage.

Inputs of another size are scaled to cover 1280×720 and centre-cropped. Add `--save_grid`
to save `<name>_grid.mp4`, an overview of the inputs next to the result.

## Acknowledgements

OmniStage is built on [Wan2.2](https://github.com/Wan-Video/Wan2.2) and its
[Wan2.2-Fun-A14B-Control](https://huggingface.co/alibaba-pai/Wan2.2-Fun-A14B-Control)
variant, and this repository includes a small part of
[VideoX-Fun](https://github.com/aigc-apps/VideoX-Fun) (see [NOTICE](NOTICE)). The
training data is constructed from [HumanVid](https://humanvid.github.io/) and
[OpenVidHD](https://huggingface.co/datasets/nkp37/OpenVid-1M). We thank the authors of
these projects for making their work available.

## License

The code is released under the [Apache License 2.0](LICENSE). Third-party components are
listed in [NOTICE](NOTICE). The OmniStage weights are a derivative adapter for
Wan2.2-Fun-A14B-Control and require the base model, which is distributed by its authors
under its own license. The example media contain or are derived from videos of third-party
sources and remain subject to the terms of those sources.

## Citation

```bibtex
@article{wu2026omnistage,
  title={OmniStage: Directable Video Generation by Routing Unaligned Appearance References to Coarse 3D Geometry},
  author={Wu, Jiayi and Chen, Zhimin and Zhao, Rui and Schiffers, Florian and Li, Xinjie and Liao, Zhenyu and Yang, Yezhou and Bhat, Vimal},
  year={2026}
}
```
