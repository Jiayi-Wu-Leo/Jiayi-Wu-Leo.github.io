"""The OmniStage denoiser: a Wan2.2 Fun-Control expert with background reference tokens."""

from typing import List, Sequence

import torch
import torch.nn as nn

from videox_fun.models import Wan2_2Transformer3DModel
from videox_fun.models.attention_utils import attention
from videox_fun.models.wan_transformer3d import WanSelfAttention, rope_apply_qk, sinusoidal_embedding_1d

BACKGROUND_POSITIONS = (-1, -11, -21)
TEXT_TOKENS = 640
ROPE_THETA = 10000.0


def background_freqs(freqs: torch.Tensor, height: int, width: int, positions: Sequence[int]) -> torch.Tensor:
    """Rotary factors of background tokens placed at the given temporal positions.

    Args:
        freqs: (max_len, head_dim / 2) complex rotary table of the transformer.
        height, width: token grid of one background reference.
        positions: temporal position of each background reference.

    Returns:
        (len(positions) * height * width, 1, head_dim / 2) complex.
    """
    c = freqs.size(1)
    t_part, h_part, w_part = freqs.split([c - 2 * (c // 3), c // 3, c // 3], dim=1)
    half = t_part.size(1)
    omegas = 1.0 / torch.pow(ROPE_THETA, torch.arange(0, 2 * half, 2, dtype=torch.float64) / (2 * half))
    h_grid = h_part[:height].view(height, 1, -1).expand(height, width, -1).reshape(height * width, -1)
    w_grid = w_part[:width].view(1, width, -1).expand(height, width, -1).reshape(height * width, -1)
    grids = []
    for position in positions:
        angle = float(position) * omegas
        t_entry = torch.polar(torch.ones_like(angle), angle).to(freqs.dtype).to(freqs.device)
        grids.append(torch.cat([t_entry.unsqueeze(0).expand(height * width, -1), h_grid, w_grid], dim=-1))
    return torch.cat(grids, dim=0).unsqueeze(1)


def _rotate_background(x: torch.Tensor, grid_sizes: torch.Tensor, factors: torch.Tensor) -> torch.Tensor:
    """Apply ``factors`` to the tokens that follow each sample's (F, H, W) grid.

    Args:
        x: (B, L, heads, head_dim) queries or keys.
        grid_sizes: (B, 3) token grid (F, H, W) of each sample.
        factors: (N, 1, head_dim / 2) complex, from :func:`background_freqs`.
    """
    count = factors.size(0)
    rows = []
    for i, (f, h, w) in enumerate(grid_sizes.tolist()):
        start = f * h * w
        tokens = torch.view_as_complex(x[i, start : start + count].to(torch.float32).reshape(count, x.size(2), -1, 2))
        tokens = torch.view_as_real(tokens * factors).flatten(2).to(x.dtype)
        rows.append(torch.cat([x[i, :start], tokens, x[i, start + count :]]))
    return torch.stack(rows)


class OmniStageSelfAttention(WanSelfAttention):
    """Self-attention whose rotary embedding also covers the background tokens.

    ``freqs`` is the pair ``(table, factors)``: the rotary table of the transformer
    and the background factors from :func:`background_freqs`.
    """

    def forward(self, x, seq_lens, grid_sizes, freqs, dtype=torch.bfloat16, t=0):
        freqs, factors = freqs
        b, s, n, d = *x.shape[:2], self.num_heads, self.head_dim
        q = self.norm_q(self.q(x.to(dtype))).view(b, s, n, d)
        k = self.norm_k(self.k(x.to(dtype))).view(b, s, n, d)
        v = self.v(x.to(dtype)).view(b, s, n, d)

        q, k = rope_apply_qk(q, k, grid_sizes, freqs)
        q = _rotate_background(q, grid_sizes, factors)
        k = _rotate_background(k, grid_sizes, factors)

        x = attention(q.to(dtype), k.to(dtype), v=v.to(dtype), k_lens=seq_lens, window_size=self.window_size)
        return self.o(x.to(dtype).flatten(2))


class BackgroundRole(nn.Module):
    """Learned embedding added to every background token."""

    def __init__(self, dim: int):
        super().__init__()
        self.embed = nn.Embedding(1, dim)
        nn.init.zeros_(self.embed.weight)

    def forward(self, tokens: torch.Tensor) -> torch.Tensor:
        return tokens + self.embed.weight[0]


class OmniStageTransformer3DModel(Wan2_2Transformer3DModel):
    """A Wan2.2 Fun-Control expert that takes the OmniStage inputs.

    Call :meth:`prepare_omnistage` once after loading the base weights.
    """

    def prepare_omnistage(self) -> "OmniStageTransformer3DModel":
        """Add the background role embedding and the background-aware self-attention."""
        self.bg_token_type = BackgroundRole(self.dim).to(self.patch_embedding.weight.dtype)
        self.text_len = max(int(self.text_len), TEXT_TOKENS)
        for block in self.blocks:
            block.self_attn.__class__ = OmniStageSelfAttention
        return self

    def forward(
        self,
        x: torch.Tensor,
        t: torch.Tensor,
        context: List[torch.Tensor],
        seq_len: int,
        y: torch.Tensor,
        reference: torch.Tensor,
        background: torch.Tensor,
    ) -> torch.Tensor:
        """
        Args:
            x: (B, 16, f, h, w) noisy video latents.
            t: (B,) timesteps.
            context: B text embeddings, each (tokens, text_dim).
            seq_len: number of video tokens of one sample.
            y: (B, 32, f, h, w) normal and ID-code latents.
            reference: (B, 32, h, w) appearance-canvas and ID-canvas latents.
            background: (B, K, 16, 1, h', w') latents of the K background references.

        Returns:
            (B, 16, f, h, w) velocity prediction.
        """
        device = self.patch_embedding.weight.device
        dtype = x.dtype
        if self.freqs.device != device:
            self.freqs = self.freqs.to(device)

        x = [self.patch_embedding(torch.cat([u, v], dim=0).unsqueeze(0)) for u, v in zip(x, y)]
        grid_sizes = torch.stack([torch.tensor(u.shape[2:], dtype=torch.long) for u in x])
        x = [u.flatten(2).transpose(1, 2) for u in x]

        reference = self.ref_conv(reference).flatten(2).transpose(1, 2)
        grid_sizes = torch.stack([torch.tensor([u[0] + 1, u[1], u[2]]) for u in grid_sizes]).to(grid_sizes.device)
        seq_len += reference.size(1)
        x = [torch.concat([r.unsqueeze(0), u], dim=1) for r, u in zip(reference, x)]

        tokens = []
        for index in range(background.size(1)):
            latents = background[:, index].to(device=device, dtype=x[0].dtype)
            pad = latents.new_zeros(
                latents.size(0), self.patch_embedding.in_channels - latents.size(1), *latents.shape[2:]
            )
            embedded = self.patch_embedding(torch.cat([latents, pad], dim=1))  # (B, dim, 1, h'', w'')
            grid = embedded.shape[3:]
            tokens.append(self.bg_token_type(embedded.flatten(2).transpose(1, 2)))
        tokens = torch.cat(tokens, dim=1)
        factors = background_freqs(self.freqs, grid[0], grid[1], BACKGROUND_POSITIONS[: background.size(1)]).to(device)
        x = [torch.cat([u, tokens[i : i + 1].to(u.dtype)], dim=1) for i, u in enumerate(x)]

        seq_lens = torch.tensor([u.size(1) for u in x], dtype=torch.long)
        seq_len = max(seq_len, int(seq_lens.max()))
        x = torch.cat([torch.cat([u, u.new_zeros(1, seq_len - u.size(1), u.size(2))], dim=1) for u in x])

        with torch.autocast(device.type, dtype=torch.float32):
            e = self.time_embedding(sinusoidal_embedding_1d(self.freq_dim, t).float())
            e0 = self.time_projection(e).unflatten(1, (6, self.dim))

        text_len = max(self.text_len, max(u.size(0) for u in context))
        context = self.text_embedding(
            torch.stack([torch.cat([u, u.new_zeros(text_len - u.size(0), u.size(1))]) for u in context])
        )

        for block in self.blocks:
            x = block(
                x,
                e=e0,
                seq_lens=seq_lens,
                grid_sizes=grid_sizes,
                freqs=(self.freqs, factors),
                context=context,
                context_lens=None,
                dtype=dtype,
                t=t,
            )
        x = self.head(x, e)

        frames, height, width = grid_sizes[0].tolist()
        x = x[:, height * width : frames * height * width]
        grid_sizes = torch.stack([torch.tensor([u[0] - 1, u[1], u[2]]) for u in grid_sizes]).to(grid_sizes.device)
        return torch.stack(self.unpatchify(x, grid_sizes))
