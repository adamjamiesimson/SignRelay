"""V3.1 network inside the V4 trainer (transfer-learning baseline). Input: V4 clips padded to the 86-point V3 layout."""
import os, sys
import torch, torch.nn as nn, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, f"{HERE}/../../engine-v3/train")
from v3model import SignModel  # noqa: E402


class V31(nn.Module):
    def __init__(self, cfg):
        super().__init__(); self.m = SignModel(524); self.aux = nn.Linear(192, cfg["n_aux"]) if cfg["n_aux"] else None; w = os.environ.get("V31_INIT")
        if w: self.m.load_state_dict(torch.load(f"{w}/best.pt", weights_only=False)["model"])
    def embed(self, x, v, m):
        z = x.new_zeros(*x.shape[:2], 31, 3); return self.m.embed(torch.cat([x, z], 2), torch.cat([v, z[..., 0]], 2), m)
    def classify(self, e, head=None): return (head or self.m.head)(e)
    def forward(self, x, v, m): e = self.embed(x, v, m); d = self.m.head_drop(e); return self.m.head(d), (self.aux(d) if self.aux else None), e
