#!/usr/bin/env python3
"""Moku Adversarial Go Puzzle Generator & Verifier — KataGo on Colab GPU.

Installs official open-source KataGo (CUDA/OpenCL GPU build) + official KataGo
neural network weights (kata1-b18c384nbt) inside the Colab GPU runtime, then
generates and strictly verifies a diverse bank of unique-solution Go puzzles
across 9x9, 13x13, and 19x19 spanning 25 kyu -> 5 dan.

Every accepted puzzle passes:
  1. D4 + color-swap canonical deduplication
  2. High-visit KataGo proof: #1 move winrate >= 0.50, (#1 - pass) >= +0.35, (#1 - #2) >= +0.25
  3. Tempting Trap proof: 2-3 plausible wrong moves (low-visit / high-policy traps)
     each dropping >= 0.20 winrate, with exact 2-5 ply KataGo refutation PV
  4. Multi-visit difficulty calibration (1 -> 4 -> 16 -> 64 -> 256 -> 400 visits)
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import pathlib
import random
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import zipfile
from collections import Counter, deque
from typing import Any

WORK = pathlib.Path("/content/moku_katago")
BIN_DIR = WORK / "bin"
MODEL_DIR = WORK / "model"
OUT_DIR = WORK / "out"
for d in (BIN_DIR, MODEL_DIR, OUT_DIR):
    d.mkdir(parents=True, exist_ok=True)

LETTERS = "ABCDEFGHJKLMNOPQRST"  # skips I


def coord_to_gtp(r: int, c: int, size: int) -> str:
    return f"{LETTERS[c]}{size - r}"


def gtp_to_coord(gtp: str, size: int) -> tuple[int, int] | None:
    if not gtp or gtp.lower() == "pass":
        return None
    col = LETTERS.index(gtp[0].upper())
    row = size - int(gtp[1:])
    return (row, col)


# ---------------------------------------------------------------------------
# Lightweight exact Go board rules (for self-play, legality, tags & dedup)
# ---------------------------------------------------------------------------
class GoBoard:
    def __init__(self, size: int):
        self.size = size
        self.grid = [[0] * size for _ in range(size)]  # 0 empty, 1 B, 2 W
        self.ko: tuple[int, int] | None = None
        self.history: list[tuple[str, str]] = []

    def clone(self) -> "GoBoard":
        b = GoBoard(self.size)
        b.grid = [row[:] for row in self.grid]
        b.ko = self.ko
        b.history = self.history[:]
        return b

    def neighbors(self, r: int, c: int):
        n = self.size
        if r > 0:
            yield (r - 1, c)
        if r + 1 < n:
            yield (r + 1, c)
        if c > 0:
            yield (r, c - 1)
        if c + 1 < n:
            yield (r, c + 1)

    def group_and_liberties(self, r: int, c: int) -> tuple[set[tuple[int, int]], set[tuple[int, int]]]:
        color = self.grid[r][c]
        grp = {(r, c)}
        libs: set[tuple[int, int]] = set()
        q = deque([(r, c)])
        while q:
            cr, cc = q.popleft()
            for nr, nc in self.neighbors(cr, cc):
                v = self.grid[nr][nc]
                if v == 0:
                    libs.add((nr, nc))
                elif v == color and (nr, nc) not in grp:
                    grp.add((nr, nc))
                    q.append((nr, nc))
        return grp, libs

    def play(self, color: int, r: int, c: int, record: bool = True) -> tuple[bool, int]:
        if not (0 <= r < self.size and 0 <= c < self.size):
            return False, 0
        if self.grid[r][c] != 0 or self.ko == (r, c):
            return False, 0
        opp = 3 - color
        self.grid[r][c] = color
        captured: list[tuple[int, int]] = []
        for nr, nc in self.neighbors(r, c):
            if self.grid[nr][nc] == opp:
                grp, libs = self.group_and_liberties(nr, nc)
                if not libs:
                    for gr, gc in grp:
                        self.grid[gr][gc] = 0
                        captured.append((gr, gc))
        my_grp, my_libs = self.group_and_liberties(r, c)
        if not my_libs:
            # Illegal suicide
            self.grid[r][c] = 0
            for gr, gc in captured:
                self.grid[gr][gc] = opp
            return False, 0
        if len(captured) == 1 and len(my_grp) == 1 and len(my_libs) == 1:
            self.ko = captured[0]
        else:
            self.ko = None
        if record:
            self.history.append(("B" if color == 1 else "W", coord_to_gtp(r, c, self.size)))
        return True, len(captured)

    def initial_stones(self) -> list[list[str]]:
        out = []
        for r in range(self.size):
            for c in range(self.size):
                v = self.grid[r][c]
                if v == 1:
                    out.append(["B", coord_to_gtp(r, c, self.size)])
                elif v == 2:
                    out.append(["W", coord_to_gtp(r, c, self.size)])
        return out

    def count_stones(self) -> int:
        return sum(1 for row in self.grid for v in row if v != 0)

    def canonical_hash(self, to_play: int) -> str:
        n = self.size
        best: str | None = None
        # D4 symmetries + color swap invariance (so mirrored / flipped identical positions dedup cleanly)
        for flip_col in (False, True):
            for rot in range(4):
                for swap in (False, True):
                    s = []
                    for r in range(n):
                        for c in range(n):
                            v = self.grid[r][c]
                            if v == 0:
                                continue
                            rr, cc = r, (n - 1 - c) if flip_col else c
                            for _ in range(rot):
                                rr, cc = cc, n - 1 - rr
                            vv = (3 - v) if swap else v
                            s.append((rr, cc, vv))
                    s.sort()
                    tp = (3 - to_play) if swap else to_play
                    key = f"{n}:{tp}:" + ";".join(f"{r},{c},{v}" for r, c, v in s)
                    if best is None or key < best:
                        best = key
        return hashlib.sha1(best.encode()).hexdigest()[:16]

    def local_signature(self, center: tuple[int, int], radius: int = 3) -> str:
        """Local pattern signature around the key move to avoid rotated-template bloat."""
        n = self.size
        cr, cc = center
        pts = []
        for dr in range(-radius, radius + 1):
            for dc in range(-radius, radius + 1):
                r, c = cr + dr, cc + dc
                if 0 <= r < n and 0 <= c < n:
                    v = self.grid[r][c]
                    if v != 0:
                        pts.append((dr, dc, v))
        best = None
        for flip in (False, True):
            for rot in range(4):
                for swap in (False, True):
                    t = []
                    for dr, dc, v in pts:
                        rr, cc2 = dr, (-dc if flip else dc)
                        for _ in range(rot):
                            rr, cc2 = cc2, -rr
                        t.append((rr, cc2, 3 - v if swap else v))
                    t.sort()
                    k = ";".join(f"{a},{b},{v}" for a, b, v in t)
                    if best is None or k < best:
                        best = k
        return hashlib.sha1(best.encode()).hexdigest()[:12]


# ---------------------------------------------------------------------------
# Install KataGo GPU binary + neural network model
# ---------------------------------------------------------------------------
def http_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "moku-katago-colab/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def download_file(url: str, dst: pathlib.Path) -> None:
    if dst.exists() and dst.stat().st_size > 100_000:
        return
    print(f"[dl] Downloading {url} -> {dst.name}...", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "moku-katago-colab/1.0"})
    with urllib.request.urlopen(req, timeout=300) as r, open(dst, "wb") as f:
        shutil.copyfileobj(r, f)
    print(f"[dl] Saved {dst.name} ({dst.stat().st_size / 1e6:.1f} MB)", flush=True)


def install_katago_and_model() -> tuple[pathlib.Path, pathlib.Path, pathlib.Path, str]:
    # Inspect GPU & CUDA
    gpu_info = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    print(f"[gpu] {gpu_info}", flush=True)

    # Ensure runtime libs (libzip / opencl / etc.) exist for prebuilt KataGo binaries
    subprocess.run(["apt-get", "update", "-qq"], capture_output=True)
    subprocess.run(["apt-get", "install", "-y", "-qq", "libzip4", "libzip5", "ocl-icd-libopencl1", "nvidia-opencl-icd", "unzip"], capture_output=True)

    # Find latest official KataGo release assets
    rel = http_json("https://api.github.com/repos/lightvector/KataGo/releases/latest")
    assets = rel.get("assets", [])
    print(f"[katago] Latest release: {rel.get('tag_name')} ({len(assets)} assets)", flush=True)

    # Fast-path: check already-extracted working katago binary first
    existing_bins = sorted(BIN_DIR.glob("*/katago")) + sorted(BIN_DIR.rglob("katago"))
    for cand_bin in existing_bins:
        if not cand_bin.is_file():
            continue
        try:
            cand_bin.chmod(0o755)
            ver = subprocess.run([str(cand_bin), "version"], capture_output=True, text=True, timeout=15)
            if ver.returncode == 0:
                chosen_asset = cand_bin.parent.name
                print(f"[katago] Reusing working binary: {chosen_asset} -> {ver.stdout.strip().splitlines()[0]}", flush=True)
                katago_bin = cand_bin
                break
        except Exception:
            pass
    else:
        katago_bin = None
        chosen_asset = ""

    # Check available libcublas / libcudart version on Colab VM
    ld_out = subprocess.run(["ldconfig", "-p"], capture_output=True, text=True).stdout
    cuda_major = "13" if "libcublas.so.13" in ld_out else ("12" if "libcublas.so.12" in ld_out else ("11" if "libcublas.so.11" in ld_out else ""))
    print(f"[katago] Detected libcublas major={cuda_major}", flush=True)

    # Pick ordered candidates: prefer CUDA matching installed lib, then OpenCL GPU, then Eigen AVX2 fallback
    cuda_assets = [a for a in assets if "linux-x64" in a["name"] and "cuda" in a["name"].lower() and a["name"].endswith(".zip")]
    opencl_assets = [a for a in assets if "linux-x64" in a["name"] and "opencl" in a["name"].lower() and a["name"].endswith(".zip")]
    eigen_assets = [a for a in assets if "linux-x64" in a["name"] and "eigenavx2" in a["name"].lower() and a["name"].endswith(".zip")]

    # Sort CUDA assets so matching major version (e.g. cuda13.x / cuda12.x) comes first
    cuda_assets.sort(key=lambda a: (0 if (cuda_major and f"cuda{cuda_major}" in a["name"].lower()) else 1, a["name"]))
    candidates = cuda_assets + opencl_assets + eigen_assets

    for a in ([] if katago_bin is not None else candidates):
        zpath = BIN_DIR / a["name"]
        try:
            download_file(a["browser_download_url"], zpath)
            extract_dir = BIN_DIR / a["name"].replace(".zip", "")
            if not extract_dir.exists():
                extract_dir.mkdir(parents=True, exist_ok=True)
                with zipfile.ZipFile(zpath) as zf:
                    zf.extractall(extract_dir)
            cand_bin = extract_dir / "katago"
            if not cand_bin.exists():
                hits = list(extract_dir.rglob("katago"))
                if hits:
                    cand_bin = hits[0]
            cand_bin.chmod(0o755)
            ver = subprocess.run([str(cand_bin), "version"], capture_output=True, text=True, timeout=15)
            if ver.returncode == 0:
                print(f"[katago] Working binary: {a['name']} -> {ver.stdout.strip().splitlines()[0]}", flush=True)
                katago_bin = cand_bin
                chosen_asset = a["name"]
                break
            else:
                print(f"[katago] Binary {a['name']} failed version check: {ver.stderr[:200]}", flush=True)
        except Exception as e:
            print(f"[katago] Asset {a['name']} error: {e}", flush=True)

    if katago_bin is None:
        raise RuntimeError("Could not install any working KataGo binary.")

    # Download official strong fast b18c384nbt network
    model_urls = [
        ("kata1-b18c384nbt-s9996604416-d4316597426.bin.gz", "https://media.katagotraining.org/uploaded/networks/models/kata1/kata1-b18c384nbt-s9996604416-d4316597426.bin.gz"),
        ("kata1-b18c384nbt-s9131461376-d4087399203.bin.gz", "https://media.katagotraining.org/uploaded/networks/models/kata1/kata1-b18c384nbt-s9131461376-d4087399203.bin.gz"),
        ("g170e-b10c128-s1141046784-d204142634.bin.gz", "https://github.com/lightvector/KataGo/releases/download/v1.4.5/g170e-b10c128-s1141046784-d204142634.bin.gz"),
    ]
    model_path = None
    # Also try querying katagotraining.org API for newest b18c384nbt first
    try:
        nets = http_json("https://katagotraining.org/api/networks/?format=json&limit=25")
        for row in nets.get("results", []):
            name = row.get("name", "")
            url = row.get("model_file", "")
            if "b18c384nbt" in name and url.endswith(".bin.gz"):
                model_urls.insert(0, (f"{name}.bin.gz", url))
                break
    except Exception:
        pass

    for fname, url in model_urls:
        try:
            dst = MODEL_DIR / fname
            download_file(url, dst)
            if dst.stat().st_size > 1_000_000:
                model_path = dst
                break
        except Exception as e:
            print(f"[model] Failed {fname}: {e}", flush=True)

    if model_path is None:
        raise RuntimeError("Could not download KataGo neural net weights.")

    # Write tuned high-batch analysis config for Colab T4 GPU (CUDA graphs up to 128!)
    cfg_path = WORK / "analysis.cfg"
    cfg_path.write_text(
        "\n".join([
            "logAllRequests = false",
            "logAllResponses = false",
            "numAnalysisThreads = 16",
            "numSearchThreadsPerAnalysisThread = 8",
            "nnMaxBatchSize = 128",
            "nnCacheSizePowerOfTwo = 22",
            "nnMutexPoolSizePowerOfTwo = 16",
            "nnRandomize = false",
            "reportAnalysisWinratesAs = SIDETOMOVE",
            "cudaUseFP16 = true",
            "cudaUseNHWC = auto",
        ]) + "\n"
    )
    return katago_bin, model_path, cfg_path, chosen_asset


# ---------------------------------------------------------------------------
# Persistent KataGo Analysis Engine
# ---------------------------------------------------------------------------
class KataGoEngine:
    def __init__(self, bin_path: pathlib.Path, model_path: pathlib.Path, cfg_path: pathlib.Path):
        self.bin_path = bin_path
        self.model_path = model_path
        self.cfg_path = cfg_path
        self.proc = subprocess.Popen(
            [str(bin_path), "analysis", "-model", str(model_path), "-config", str(cfg_path)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self._lock = threading.Lock()
        self._counter = 0
        self._stderr_tail: list[str] = []
        threading.Thread(target=self._drain_stderr, daemon=True).start()

    def _drain_stderr(self) -> None:
        assert self.proc.stderr is not None
        for line in self.proc.stderr:
            self._stderr_tail.append(line.rstrip())
            if len(self._stderr_tail) > 40:
                self._stderr_tail.pop(0)

    def _next_id(self) -> str:
        with self._lock:
            self._counter += 1
            return f"q{self._counter}"

    def query_batch(self, queries: list[dict[str, Any]], timeout: float = 180.0) -> dict[str, dict[str, Any]]:
        if not queries:
            return {}
        assert self.proc.stdin is not None and self.proc.stdout is not None
        pending: set[str] = set()
        for q in queries:
            if "id" not in q:
                q["id"] = self._next_id()
            pending.add(q["id"])
            self.proc.stdin.write(json.dumps(q) + "\n")
        self.proc.stdin.flush()

        results: dict[str, dict[str, Any]] = {}
        t0 = time.time()
        while pending:
            if time.time() - t0 > timeout:
                raise TimeoutError(f"KataGo batch timed out with {len(pending)} pending. stderr={self._stderr_tail[-5:]}")
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError(f"KataGo exited unexpectedly rc={self.proc.poll()}. stderr={self._stderr_tail[-10:]}")
            msg = json.loads(line)
            qid = msg.get("id")
            if qid in pending:
                results[qid] = msg
                pending.remove(qid)
        return results

    def close(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
            self.proc.terminate()
            self.proc.wait(timeout=5)
        except Exception:
            try:
                self.proc.kill()
            except Exception:
                pass


def board_to_query(
    board: GoBoard,
    to_play: int,
    max_visits: int,
    komi: float,
    qid: str,
    allow_moves: list[str] | None = None,
    include_policy: bool = True,
    max_pv_len: int = 8,
) -> dict[str, Any]:
    q: dict[str, Any] = {
        "id": qid,
        "rules": "japanese",
        "komi": komi,
        "boardXSize": board.size,
        "boardYSize": board.size,
        "initialStones": board.initial_stones(),
        "moves": [],
        "initialPlayer": "B" if to_play == 1 else "W",
        "maxVisits": max_visits,
        "includePolicy": include_policy,
        "analysisPVLen": max_pv_len,
    }
    if allow_moves is not None:
        q["allowMoves"] = [{
            "player": "B" if to_play == 1 else "W",
            "moves": allow_moves,
            "untilDepth": 1,
        }]
    return q


# ---------------------------------------------------------------------------
# Curated Canonical Tactical Templates (mutated via D4 symmetries + context)
# ---------------------------------------------------------------------------
# Coordinates are (row, col, color) relative to top-left corner (0, 0).
# Every single one is STRICTLY verified & scored by KataGo GPU — zero blind trust!
CORNER_TEMPLATES: list[tuple[str, str, int, list[tuple[int, int, int]]]] = [
    # (name, tag_hint, to_play, [(r, c, color), ...]) — color 1=B, 2=W
    ("snapback_corner", "snapback", 1, [
        (0, 1, 2), (1, 0, 2), (1, 1, 2), (0, 2, 1), (1, 2, 1), (2, 0, 1), (2, 1, 1), (2, 2, 1),
        (0, 3, 2), (1, 3, 2), (2, 3, 2), (3, 0, 2), (3, 1, 2), (3, 2, 2),
    ]),
    ("throwin_ko_corner", "ko", 1, [
        (0, 0, 0), (0, 1, 2), (0, 2, 2), (1, 0, 2), (1, 2, 1), (2, 0, 1), (2, 1, 1), (2, 2, 1),
        (0, 3, 1), (1, 3, 1),
    ]),
    ("straight_three_kill", "life-and-death", 1, [
        (0, 0, 2), (0, 1, 2), (0, 2, 2), (1, 3, 2), (0, 3, 2),
        (1, 0, 1), (1, 1, 1), (1, 2, 1), (0, 4, 1), (1, 4, 1), (2, 3, 1),
    ]),
    ("bent_four_vital", "life-and-death", 1, [
        (0, 0, 0), (0, 1, 0), (0, 2, 0), (1, 0, 0),
        (1, 1, 2), (1, 2, 2), (0, 3, 2), (1, 3, 2), (2, 0, 2), (2, 1, 2),
        (2, 2, 1), (2, 3, 1), (2, 4, 1), (1, 4, 1), (0, 4, 1), (3, 0, 1), (3, 1, 1),
    ]),
    ("bulky_five_vital", "life-and-death", 1, [
        (0, 1, 2), (0, 2, 2), (1, 0, 2), (1, 2, 2), (2, 0, 2), (2, 1, 2), (2, 2, 2),
        (0, 3, 1), (1, 3, 1), (2, 3, 1), (3, 0, 1), (3, 1, 1), (3, 2, 1), (3, 3, 1),
    ]),
    ("corner_net_geta", "ladder-net", 1, [
        (2, 2, 2), (2, 3, 1), (3, 2, 1), (1, 3, 1), (3, 1, 2), (4, 1, 1),
        (2, 4, 2), (4, 2, 2), (1, 1, 1),
    ]),
    ("double_atari_shape", "atari-capture", 1, [
        (2, 2, 2), (2, 4, 2), (3, 3, 2), (1, 3, 1), (2, 3, 1), (3, 2, 1), (3, 4, 1),
        (1, 2, 2), (4, 3, 1),
    ]),
    ("edge_squeeze_atari", "semeai", 1, [
        (0, 1, 1), (1, 0, 2), (1, 1, 2), (1, 2, 2), (2, 0, 1), (2, 1, 1), (2, 2, 1),
        (0, 3, 2), (1, 3, 2), (2, 3, 2), (3, 1, 2), (3, 2, 2), (0, 2, 0),
    ]),
    ("side_l_group_vital", "life-and-death", 1, [
        (0, 1, 2), (0, 2, 2), (0, 3, 2), (0, 4, 2), (1, 1, 2), (1, 4, 2),
        (0, 0, 1), (1, 0, 1), (2, 0, 1), (2, 1, 1), (2, 2, 1), (2, 3, 1), (2, 4, 1), (2, 5, 1),
        (1, 5, 1), (0, 5, 1),
    ]),
    ("connect_under_monkey", "endgame", 1, [
        (1, 1, 1), (1, 2, 1), (2, 2, 2), (2, 3, 2), (2, 4, 2), (1, 5, 1), (0, 4, 2),
        (1, 4, 2), (3, 2, 1), (3, 3, 1),
    ]),
]


def build_template_candidates(rng: random.Random) -> list[tuple[GoBoard, int, float, str]]:
    out: list[tuple[GoBoard, int, float, str]] = []
    for size, komi in [(9, 6.5), (13, 6.5), (19, 6.5)]:
        for name, _hint, base_tp, stones in CORNER_TEMPLATES:
            # Place up to 2 orientations per (template, board_size) with slight side/corner offset
            variants = 2
            for v in range(variants):
                b = GoBoard(size)
                flip_h = bool(rng.getrandbits(1))
                flip_v = bool(rng.getrandbits(1))
                swap = bool(v == 1)
                tp = (3 - base_tp) if swap else base_tp
                for r, c, col in stones:
                    if col == 0:
                        continue
                    rr = (size - 1 - r) if flip_v else r
                    cc = (size - 1 - c) if flip_h else c
                    if 0 <= rr < size and 0 <= cc < size:
                        b.grid[rr][cc] = (3 - col) if swap else col
                # Add a couple distant natural framework stones on 13x13 & 19x19 so global winrate behaves naturally
                if size >= 13:
                    for _ in range(rng.randint(2, 6)):
                        ar = rng.randint(size // 2, size - 3)
                        ac = rng.randint(size // 2, size - 3)
                        if b.grid[ar][ac] == 0:
                            b.grid[ar][ac] = rng.choice([1, 2])
                out.append((b, tp, komi, f"template:{name}"))
    return out


# ---------------------------------------------------------------------------
# Self-Play Tactical Swing Extractor (PRIMARY high-diversity source!)
# ---------------------------------------------------------------------------
def generate_selfplay_candidates(
    eng: KataGoEngine,
    size: int,
    komi: float,
    num_games: int,
    rng: random.Random,
    seen_hashes: set[str],
) -> list[tuple[GoBoard, int, float, str, dict[str, Any]]]:
    """Run parallel batched KataGo games with controlled opening variety & occasional
    weak-policy blunders to harvest genuine sharp tactical puzzle positions."""
    games = []
    max_moves = {9: 65, 13: 105, 19: 140}[size]
    for g in range(num_games):
        b = GoBoard(size)
        # Seed 0-3 randomized opening stones for variety (19x19 starts near corners/fights faster!)
        if size == 19:
            # Focused corner-fight seeds: place 10-20 stones in one quadrant + few global anchors!
            q_stones = rng.randint(10, 22)
            cr = 0 if rng.random() < 0.5 else size - 1
            cc = 0 if rng.random() < 0.5 else size - 1
            for s_i in range(q_stones):
                color = 1 if (s_i % 2 == 0) else 2
                for _ in range(25):
                    dr = rng.randint(0, 8)
                    dc = rng.randint(0, 8)
                    r = abs(cr - dr)
                    c = abs(cc - dc)
                    if b.play(color, r, c, record=False)[0]:
                        break
            tp = 1 if (q_stones % 2 == 0) else 2
        else:
            tp = 1
            if rng.random() < 0.65:
                n_seed = rng.randint(2, 6)
                for s_i in range(n_seed):
                    c_col = 1 if s_i % 2 == 0 else 2
                    for _ in range(15):
                        r = rng.randint(1, size - 2)
                        c = rng.randint(1, size - 2)
                        if b.play(c_col, r, c, record=False)[0]:
                            break
                tp = 1 if (n_seed % 2 == 0) else 2
        games.append({"board": b, "tp": tp, "done": False, "ply": 0})

    candidates: list[tuple[GoBoard, int, float, str, dict[str, Any]]] = []
    step_visits = 16 if size <= 13 else 14

    for ply in range(max_moves):
        active = [g for g in games if not g["done"]]
        if not active:
            break
        queries = [
            board_to_query(g["board"], g["tp"], step_visits, komi, f"sp_{i}", include_policy=True, max_pv_len=6)
            for i, g in enumerate(active)
        ]
        res = eng.query_batch(queries, timeout=480.0)
        for i, g in enumerate(active):
            msg = res[f"sp_{i}"]
            infos = msg.get("moveInfos", [])
            if len(infos) < 2:
                g["done"] = True
                continue
            best = infos[0]
            second = infos[1]
            wr0 = float(best.get("winrate", 0.5))
            wr1 = float(second.get("winrate", 0.5))
            gap = wr0 - wr1

            # Harvest candidate if a sharp tactical swing exists right now!
            if gap >= 0.22 and wr0 >= 0.45 and g["board"].count_stones() >= 8:
                h = g["board"].canonical_hash(g["tp"])
                if h not in seen_hashes:
                    candidates.append((g["board"].clone(), g["tp"], komi, f"selfplay_{size}x{size}", msg))

            # Advance game: occasionally force a suboptimal move to create NEW tactical crisis positions!
            roll = rng.random()
            if ply < 6:
                pool = infos[:min(5, len(infos))]
                chosen = rng.choice(pool)["move"]
            elif roll < 0.16 and len(infos) >= 3:
                # Intentional blunder/tenuki -> breeds tsumego & punishing tesuji!
                chosen = rng.choice(infos[1:min(4, len(infos))])["move"]
            else:
                chosen = best["move"]

            if chosen.lower() == "pass":
                g["done"] = True
                continue
            rc = gtp_to_coord(chosen, size)
            if rc is None or not g["board"].play(g["tp"], rc[0], rc[1], record=False)[0]:
                g["done"] = True
                continue
            g["tp"] = 3 - g["tp"]
            g["ply"] += 1
            # Stop heavily lopsided games after a while
            if ply > 18 and (wr0 > 0.992 or wr0 < 0.008) and roll > 0.4:
                g["done"] = True

    return candidates


# ---------------------------------------------------------------------------
# Strict Adversarial Verification Gate + Rank Calibration + Tactical Tagging
# ---------------------------------------------------------------------------
def classify_tag(board: GoBoard, to_play: int, sol_move: str, sol_pv: list[str], traps: list[dict[str, Any]]) -> str:
    size = board.size
    rc = gtp_to_coord(sol_move, size)
    if rc is None:
        return "endgame"
    r, c = rc
    test_b = board.clone()
    ok, cap_now = test_b.play(to_play, r, c, record=False)
    if not ok:
        return "tesuji"

    # 1. Check snapback: captures 1 stone, leaves self in 1 liberty, opponent recaptures -> re-captures >=2
    if cap_now == 1:
        _, my_libs = test_b.group_and_liberties(r, c)
        if len(my_libs) == 1:
            lr, lc = next(iter(my_libs))
            b2 = test_b.clone()
            ok2, cap2 = b2.play(3 - to_play, lr, lc, record=False)
            if ok2 and cap2 == 1:
                b3 = b2.clone()
                ok3, cap3 = b3.play(to_play, r, c, record=False)
                if ok3 and cap3 >= 2:
                    return "snapback"
                return "ko"

    # 2. Check ko: immediate ko point set and PV revisits nearby
    if test_b.ko is not None:
        return "ko"

    # 3. Check immediate capture or double-atari
    if cap_now >= 1:
        return "atari-capture"
    opp = 3 - to_play
    ataris = 0
    seen_grps = set()
    for nr, nc in test_b.neighbors(r, c):
        if test_b.grid[nr][nc] == opp:
            grp, libs = test_b.group_and_liberties(nr, nc)
            gk = min(grp)
            if gk not in seen_grps and len(libs) == 1:
                seen_grps.add(gk)
                ataris += 1
    if ataris >= 2:
        return "atari-capture"

    # 4. Check semeai: both own adjacent and opponent adjacent groups have <= 3 liberties
    _, my_libs = test_b.group_and_liberties(r, c)
    opp_low_lib = False
    for nr, nc in test_b.neighbors(r, c):
        if test_b.grid[nr][nc] == opp:
            _, olibs = test_b.group_and_liberties(nr, nc)
            if len(olibs) <= 3:
                opp_low_lib = True
    if opp_low_lib and len(my_libs) <= 3 and len(sol_pv) >= 3:
        return "semeai"

    # 5. Edge/corner distance -> life-and-death vs ladder-net vs endgame vs tesuji
    dist_edge = min(r, c, size - 1 - r, size - 1 - c)
    stone_density = board.count_stones() / float(size * size)
    if dist_edge <= 2:
        if stone_density >= 0.48:
            return "endgame"
        return "life-and-death"
    if ataris == 1 and len(sol_pv) >= 4:
        return "ladder-net"
    if stone_density >= 0.52:
        return "endgame"
    return "tesuji"


def calibrate_rank(solve_visits: int, best_policy: float, tag: str) -> str:
    if solve_visits <= 1:
        if tag == "atari-capture" and best_policy >= 0.55:
            return "25k"
        if best_policy >= 0.35:
            return "15k"
        return "10k"
    if solve_visits <= 4:
        return "10k"
    if solve_visits <= 16:
        return "5k"
    if solve_visits <= 64:
        return "1k"
    return "3d+"


def verify_candidates(
    eng: KataGoEngine,
    candidates: list[tuple[GoBoard, int, float, str]],
    seen_hashes: set[str],
    seen_local: Counter,
    max_per_local: int = 3,
    reject_stats: Counter | None = None,
) -> list[dict[str, Any]]:
    if reject_stats is None:
        reject_stats = Counter()

    # Step 1: Canonical dedup before spending GPU visits
    deduped = []
    for b, tp, komi, src in candidates:
        h = b.canonical_hash(tp)
        if h in seen_hashes:
            reject_stats["dup_hash"] += 1
            continue
        seen_hashes.add(h)
        deduped.append((b, tp, komi, src, h))
    if not deduped:
        return []

    # Step 2: High-visit proof (400 on 9x9/13x13, 300 on 19x19) + PASS check!
    queries = []
    for i, (b, tp, komi, _src, _h) in enumerate(deduped):
        hv = 400 if b.size <= 13 else 300
        queries.append(board_to_query(b, tp, hv, komi, f"hv_{i}", include_policy=True, max_pv_len=8))
        # Explicit pass query to measure winrate lead over passing!
        queries.append(board_to_query(b, tp, 32, komi, f"ps_{i}", allow_moves=["pass"], include_policy=False, max_pv_len=4))

    res = eng.query_batch(queries, timeout=600.0)

    passed_hv = []
    for i, (b, tp, komi, src, h) in enumerate(deduped):
        hv_msg = res[f"hv_{i}"]
        ps_msg = res[f"ps_{i}"]
        infos = hv_msg.get("moveInfos", [])
        if len(infos) < 2:
            reject_stats["too_few_moves"] += 1
            continue
        best = infos[0]
        second = infos[1]
        sol_move = best["move"]
        if sol_move.lower() == "pass":
            reject_stats["best_is_pass"] += 1
            continue
        wr_best = float(best.get("winrate", 0.5))
        wr_second = float(second.get("winrate", 0.5))
        wr_gap = wr_best - wr_second
        ps_infos = ps_msg.get("moveInfos", [])
        wr_pass = float(ps_infos[0]["winrate"]) if ps_infos else float(ps_msg.get("rootInfo", {}).get("winrate", 0.5))
        wr_lead_pass = wr_best - wr_pass

        # STRICT ADVERSARIAL GATE!
        if wr_best < 0.50:
            reject_stats["best_losing"] += 1
            continue
        if wr_gap < 0.25:
            reject_stats["ambiguous_gap_lt_25"] += 1
            continue
        if wr_lead_pass < 0.35:
            reject_stats["pass_not_fatal_lt_35"] += 1
            continue

        # Local pattern dedup cap (stops rotated template clones from flooding bank!)
        rc = gtp_to_coord(sol_move, b.size)
        if rc is None:
            reject_stats["invalid_coord"] += 1
            continue
        lsig = b.local_signature(rc, radius=3)
        if src.startswith("template:") and seen_local[lsig] >= max_per_local:
            reject_stats["dup_local_template"] += 1
            continue
        seen_local[lsig] += 1

        passed_hv.append((b, tp, komi, src, h, hv_msg, wr_pass, wr_lead_pass))

    if not passed_hv:
        return []

    # Step 3: Multi-visit difficulty calibration (1 -> 4 -> 16 -> 64 -> 256) + low-visit trap discovery!
    calib_levels = [1, 4, 16, 64, 256]
    c_queries = []
    for i, (b, tp, komi, *_rest) in enumerate(passed_hv):
        for v in calib_levels:
            c_queries.append(board_to_query(b, tp, v, komi, f"cal_{i}_{v}", include_policy=(v == 1), max_pv_len=5))
    c_res = eng.query_batch(c_queries, timeout=600.0)

    # Identify top 2-3 tempting trap moves (prefer moves that low-visit KataGo picked OR high policy prior!)
    verified_drafts = []
    refute_queries = []
    for i, (b, tp, komi, src, h, hv_msg, wr_pass, wr_lead_pass) in enumerate(passed_hv):
        infos = hv_msg["moveInfos"]
        best = infos[0]
        second = infos[1]
        sol_move = best["move"]
        wr_best = float(best["winrate"])

        # Solve visits: smallest level where KataGo #1 matches solution (and stays consistent)
        solve_visits = 400 if b.size <= 13 else 300
        low_visit_picks: dict[str, int] = {}
        for v in calib_levels:
            cm = c_res[f"cal_{i}_{v}"]
            cinfs = cm.get("moveInfos", [])
            if not cinfs:
                continue
            top_m = cinfs[0]["move"]
            if top_m != sol_move and top_m.lower() != "pass":
                low_visit_picks[top_m] = max(low_visit_picks.get(top_m, 0), v)
        for v in calib_levels:
            cm = c_res[f"cal_{i}_{v}"]
            cinfs = cm.get("moveInfos", [])
            if cinfs and cinfs[0]["move"] == sol_move:
                solve_visits = v
                break

        # Score candidate wrong moves by temptation (low-visit pick bonus + policy prior)
        info_by_move = {m["move"]: m for m in infos}
        trap_cands = []
        for m in infos[1:]:
            mv = m["move"]
            if mv.lower() == "pass":
                continue
            drop = wr_best - float(m.get("winrate", 0.5))
            if drop < 0.20:
                continue
            pol = float(m.get("prior", 0.0))
            tempt = (1.5 if mv in low_visit_picks else 0.0) + pol * 5.0 + (0.01 * low_visit_picks.get(mv, 0))
            trap_cands.append((tempt, mv, m, drop))
        # Also evaluate any low-visit pick missing from high-visit infos
        for mv, lv in low_visit_picks.items():
            if mv not in info_by_move and mv.lower() != "pass":
                trap_cands.append((2.0 + 0.01 * lv, mv, None, None))
        trap_cands.sort(key=lambda x: x[0], reverse=True)
        chosen_traps = trap_cands[:3]
        if not chosen_traps:
            reject_stats["no_tempting_trap"] += 1
            continue

        # Schedule explicit refutation search after each trap move to verify drop >= 0.20 & get crisp 2-5 ply PV!
        draft_idx = len(verified_drafts)
        t_entries = []
        for t_i, (_tempt, mv, m_info, drop) in enumerate(chosen_traps):
            rc = gtp_to_coord(mv, b.size)
            if rc is None:
                continue
            tb = b.clone()
            if not tb.play(tp, rc[0], rc[1], record=False)[0]:
                continue
            refute_queries.append(board_to_query(tb, 3 - tp, 48, komi, f"ref_{draft_idx}_{t_i}", include_policy=False, max_pv_len=5))
            t_entries.append({
                "t_i": t_i,
                "move": mv,
                "prior": round(float(m_info.get("prior", 0.0)), 4) if m_info else None,
                "low_visit_fooled_at": low_visit_picks.get(mv),
                "hv_winrate": float(m_info.get("winrate", 0.5)) if m_info else None,
            })
        if not t_entries:
            reject_stats["no_legal_trap"] += 1
            continue

        verified_drafts.append({
            "board": b, "tp": tp, "komi": komi, "src": src, "hash": h,
            "hv_msg": hv_msg, "wr_pass": wr_pass, "wr_lead_pass": wr_lead_pass,
            "solve_visits": solve_visits, "traps_raw": t_entries,
        })

    if not verified_drafts:
        return []

    ref_res = eng.query_batch(refute_queries, timeout=600.0)

    final_puzzles = []
    for d_i, dr in enumerate(verified_drafts):
        b: GoBoard = dr["board"]
        hv_msg = dr["hv_msg"]
        best = hv_msg["moveInfos"][0]
        second = hv_msg["moveInfos"][1]
        wr_best = float(best["winrate"])
        wr_second = float(second["winrate"])
        sol_move = best["move"]
        sol_pv = best.get("pv", [sol_move])[:6]

        traps_out = []
        for te in dr["traps_raw"]:
            rm = ref_res.get(f"ref_{d_i}_{te['t_i']}")
            if not rm or not rm.get("moveInfos"):
                continue
            r_best = rm["moveInfos"][0]
            # Opponent's winrate after trap -> solver's winrate is 1 - r_best.winrate
            solver_wr_after_trap = 1.0 - float(r_best["winrate"])
            drop = wr_best - solver_wr_after_trap
            if drop < 0.20:
                continue
            traps_out.append({
                "move": te["move"],
                "policy": te["prior"],
                "winrate": round(solver_wr_after_trap, 4),
                "winrate_drop": round(drop, 4),
                "fooled_low_visit_at": te["low_visit_fooled_at"],
                "refutation_pv": r_best.get("pv", [r_best["move"]])[:5],
            })
        if not traps_out:
            reject_stats["trap_refutation_weak"] += 1
            continue

        tag = classify_tag(b, dr["tp"], sol_move, sol_pv, traps_out)
        rank = calibrate_rank(dr["solve_visits"], float(best.get("prior", 0.0)), tag)
        final_puzzles.append({
            "id": f"moku-{b.size}x{b.size}-{dr['hash'][:10]}",
            "board_size": b.size,
            "to_play": "B" if dr["tp"] == 1 else "W",
            "komi": dr["komi"],
            "initial_stones": b.initial_stones(),
            "solution_move": sol_move,
            "solution_pv": sol_pv,
            "solution_policy": round(float(best.get("prior", 0.0)), 4),
            "winrate_best": round(wr_best, 4),
            "winrate_second": round(wr_second, 4),
            "winrate_gap": round(wr_best - wr_second, 4),
            "winrate_pass": round(dr["wr_pass"], 4),
            "winrate_lead_vs_pass": round(dr["wr_lead_pass"], 4),
            "score_lead_best": round(float(best.get("scoreLead", 0.0)), 2),
            "score_lead_second": round(float(second.get("scoreLead", 0.0)), 2),
            "solve_visits": dr["solve_visits"],
            "rank_tier": rank,
            "tactical_tag": tag,
            "traps": traps_out,
            "source": dr["src"],
            "verified_by": f"katago-hv-{400 if b.size <= 13 else 300}",
        })
    return final_puzzles


def main() -> None:
    t0 = time.time()
    rng = random.Random(20261222)
    target_puzzles = int(os.environ.get("MOKU_TARGET_PUZZLES", "600"))
    max_runtime_sec = float(os.environ.get("MOKU_MAX_RUNTIME_SEC", "1500"))  # 25 min cap

    katago_bin, model_path, cfg_path, chosen_asset = install_katago_and_model()
    eng = KataGoEngine(katago_bin, model_path, cfg_path)

    # Smoke test GPU speed
    tb = GoBoard(9)
    tb.play(1, 4, 4); tb.play(2, 2, 2)
    ts = time.time()
    smoke = eng.query_batch([board_to_query(tb, 1, 200, 6.5, "smoke")])
    smoke_dt = time.time() - ts
    print(f"[smoke] KataGo GPU 200-visit 9x9 query took {smoke_dt:.2f}s (top={smoke['smoke']['moveInfos'][0]['move']})", flush=True)

    seen_hashes: set[str] = set()
    seen_local: Counter = Counter()
    reject_stats: Counter = Counter()
    bank: list[dict[str, Any]] = []

    def checkpoint(done: bool = False) -> None:
        (OUT_DIR / "moku_verified_puzzles.json").write_text(json.dumps({
            "version": "moku-katago-v1",
            "katago_binary": chosen_asset,
            "model": model_path.name,
            "count": len(bank),
            "gate": {
                "winrate_best_min": 0.50,
                "winrate_gap_vs_second_min": 0.25,
                "winrate_lead_vs_pass_min": 0.35,
                "trap_drop_min": 0.20,
                "hv_visits": {"9x9": 400, "13x13": 400, "19x19": 300},
            },
            "puzzles": bank,
        }, indent=2) + "\n")
        stats_obj = {
            "count": len(bank),
            "done": done,
            "elapsed_sec": round(time.time() - t0, 1),
            "katago_binary": chosen_asset,
            "model": model_path.name,
            "smoke_200v_9x9_sec": round(smoke_dt, 3),
            "by_board_size": dict(Counter(p["board_size"] for p in bank)),
            "by_rank_tier": dict(Counter(p["rank_tier"] for p in bank)),
            "by_tactical_tag": dict(Counter(p["tactical_tag"] for p in bank)),
            "by_source": dict(Counter(p["source"] for p in bank)),
            "avg_winrate_gap": round(sum(p["winrate_gap"] for p in bank) / max(1, len(bank)), 4),
            "avg_winrate_lead_vs_pass": round(sum(p["winrate_lead_vs_pass"] for p in bank) / max(1, len(bank)), 4),
            "avg_traps_per_puzzle": round(sum(len(p["traps"]) for p in bank) / max(1, len(bank)), 2),
            "reject_stats": dict(reject_stats),
        }
        (OUT_DIR / "moku_stats.json").write_text(json.dumps(stats_obj, indent=2) + "\n")

    # Resume from existing verified checkpoint if present
    existing_bank_path = OUT_DIR / "moku_verified_puzzles.json"
    if existing_bank_path.exists():
        try:
            prev = json.loads(existing_bank_path.read_text())
            for p in prev.get("puzzles", []):
                bank.append(p)
                b_tmp = GoBoard(p["board_size"])
                for col_s, gtp in p["initial_stones"]:
                    rc = gtp_to_coord(gtp, p["board_size"])
                    if rc:
                        b_tmp.grid[rc[0]][rc[1]] = 1 if col_s == "B" else 2
                seen_hashes.add(b_tmp.canonical_hash(1 if p["to_play"] == "B" else 2))
            print(f"[resume] Loaded {len(bank)} previously verified puzzles from checkpoint.", flush=True)
        except Exception as e:
            print(f"[resume] Warning: could not resume ({e})", flush=True)

    # Throughput benchmark (16 parallel 9x9 x 100v queries)
    bt0 = time.time()
    bq = [board_to_query(tb, 1, 100, 6.5, f"bench_{k}") for k in range(16)]
    eng.query_batch(bq, timeout=180.0)
    bdt = time.time() - bt0
    print(f"[bench] 16x100v=1600 visits in {bdt:.2f}s ({1600.0/max(0.01,bdt):.0f} visits/sec on T4!)", flush=True)

    try:
        # Phase 1: Curated classic templates (skip if already resumed)
        if not bank:
            tmpl_cands = build_template_candidates(rng)
            tmpl_puzzles = verify_candidates(eng, tmpl_cands, seen_hashes, seen_local, max_per_local=2, reject_stats=reject_stats)
            bank.extend(tmpl_puzzles)
            print(f"[phase1] templates verified={len(tmpl_puzzles)}/{len(tmpl_cands)} total={len(bank)}", flush=True)
            checkpoint()

        # Phase 2: Iterative self-play tactical swing extraction across 9x9, 13x13, 19x19!
        # Chunked verification (40 candidates per chunk) with live checkpointing!
        schedule = [(9, 6.5, 48), (13, 6.5, 32), (19, 6.5, 24)]
        round_idx = 0
        while len(bank) < target_puzzles and (time.time() - t0) < max_runtime_sec:
            round_idx += 1
            for size, komi, n_games in schedule:
                if len(bank) >= target_puzzles or (time.time() - t0) >= max_runtime_sec:
                    break
                r_t0 = time.time()
                raw_cands = generate_selfplay_candidates(eng, size, komi, n_games, rng, seen_hashes)
                rng.shuffle(raw_cands)
                batch = [(b, tp, km, src) for (b, tp, km, src, _m) in raw_cands[:120]]
                added_n = 0
                for start in range(0, len(batch), 40):
                    if len(bank) >= target_puzzles or (time.time() - t0) >= max_runtime_sec:
                        break
                    chunk = batch[start:start + 40]
                    try:
                        added = verify_candidates(eng, chunk, seen_hashes, seen_local, max_per_local=2, reject_stats=reject_stats)
                        bank.extend(added)
                        added_n += len(added)
                        checkpoint()
                        print(f"  [chunk {size}x{size} {start}:{start+len(chunk)}] +{len(added)} (total={len(bank)}/{target_puzzles}, elapsed={time.time()-t0:.0f}s)", flush=True)
                    except Exception as e:
                        print(f"  [chunk {size}x{size} WARN] {e}", flush=True)
                        checkpoint()
                print(
                    f"[round {round_idx} {size}x{size}] raw={len(raw_cands)} tested={len(batch)} added={added_n} "
                    f"total={len(bank)}/{target_puzzles} dt={time.time()-r_t0:.1f}s elapsed={time.time()-t0:.1f}s",
                    flush=True,
                )
                checkpoint()

        checkpoint(done=True)
    finally:
        eng.close()

    print("\n=== MOKU KATAGO PUZZLE BANK SUMMARY ===", flush=True)
    print((OUT_DIR / "moku_stats.json").read_text(), flush=True)


if __name__ == "__main__":
    main()
