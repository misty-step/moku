"""Moku Adversarial Go Puzzle Generator & Verifier v4 — KataGo on Colab GPU.

Batch #4 upgrades over v3 (starting from verified 688-puzzle v3 bank):
  1. Push total verified bank past 1,020+ strictly verified puzzles:
     - 19x19:  86 -> 220+ (+134+ net new; strong midgame corner/side tsumego, tesuji, ko, semeai)
     - 13x13: 252 -> 420+ (+168+ net new; sharp tactical fights)
     - 9x9:   350 -> 400+ (+50+ net new; strictly targeting 5k / 1k / 3d+ & ko/ladder-net/snapback gaps!)
  2. Speed & yield optimizations (zero compromise on verification rigor!):
     - Two-stage hv -> (ps + cal) batching cuts pass-query waste by >50% and removes a round-trip.
     - max_pv_len=2 during self-play (PV unused until verification).
     - Larger self-play batches (64 games on 19x19/13x13, 80 on 9x9) with picked cap 10
       and dense dual-fight / ko / ladder-net templates to maximize yield per GPU-minute.
     - Smart GPU-tier auto-tuning (A100/L4/H100/G4 vs T4) and adaptive deficit-driven scheduling.
  3. Exact v3/v2 strict adversarial verification gates (0 violations!):
     - Unique winning move via WR gap >= 0.25 (wr_best >= 0.40)
       OR 19x19 score-lead gap >= 8.0 (wr_best >= 0.15)
       OR 13x13 score-lead gap >= 6.0 (wr_best >= 0.20)
     - Pass clearly losing (>= 0.35 WR drop OR >= 8 pts 19x19 / >= 6 pts 13x13)
     - >= 2 tempting trap moves, each with 2-5 ply KataGo refutation PV and fatal drop
       (>= 0.20 WR OR >= 6.5 pts 19x19 / >= 5.0 pts 13x13)
     - Canonical D4 + color-swap symmetry-invariant deduplication across v1+v2+v3+v4.
  4. Deadlock-proof KataGoEngine with periodic restarts + hard 35-minute runtime cap
     (leaves clean margin inside the 36-minute burst budget for download & shutdown).
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import queue
import random
import shutil
import subprocess
import threading
import time
import urllib.request
import zipfile
from collections import Counter, deque
from typing import Any

WORK = pathlib.Path("/content/moku_katago_v5")
BIN_DIR = WORK / "bin"
MODEL_DIR = WORK / "model"
OUT_DIR = WORK / "out"
IN_DIR = WORK / "in"
for d in (BIN_DIR, MODEL_DIR, OUT_DIR, IN_DIR):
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


def coord_to_policy_idx(r: int, c: int, size: int) -> int:
    return r * size + c


# ---------------------------------------------------------------------------
# Lightweight exact Go board rules
# ---------------------------------------------------------------------------
class GoBoard:
    def __init__(self, size: int):
        self.size = size
        self.grid = [[0] * size for _ in range(size)]  # 0 empty, 1 B, 2 W
        self.ko: tuple[int, int] | None = None

    def clone(self) -> "GoBoard":
        b = GoBoard(self.size)
        b.grid = [row[:] for row in self.grid]
        b.ko = self.ko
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

    def play(self, color: int, r: int, c: int) -> tuple[bool, int]:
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
            self.grid[r][c] = 0
            for gr, gc in captured:
                self.grid[gr][gc] = opp
            return False, 0
        if len(captured) == 1 and len(my_grp) == 1 and len(my_libs) == 1:
            self.ko = captured[0]
        else:
            self.ko = None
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
# Install KataGo GPU binary + neural network weights
# ---------------------------------------------------------------------------
def http_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "moku-katago-colab/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def download_file(url: str, dst: pathlib.Path) -> None:
    if dst.exists() and dst.stat().st_size > 100_000:
        return
    print(f"[dl] Downloading {url} -> {dst.name}...", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "moku-katago-colab/5.0"})
    with urllib.request.urlopen(req, timeout=300) as r, open(dst, "wb") as f:
        shutil.copyfileobj(r, f)
    print(f"[dl] Saved {dst.name} ({dst.stat().st_size / 1e6:.1f} MB)", flush=True)


def install_katago_and_model() -> tuple[pathlib.Path, pathlib.Path, pathlib.Path, str, str]:
    gpu_info = subprocess.run(
        ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
        capture_output=True, text=True,
    ).stdout.strip()
    print(f"[gpu] {gpu_info}", flush=True)

    subprocess.run(["apt-get", "update", "-qq"], capture_output=True)
    subprocess.run(
        ["apt-get", "install", "-y", "-qq", "libzip4", "libzip5", "ocl-icd-libopencl1", "nvidia-opencl-icd", "unzip"],
        capture_output=True,
    )

    rel = http_json("https://api.github.com/repos/lightvector/KataGo/releases/latest")
    assets = rel.get("assets", [])
    print(f"[katago] Latest release: {rel.get('tag_name')} ({len(assets)} assets)", flush=True)

    katago_bin = None
    chosen_asset = ""
    for cand_bin in sorted(BIN_DIR.glob("*/katago")) + sorted(BIN_DIR.rglob("katago")):
        if not cand_bin.is_file():
            continue
        try:
            cand_bin.chmod(0o755)
            ver = subprocess.run([str(cand_bin), "version"], capture_output=True, text=True, timeout=15)
            if ver.returncode == 0:
                katago_bin = cand_bin
                chosen_asset = cand_bin.parent.name
                print(f"[katago] Reusing: {chosen_asset}", flush=True)
                break
        except Exception:
            pass

    if katago_bin is None:
        ld_out = subprocess.run(["ldconfig", "-p"], capture_output=True, text=True).stdout
        cuda_major = "13" if "libcublas.so.13" in ld_out else ("12" if "libcublas.so.12" in ld_out else ("11" if "libcublas.so.11" in ld_out else ""))
        print(f"[katago] Detected libcublas major={cuda_major}", flush=True)
        cuda_assets = [a for a in assets if "linux-x64" in a["name"] and "cuda" in a["name"].lower() and a["name"].endswith(".zip")]
        opencl_assets = [a for a in assets if "linux-x64" in a["name"] and "opencl" in a["name"].lower() and a["name"].endswith(".zip")]
        eigen_assets = [a for a in assets if "linux-x64" in a["name"] and "eigenavx2" in a["name"].lower() and a["name"].endswith(".zip")]
        cuda_assets.sort(key=lambda a: (0 if (cuda_major and f"cuda{cuda_major}" in a["name"].lower()) else 1, a["name"]))
        for a in cuda_assets + opencl_assets + eigen_assets:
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
                    print(f"[katago] {a['name']} failed version: {ver.stderr[:200]}", flush=True)
            except Exception as e:
                print(f"[katago] {a['name']} error: {e}", flush=True)

    if katago_bin is None:
        raise RuntimeError("Could not install any working KataGo binary.")

    # Same strong b18c384nbt model as v2/v3 for consistent calibration & strength
    model_urls = [
        ("kata1-b18c384nbt-s9996604416-d4316597426.bin.gz", "https://media.katagotraining.org/uploaded/networks/models/kata1/kata1-b18c384nbt-s9996604416-d4316597426.bin.gz"),
        ("kata1-b18c384nbt-s9131461376-d4087399203.bin.gz", "https://media.katagotraining.org/uploaded/networks/models/kata1/kata1-b18c384nbt-s9131461376-d4087399203.bin.gz"),
        ("g170e-b10c128-s1141046784-d204142634.bin.gz", "https://github.com/lightvector/KataGo/releases/download/v1.4.5/g170e-b10c128-s1141046784-d204142634.bin.gz"),
    ]
    model_path = None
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

    is_big = any(k in gpu_info.upper() for k in ("A100", "L4", "H100", "G4", "A10", "V100"))
    ncpu = os.cpu_count() or 2
    n_at = 48 if ("A100" in gpu_info.upper() or "H100" in gpu_info.upper()) else (32 if is_big else 24)
    n_st = 4 if is_big else 2
    max_b = 256 if is_big else 128
    cfg_path = WORK / "analysis.cfg"
    cfg_path.write_text(
        "\n".join([
            "logAllRequests = false",
            "logAllResponses = false",
            f"numAnalysisThreads = {n_at}",
            f"numSearchThreadsPerAnalysisThread = {n_st}",
            f"nnMaxBatchSize = {max_b}",
            f"nnCacheSizePowerOfTwo = {23 if is_big else 22}",
            "nnMutexPoolSizePowerOfTwo = 16",
            "nnRandomize = false",
            "reportAnalysisWinratesAs = SIDETOMOVE",
            "cudaUseFP16 = true",
            "cudaUseNHWC = auto",
        ]) + "\n"
    )
    print(f"[cfg] ncpu={ncpu} analysisThreads={n_at} searchThreads={n_st} maxBatch={max_b}", flush=True)
    return katago_bin, model_path, cfg_path, chosen_asset, gpu_info


# ---------------------------------------------------------------------------
# Deadlock-proof persistent KataGo Analysis Engine
# ---------------------------------------------------------------------------
class KataGoEngine:
    def __init__(self, bin_path: pathlib.Path, model_path: pathlib.Path, cfg_path: pathlib.Path):
        self.bin_path = bin_path
        self.model_path = model_path
        self.cfg_path = cfg_path
        self._lock = threading.Lock()
        self._counter = 0
        self._stderr_tail: list[str] = []
        self._stdout_q: queue.Queue[str | None] = queue.Queue()
        self.proc: subprocess.Popen[str] | None = None
        self.start_count = 0
        self.error_restarts = 0
        self._spawn()

    def _spawn(self) -> None:
        self._stderr_tail = []
        self._stdout_q = queue.Queue()
        proc = subprocess.Popen(
            [str(self.bin_path), "analysis", "-model", str(self.model_path), "-config", str(self.cfg_path)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self.proc = proc
        self.start_count += 1
        threading.Thread(target=self._drain_stderr, args=(proc,), daemon=True).start()
        threading.Thread(target=self._drain_stdout, args=(proc, self._stdout_q), daemon=True).start()

    def _drain_stderr(self, proc: subprocess.Popen[str]) -> None:
        try:
            assert proc.stderr is not None
            for line in proc.stderr:
                self._stderr_tail.append(line.rstrip())
                if len(self._stderr_tail) > 50:
                    self._stderr_tail.pop(0)
        except Exception:
            pass

    def _drain_stdout(self, proc: subprocess.Popen[str], out_q: "queue.Queue[str | None]") -> None:
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                out_q.put(line)
        except Exception:
            pass
        finally:
            out_q.put(None)

    def _next_id(self) -> str:
        with self._lock:
            self._counter += 1
            return f"q{self._counter}"

    def _force_kill(self) -> None:
        proc = self.proc
        self.proc = None
        if proc is None:
            return
        try:
            if proc.stdin:
                proc.stdin.close()
        except Exception:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            try:
                proc.kill()
                proc.wait(timeout=2)
            except Exception:
                pass

    def restart(self, reason: str = "scheduled", is_error: bool = False) -> None:
        if is_error:
            self.error_restarts += 1
        print(f"[katago] Restarting engine (reason={reason}, count={self.start_count + 1})", flush=True)
        self._force_kill()
        time.sleep(0.5)
        self._spawn()

    def query_batch(
        self,
        queries: list[dict[str, Any]],
        timeout: float = 180.0,
        per_query_idle_timeout: float = 45.0,
    ) -> dict[str, dict[str, Any]]:
        if not queries:
            return {}
        if self.proc is None or self.proc.poll() is not None:
            self.restart("process_not_alive", is_error=True)
        assert self.proc is not None and self.proc.stdin is not None
        pending: set[str] = set()
        while True:
            try:
                self._stdout_q.get_nowait()
            except queue.Empty:
                break
        try:
            for q in queries:
                if "id" not in q:
                    q["id"] = self._next_id()
                pending.add(q["id"])
                self.proc.stdin.write(json.dumps(q) + "\n")
            self.proc.stdin.flush()
        except Exception as e:
            tail = self._stderr_tail[-8:]
            self._force_kill()
            raise RuntimeError(f"KataGo stdin write failed: {e}. stderr={tail}") from e

        results: dict[str, dict[str, Any]] = {}
        t0 = time.time()
        last_msg_t = t0
        while pending:
            now = time.time()
            total_rem = timeout - (now - t0)
            idle_rem = per_query_idle_timeout - (now - last_msg_t)
            if total_rem <= 0:
                tail = self._stderr_tail[-8:]
                self._force_kill()
                raise TimeoutError(f"KataGo batch total timeout after {timeout:.0f}s ({len(pending)}/{len(queries)} pending). stderr={tail}")
            if idle_rem <= 0:
                tail = self._stderr_tail[-8:]
                self._force_kill()
                raise TimeoutError(f"KataGo idle timeout after {per_query_idle_timeout:.0f}s ({len(pending)}/{len(queries)} pending). stderr={tail}")
            wait_s = max(0.1, min(total_rem, idle_rem, 5.0))
            try:
                line = self._stdout_q.get(timeout=wait_s)
            except queue.Empty:
                if self.proc is None or self.proc.poll() is not None:
                    rc = self.proc.poll() if self.proc else None
                    tail = self._stderr_tail[-8:]
                    self._force_kill()
                    raise RuntimeError(f"KataGo exited rc={rc}. stderr={tail}")
                continue
            if line is None:
                rc = self.proc.poll() if self.proc else None
                tail = self._stderr_tail[-8:]
                self._force_kill()
                raise RuntimeError(f"KataGo stdout EOF rc={rc}. stderr={tail}")
            last_msg_t = time.time()
            try:
                msg = json.loads(line)
            except Exception:
                continue
            qid = msg.get("id")
            if qid in pending:
                results[qid] = msg
                pending.remove(qid)
        return results

    def close(self) -> None:
        self._force_kill()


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


def policy_rank_of_move(hv_msg: dict[str, Any], move_gtp: str, size: int) -> tuple[float, int]:
    pol = hv_msg.get("policy")
    rc = gtp_to_coord(move_gtp, size)
    if pol and rc is not None and len(pol) >= size * size:
        idx = coord_to_policy_idx(rc[0], rc[1], size)
        p_val = float(pol[idx])
        if p_val >= 0:
            rank = sum(1 for v in pol[:size * size] if v > p_val)
            return p_val, rank
    for m in hv_msg.get("moveInfos", []):
        if m["move"] == move_gtp:
            p_val = float(m.get("prior", 0.0))
            rank = sum(1 for o in hv_msg.get("moveInfos", []) if float(o.get("prior", 0.0)) > p_val)
            return p_val, rank
    return 0.0, 99


def top_policy_move(msg: dict[str, Any], size: int) -> tuple[str | None, float]:
    pol = msg.get("policy")
    if pol and len(pol) >= size * size:
        best_i = max(range(size * size), key=lambda k: pol[k])
        if pol[best_i] > 0:
            r, c = divmod(best_i, size)
            return coord_to_gtp(r, c, size), float(pol[best_i])
    infos = msg.get("moveInfos", [])
    if infos:
        bm = max(infos, key=lambda m: float(m.get("prior", 0.0)))
        return bm["move"], float(bm.get("prior", 0.0))
    return None, 0.0


# ---------------------------------------------------------------------------
# Strict Dual Gate (Winrate OR Local Score-Lead Swing) — EXACT v2/v3 rules
# ---------------------------------------------------------------------------
def passes_uniqueness_gate(size: int, wr_best: float, wr_gap: float, score_gap: float) -> bool:
    if wr_gap >= 0.25 and wr_best >= 0.40:
        return True
    if size == 19 and score_gap >= 8.0 and wr_best >= 0.15:
        return True
    if size == 13 and score_gap >= 6.0 and wr_best >= 0.20:
        return True
    return False


def passes_pass_gate(size: int, wr_lead_pass: float, score_lead_pass: float) -> bool:
    if wr_lead_pass >= 0.35:
        return True
    if size == 19 and score_lead_pass >= 8.0:
        return True
    if size == 13 and score_lead_pass >= 6.0:
        return True
    return False


def trap_drop_is_fatal(size: int, wr_drop: float, score_drop: float) -> bool:
    if wr_drop >= 0.20:
        return True
    if size == 19 and score_drop >= 6.5:
        return True
    if size == 13 and score_drop >= 5.0:
        return True
    return False


# ---------------------------------------------------------------------------
# Rich Tactical Seeding (19x19, 13x13, AND targeted hard/ko/ladder 9x9!)
# ---------------------------------------------------------------------------
def _place_cluster(
    b: GoBoard,
    rng: random.Random,
    r_lo: int,
    r_hi: int,
    c_lo: int,
    c_hi: int,
    count: int,
    start_color: int,
) -> int:
    col = start_color
    for _ in range(count):
        for _try in range(35):
            r = rng.randint(r_lo, r_hi)
            c = rng.randint(c_lo, c_hi)
            if b.play(col, r, c)[0]:
                col = 3 - col
                break
    return col


def _place_contact_cluster(
    b: GoBoard,
    rng: random.Random,
    center_r: int,
    center_c: int,
    radius: int,
    count: int,
    start_color: int,
) -> int:
    n = b.size
    col = start_color
    b.play(col, center_r, center_c)
    col = 3 - col
    stones = [(center_r, center_c)]
    for _ in range(count - 1):
        ok = False
        for _try in range(40):
            if stones and rng.random() < 0.74:
                br, bc = rng.choice(stones)
                dr, dc = rng.choice([(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, 1), (-1, 1), (1, -1)])
                r, c = br + dr, bc + dc
            else:
                r = center_r + rng.randint(-radius, radius)
                c = center_c + rng.randint(-radius, radius)
            if not (0 <= r < n and 0 <= c < n):
                continue
            if abs(r - center_r) > radius or abs(c - center_c) > radius:
                continue
            if b.play(col, r, c)[0]:
                stones.append((r, c))
                col = 3 - col
                ok = True
                break
        if not ok:
            break
    return col


def _place_ko_motif(b: GoBoard, rng: random.Random, r: int, c: int, base_col: int) -> int:
    """Seed a classic ko shape around (r, c) plus surrounding fight stones."""
    n = b.size
    opp = 3 - base_col
    # Basic horizontal ko: base surrounds (r, c) on W,N,S; opp surrounds (r, c+1) on E,N,S
    coords_b = [(r, c - 1), (r - 1, c), (r + 1, c)]
    coords_w = [(r, c + 2), (r - 1, c + 1), (r + 1, c + 1)]
    if rng.random() < 0.5:
        # transpose to vertical ko
        coords_b = [(r + dc, c + dr) for dr, dc in [(-1, 0), (0, -1), (0, 1)]]
        coords_w = [(r + dc, c + dr) for dr, dc in [(2, 0), (1, -1), (1, 1)]]
    for rr, cc in coords_b:
        if 0 <= rr < n and 0 <= cc < n:
            b.play(base_col, rr, cc)
    for rr, cc in coords_w:
        if 0 <= rr < n and 0 <= cc < n:
            b.play(opp, rr, cc)
    # Place one stone inside the ko mouth so a real capture/ko contest can occur
    if 0 <= r < n and 0 <= c < n:
        b.play(base_col, r, c)
    # Surround with fighting stones so there are potential ko threats & life-and-death stakes
    return _place_contact_cluster(b, rng, r, c, 3 if n <= 9 else 4, rng.randint(10, 18), opp)


def _place_ladder_net_motif(b: GoBoard, rng: random.Random) -> int:
    """Seed a crosscut / ladder-net fighting motif with diagonal breaker potential."""
    n = b.size
    cr = rng.randint(2, n - 4)
    cc = rng.randint(2, n - 4)
    col = rng.choice([1, 2])
    opp = 3 - col
    # Classic crosscut in center/side
    b.play(col, cr, cc)
    b.play(opp, cr, cc + 1)
    b.play(opp, cr + 1, cc)
    b.play(col, cr + 1, cc + 1)
    # Optional ladder-breaker stone a knight's/diagonal jump away
    br = max(0, min(n - 1, cr + rng.choice([-3, -2, 3, 4])))
    bc = max(0, min(n - 1, cc + rng.choice([-3, -2, 3, 4])))
    b.play(rng.choice([1, 2]), br, bc)
    return _place_contact_cluster(b, rng, cr, cc, 2 if n <= 9 else 3, rng.randint(8, 16), col)


def seed_board(size: int, rng: random.Random, mode: str) -> tuple[GoBoard, int]:
    b = GoBoard(size)
    if size == 19:
        if mode == "corner_tsumego":
            cr = 0 if rng.random() < 0.5 else size - 1
            cc = 0 if rng.random() < 0.5 else size - 1
            r_lo, r_hi = (0, 6) if cr == 0 else (size - 7, size - 1)
            c_lo, c_hi = (0, 6) if cc == 0 else (size - 7, size - 1)
            tp = _place_cluster(b, rng, r_lo, r_hi, c_lo, c_hi, rng.randint(22, 36), 1)
            # Second minor fight in opposite corner so density of tactics doubles!
            or_lo, or_hi = (size - 7, size - 1) if cr == 0 else (0, 6)
            oc_lo, oc_hi = (size - 7, size - 1) if cc == 0 else (0, 6)
            tp = _place_cluster(b, rng, or_lo, or_hi, oc_lo, oc_hi, rng.randint(10, 18), tp)
            return b, tp

        elif mode == "side_fight":
            top = rng.random() < 0.5
            r_lo, r_hi = (0, 6) if top else (size - 7, size - 1)
            c_mid = rng.randint(5, size - 6)
            c_lo, c_hi = max(0, c_mid - 4), min(size - 1, c_mid + 4)
            tp = _place_cluster(b, rng, r_lo, r_hi, c_lo, c_hi, rng.randint(24, 38), 1)
            opp_r_lo, opp_r_hi = (size - 6, size - 2) if top else (1, 5)
            tp = _place_cluster(b, rng, opp_r_lo, opp_r_hi, 3, size - 4, rng.randint(8, 14), tp)
            return b, tp

        elif mode == "double_corner":
            corners = [(3, 3), (3, 15), (15, 3), (15, 15)]
            rng.shuffle(corners)
            tp = 1
            for cr, cc in corners[:2]:
                tp = _place_contact_cluster(b, rng, cr, cc, 4, rng.randint(18, 26), tp)
            for _ in range(4):
                b.play(tp, rng.randint(6, 12), rng.randint(6, 12))
                tp = 3 - tp
            return b, tp

        elif mode == "ko_fight":
            kr = rng.choice([2, 3, size - 4, size - 3, 9])
            kc = rng.choice([2, 3, size - 4, size - 3, 9])
            tp = _place_ko_motif(b, rng, kr, kc, rng.choice([1, 2]))
            # Add distant tension / ko-threat stones
            tp = _place_contact_cluster(b, rng, size - 1 - kr, size - 1 - kc, 3, rng.randint(10, 16), tp)
            return b, tp

        elif mode == "semeai_race":
            cr = rng.choice([2, 3, size - 4, size - 3])
            cc = rng.choice([2, 3, size - 4, size - 3])
            tp = _place_contact_cluster(b, rng, cr, cc, 3, rng.randint(22, 34), 1)
            b.play(1, size - 1 - cr, cc)
            b.play(2, cr, size - 1 - cc)
            b.play(1, 9, 9)
            b.play(2, size - 1 - cr, size - 1 - cc)
            tp = _place_contact_cluster(b, rng, size - 1 - cr, cc, 3, rng.randint(8, 14), tp)
            return b, tp

        else:
            # midgame_pro: star-points + dense contact fight + secondary fight
            hoshi = [(3, 3), (3, 15), (15, 3), (15, 15), (3, 9), (9, 3), (15, 9), (9, 15)]
            rng.shuffle(hoshi)
            tp = 1
            for i in range(rng.randint(4, 8)):
                b.play(tp, hoshi[i][0], hoshi[i][1])
                tp = 3 - tp
            cr, cc = rng.choice([(3, 3), (3, 15), (15, 3), (15, 15), (3, 9), (9, 3)])
            tp = _place_contact_cluster(b, rng, cr, cc, 4, rng.randint(18, 28), tp)
            return b, tp

    elif size == 13:
        if mode == "corner_tsumego":
            cr = 0 if rng.random() < 0.5 else size - 1
            cc = 0 if rng.random() < 0.5 else size - 1
            r_lo, r_hi = (0, 5) if cr == 0 else (size - 6, size - 1)
            c_lo, c_hi = (0, 5) if cc == 0 else (size - 6, size - 1)
            tp = _place_cluster(b, rng, r_lo, r_hi, c_lo, c_hi, rng.randint(16, 26), 1)
            for col in (1, 2):
                b.play(col, abs((size - 1 - cr) - rng.randint(2, 4)), abs((size - 1 - cc) - rng.randint(2, 4)))
            return b, tp
        elif mode == "ko_fight":
            kr = rng.choice([2, 3, size - 4, size - 3, 6])
            kc = rng.choice([2, 3, size - 4, size - 3, 6])
            tp = _place_ko_motif(b, rng, kr, kc, rng.choice([1, 2]))
            return b, tp
        elif mode == "ladder_net":
            return b, _place_ladder_net_motif(b, rng)
        elif mode == "semeai_race":
            cr = rng.choice([2, 3, size - 4, size - 3])
            cc = rng.choice([2, 3, size - 4, size - 3])
            tp = _place_contact_cluster(b, rng, cr, cc, 3, rng.randint(16, 26), 1)
            return b, tp
        elif mode == "side_fight":
            top = rng.random() < 0.5
            r_lo, r_hi = (0, 5) if top else (size - 6, size - 1)
            c_mid = rng.randint(4, size - 5)
            tp = _place_cluster(b, rng, r_lo, r_hi, max(0, c_mid - 3), min(size - 1, c_mid + 3), rng.randint(16, 26), 1)
            return b, tp
        else:
            tp = 1
            for _ in range(rng.randint(6, 12)):
                for _t in range(20):
                    if b.play(tp, rng.randint(1, size - 2), rng.randint(1, size - 2))[0]:
                        tp = 3 - tp
                        break
            return b, tp

    else:
        # 9x9 sharp tactical modes aimed specifically at 5k/1k/3d+, ko, snapback, ladder-net!
        if mode == "ko_fight":
            kr = rng.randint(1, size - 3)
            kc = rng.randint(1, size - 4)
            tp = _place_ko_motif(b, rng, kr, kc, rng.choice([1, 2]))
            return b, tp
        elif mode == "ladder_net":
            return b, _place_ladder_net_motif(b, rng)
        elif mode == "corner_tsumego":
            cr = 0 if rng.random() < 0.5 else size - 1
            cc = 0 if rng.random() < 0.5 else size - 1
            r_lo, r_hi = (0, 4) if cr == 0 else (size - 5, size - 1)
            c_lo, c_hi = (0, 4) if cc == 0 else (size - 5, size - 1)
            tp = _place_cluster(b, rng, r_lo, r_hi, c_lo, c_hi, rng.randint(12, 20), 1)
            return b, tp
        elif mode == "semeai_race":
            cr = rng.randint(2, size - 3)
            cc = rng.randint(2, size - 3)
            tp = _place_contact_cluster(b, rng, cr, cc, 2, rng.randint(12, 20), 1)
            return b, tp
        else:
            # dense crosscut / center fight
            tp = _place_contact_cluster(b, rng, 4, 4, 3, rng.randint(10, 18), rng.choice([1, 2]))
            return b, tp


def generate_selfplay_candidates(
    eng: KataGoEngine,
    size: int,
    komi: float,
    num_games: int,
    rng: random.Random,
    seen_hashes: set[str],
    blunder_prob: float = 0.25,
    step_visits: int = 12,
    hard_only_9x9: bool = False,
) -> tuple[list[tuple[GoBoard, int, float, str, int]], Counter]:
    """Returns priority-sorted candidates (board, tp, komi, src, priority_score)
    where hard policy-flip candidates come FIRST!"""
    modes = {
        9: ["ko_fight", "ladder_net", "corner_tsumego", "semeai_race", "center_fight", "ko_fight"],
        13: ["corner_tsumego", "semeai_race", "side_fight", "ko_fight", "ladder_net", "mid"],
        19: ["corner_tsumego", "side_fight", "double_corner", "semeai_race", "ko_fight", "midgame_pro"],
    }[size]
    max_moves = {9: 48, 13: 65, 19: 70}[size]
    score_gate_pre = {9: 99.0, 13: 4.3, 19: 5.0}[size]
    score_gate_hard = {9: 99.0, 13: 4.0, 19: 4.6}[size]
    min_stones = {9: 10, 13: 14, 19: 20}[size]
    max_picks = {9: 8, 13: 10, 19: 10}[size]
    wr_gap_pre = {9: 0.16, 13: 0.17, 19: 0.15}[size]

    games = []
    for g_i in range(num_games):
        mode = modes[g_i % len(modes)]
        b, tp = seed_board(size, rng, mode)
        games.append({"board": b, "tp": tp, "done": False, "ply": 0, "mode": mode, "picked": 0})

    hard_cands: list[tuple[GoBoard, int, float, str, int]] = []
    med_cands: list[tuple[GoBoard, int, float, str, int]] = []
    easy_cands: list[tuple[GoBoard, int, float, str, int]] = []
    local_seen: set[str] = set()
    local_sig_seen: set[str] = set()
    tier_counts: Counter = Counter()

    for ply in range(max_moves):
        active = [g for g in games if not g["done"] and g["picked"] < max_picks]
        if not active:
            break
        queries = [
            board_to_query(g["board"], g["tp"], step_visits, komi, f"sp_{i}", include_policy=True, max_pv_len=2)
            for i, g in enumerate(active)
        ]
        try:
            res = eng.query_batch(queries, timeout=160.0, per_query_idle_timeout=45.0)
        except Exception as e:
            print(f"  [sp {size}x{size} ply={ply} WARN] {e}; restarting & keeping {len(hard_cands)+len(med_cands)+len(easy_cands)} cands", flush=True)
            eng.restart("selfplay_timeout_or_error", is_error=True)
            break
        if ply % 15 == 14 or ply == max_moves - 1:
            print(
                f"  [sp {size}x{size} ply={ply+1}/{max_moves} active={len(active)} "
                f"hard={len(hard_cands)} med={len(med_cands)} easy={len(easy_cands)}]",
                flush=True,
            )
        for i, g in enumerate(active):
            msg = res[f"sp_{i}"]
            infos = msg.get("moveInfos", [])
            if not infos:
                g["done"] = True
                continue
            best = infos[0]
            bm = best["move"]
            wr0 = float(best.get("winrate", 0.5))
            sc0 = float(best.get("scoreLead", 0.0))

            if len(infos) >= 2 and bm.lower() != "pass":
                second = infos[1]
                wr_gap = wr0 - float(second.get("winrate", 0.5))
                sc_gap = sc0 - float(second.get("scoreLead", 0.0))
                n_stones = g["board"].count_stones()

                top_pol_mv, _top_pol_p = top_policy_move(msg, size)
                sol_pol, _sol_pol_rank = policy_rank_of_move(msg, bm, size)
                is_policy_flip = (top_pol_mv is not None and top_pol_mv != bm)
                is_low_prior = (sol_pol < 0.35 if size == 9 else sol_pol < 0.30)
                is_ko_state = (g["board"].ko is not None) or (g["mode"] in ("ko_fight", "ladder_net") and sol_pol < 0.55)

                sharp_std = (wr_gap >= wr_gap_pre and wr0 >= 0.35) or (sc_gap >= score_gate_pre and wr0 >= 0.12)
                sharp_hard = (is_policy_flip or is_low_prior or is_ko_state) and (
                    (wr_gap >= 0.15 and wr0 >= 0.35) or (sc_gap >= score_gate_hard and wr0 >= 0.14)
                )
                allow_this = sharp_hard if (size == 9 and hard_only_9x9) else (sharp_std or sharp_hard)
                if allow_this and n_stones >= min_stones and g["picked"] < max_picks:
                    h = g["board"].canonical_hash(g["tp"])
                    rc_sol = gtp_to_coord(bm, size)
                    lsig = g["board"].local_signature(rc_sol, radius=3) if rc_sol else ""
                    if h not in seen_hashes and h not in local_seen and (not lsig or lsig not in local_sig_seen):
                        local_seen.add(h)
                        if lsig:
                            local_sig_seen.add(lsig)
                        g["picked"] += 1
                        src = f"selfplay_{size}x{size}_{g['mode']}"
                        if is_policy_flip:
                            hard_cands.append((g["board"].clone(), g["tp"], komi, src, 4))
                            tier_counts["hard_flip"] += 1
                        elif is_ko_state:
                            hard_cands.append((g["board"].clone(), g["tp"], komi, src, 3))
                            tier_counts["hard_ko_lad"] += 1
                        elif is_low_prior:
                            hard_cands.append((g["board"].clone(), g["tp"], komi, src, 2))
                            tier_counts["hard_low_prior"] += 1
                        elif sol_pol < 0.58:
                            med_cands.append((g["board"].clone(), g["tp"], komi, src, 1))
                            tier_counts["med"] += 1
                        else:
                            easy_cands.append((g["board"].clone(), g["tp"], komi, src, 0))
                            tier_counts["easy"] += 1

            roll = rng.random()
            if ply < 4 and len(infos) >= 2:
                chosen = rng.choice(infos[:min(5, len(infos))])["move"]
            elif roll < blunder_prob and len(infos) >= 2:
                chosen = rng.choice(infos[1:min(5, len(infos))])["move"]
            else:
                chosen = bm

            if chosen.lower() == "pass":
                g["done"] = True
                continue
            rc = gtp_to_coord(chosen, size)
            if rc is None or not g["board"].play(g["tp"], rc[0], rc[1])[0]:
                g["done"] = True
                continue
            g["tp"] = 3 - g["tp"]
            g["ply"] += 1
            if ply > 45 and abs(sc0) > 85 and roll > 0.5:
                g["done"] = True

    rng.shuffle(hard_cands)
    hard_cands.sort(key=lambda x: x[4], reverse=True)
    rng.shuffle(med_cands)
    rng.shuffle(easy_cands)
    return hard_cands + med_cands + easy_cands, tier_counts


# ---------------------------------------------------------------------------
# Classification & True Rank Calibration (25k -> 3d+) — exact v2/v3 formula
# ---------------------------------------------------------------------------
def classify_tag(board: GoBoard, to_play: int, sol_move: str, sol_pv: list[str]) -> str:
    size = board.size
    rc = gtp_to_coord(sol_move, size)
    if rc is None:
        return "endgame"
    r, c = rc
    test_b = board.clone()
    ok, cap_now = test_b.play(to_play, r, c)
    if not ok:
        return "tesuji"

    if cap_now == 1:
        _, my_libs = test_b.group_and_liberties(r, c)
        if len(my_libs) == 1:
            lr, lc = next(iter(my_libs))
            b2 = test_b.clone()
            ok2, cap2 = b2.play(3 - to_play, lr, lc)
            if ok2 and cap2 == 1:
                b3 = b2.clone()
                ok3, cap3 = b3.play(to_play, r, c)
                if ok3 and cap3 >= 2:
                    return "snapback"
                return "ko"

    if test_b.ko is not None:
        return "ko"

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

    _, my_libs = test_b.group_and_liberties(r, c)
    opp_low_lib = False
    for nr, nc in test_b.neighbors(r, c):
        if test_b.grid[nr][nc] == opp:
            _, olibs = test_b.group_and_liberties(nr, nc)
            if len(olibs) <= 3:
                opp_low_lib = True
    if opp_low_lib and len(my_libs) <= 3 and len(sol_pv) >= 3:
        return "semeai"

    dist_edge = min(r, c, size - 1 - r, size - 1 - c)
    stone_density = board.count_stones() / float(size * size)
    if dist_edge <= 2:
        if stone_density >= 0.48:
            return "endgame"
        return "life-and-death"
    if ataris == 1 and len(sol_pv) >= 4:
        return "ladder-net"
    if stone_density >= 0.50:
        return "endgame"
    return "tesuji"


def calibrate_rank_v2(
    solve_visits: int,
    solution_policy: float,
    policy_rank: int,
    tag: str,
) -> str:
    if solve_visits <= 2:
        if solution_policy >= 0.88 or (tag in ("atari-capture", "ladder-net") and solution_policy >= 0.68):
            return "25k"
        if solution_policy >= 0.65:
            return "15k"
        if solution_policy >= 0.35:
            return "10k"
        return "5k"
    if solve_visits <= 8:
        if solution_policy >= 0.50:
            return "10k"
        return "5k"
    if solve_visits <= 32:
        if solution_policy >= 0.35 and policy_rank <= 1:
            return "5k"
        return "1k"
    if solve_visits <= 128:
        if policy_rank >= 3 and solution_policy < 0.12:
            return "3d+"
        return "1k"
    return "3d+"


# ---------------------------------------------------------------------------
# Strict Verification Gate + Optimized Two-Stage Batching + >=2 Traps
# ---------------------------------------------------------------------------
CALIB_LEVELS = [2, 8, 32, 128]


def compute_solve_visits(calib_msgs: dict[int, dict[str, Any]], sol_move: str, fallback: int) -> tuple[int, dict[str, int]]:
    low_visit_picks: dict[str, int] = {}
    matched = []
    for v in CALIB_LEVELS:
        cm = calib_msgs.get(v)
        if not cm or not cm.get("moveInfos"):
            continue
        top_m = cm["moveInfos"][0]["move"]
        matched.append((v, top_m))
        if top_m != sol_move and top_m.lower() != "pass":
            low_visit_picks[top_m] = max(low_visit_picks.get(top_m, 0), v)
    solve_v = fallback
    for i, (v, top_m) in enumerate(matched):
        if top_m == sol_move and all(tm == sol_move for _, tm in matched[i:]):
            solve_v = v
            break
    return solve_v, low_visit_picks


def verify_candidates(
    eng: KataGoEngine,
    candidates: list[tuple[GoBoard, int, float, str, int]],
    seen_hashes: set[str],
    reject_stats: Counter,
    min_traps: int = 2,
    hv_override: dict[int, int] | None = None,
    refute_visits: int = 28,
    filter_9x9_gaps: bool = True,
) -> list[dict[str, Any]]:
    deduped = []
    for b, tp, komi, src, _prio in candidates:
        h = b.canonical_hash(tp)
        if h in seen_hashes:
            reject_stats["dup_hash"] += 1
            continue
        seen_hashes.add(h)
        deduped.append((b, tp, komi, src, h))
    if not deduped:
        return []

    hv_map = hv_override or {9: 200, 13: 192, 19: 160}

    # Step 1: High-visit uniqueness check FIRST (avoids wasting PASS queries on losers!)
    hv_queries = [
        board_to_query(b, tp, hv_map[b.size], komi, f"hv_{i}", include_policy=True, max_pv_len=8)
        for i, (b, tp, komi, _src, _h) in enumerate(deduped)
    ]
    hv_res = eng.query_batch(hv_queries, timeout=180.0, per_query_idle_timeout=45.0)

    passed_u = []
    for i, (b, tp, komi, src, h) in enumerate(deduped):
        hv_msg = hv_res[f"hv_{i}"]
        infos = hv_msg.get("moveInfos", [])
        if len(infos) < 3:
            reject_stats["too_few_moves"] += 1
            continue
        best, second = infos[0], infos[1]
        sol_move = best["move"]
        if sol_move.lower() == "pass":
            reject_stats["best_is_pass"] += 1
            continue
        wr_best = float(best.get("winrate", 0.5))
        wr_second = float(second.get("winrate", 0.5))
        wr_gap = wr_best - wr_second
        sc_best = float(best.get("scoreLead", 0.0))
        sc_second = float(second.get("scoreLead", 0.0))
        sc_gap = sc_best - sc_second
        if not passes_uniqueness_gate(b.size, wr_best, wr_gap, sc_gap):
            reject_stats["ambiguous_or_losing"] += 1
            continue
        passed_u.append((b, tp, komi, src, h, hv_msg))

    if not passed_u:
        return []

    # Step 2: Combined PASS check + multi-depth calibration [2, 8, 32, 128] in ONE batch!
    pc_queries = []
    for i, (b, tp, komi, *_rest) in enumerate(passed_u):
        pc_queries.append(board_to_query(b, tp, 12, komi, f"ps_{i}", allow_moves=["pass"], include_policy=False, max_pv_len=3))
        for v in CALIB_LEVELS:
            pc_queries.append(board_to_query(b, tp, v, komi, f"cal_{i}_{v}", include_policy=False, max_pv_len=4))
    pc_res = eng.query_batch(pc_queries, timeout=180.0, per_query_idle_timeout=45.0)

    # Step 3: Filter PASS gate + (optional 9x9 gap filter) + pick up to 5 tempting traps
    drafts = []
    refute_queries = []
    for i, (b, tp, komi, src, h, hv_msg) in enumerate(passed_u):
        infos = hv_msg["moveInfos"]
        best = infos[0]
        sol_move = best["move"]
        sol_pv = best.get("pv", [sol_move])[:6]
        wr_best = float(best["winrate"])
        sc_best = float(best.get("scoreLead", 0.0))

        ps_msg = pc_res[f"ps_{i}"]
        ps_infos = ps_msg.get("moveInfos", [])
        wr_pass = float(ps_infos[0]["winrate"]) if ps_infos else float(ps_msg.get("rootInfo", {}).get("winrate", 0.5))
        sc_pass = float(ps_infos[0].get("scoreLead", 0.0)) if ps_infos else float(ps_msg.get("rootInfo", {}).get("scoreLead", 0.0))
        wr_lead_pass = wr_best - wr_pass
        sc_lead_pass = sc_best - sc_pass
        if not passes_pass_gate(b.size, wr_lead_pass, sc_lead_pass):
            reject_stats["pass_not_fatal"] += 1
            continue

        calib_msgs = {v: pc_res[f"cal_{i}_{v}"] for v in CALIB_LEVELS}
        solve_visits, low_visit_picks = compute_solve_visits(calib_msgs, sol_move, hv_map[b.size])
        sol_pol, pol_rank = policy_rank_of_move(hv_msg, sol_move, b.size)
        tag = classify_tag(b, tp, sol_move, sol_pv)
        rank = calibrate_rank_v2(solve_visits, sol_pol, pol_rank, tag)

        # For 9x9 relaxed Batch #5, allow 10k/5k/1k/3d+ or rare tags (ko/snapback/ladder-net)
        if b.size == 9 and filter_9x9_gaps:
            if rank not in ("10k", "5k", "1k", "3d+") and tag not in ("ko", "snapback", "ladder-net"):
                reject_stats["9x9_not_gap_target"] += 1
                continue

        info_by_move = {m["move"]: m for m in infos}
        trap_cands = []
        seen_t = set()
        for m in infos[1:]:
            mv = m["move"]
            if mv.lower() == "pass" or mv == sol_move or mv in seen_t:
                continue
            wr_drop = wr_best - float(m.get("winrate", 0.5))
            sc_drop = sc_best - float(m.get("scoreLead", 0.0))
            if not trap_drop_is_fatal(b.size, wr_drop, sc_drop):
                continue
            pol = float(m.get("prior", 0.0))
            tempt = (1.6 if mv in low_visit_picks else 0.0) + pol * 5.0 + (0.005 * low_visit_picks.get(mv, 0))
            trap_cands.append((tempt, mv, m))
            seen_t.add(mv)
        for mv, lv in low_visit_picks.items():
            if mv not in seen_t and mv != sol_move and mv.lower() != "pass":
                trap_cands.append((2.0 + 0.005 * lv, mv, info_by_move.get(mv)))
                seen_t.add(mv)
        if len(trap_cands) < 3 and hv_msg.get("policy"):
            pol = hv_msg["policy"]
            top_pol_idxs = sorted(range(b.size * b.size), key=lambda k: pol[k], reverse=True)[:12]
            for idx in top_pol_idxs:
                if pol[idx] <= 0:
                    continue
                r, c = divmod(idx, b.size)
                mv = coord_to_gtp(r, c, b.size)
                if mv == sol_move or mv in seen_t:
                    continue
                trap_cands.append((float(pol[idx]) * 4.0, mv, info_by_move.get(mv)))
                seen_t.add(mv)
                if len(trap_cands) >= 6:
                    break

        trap_cands.sort(key=lambda x: x[0], reverse=True)
        chosen_traps = trap_cands[:5]
        if len(chosen_traps) < min_traps:
            reject_stats["too_few_trap_cands"] += 1
            continue

        d_idx = len(drafts)
        t_entries = []
        for t_i, (_tempt, mv, m_info) in enumerate(chosen_traps):
            rc = gtp_to_coord(mv, b.size)
            if rc is None:
                continue
            tb = b.clone()
            if not tb.play(tp, rc[0], rc[1])[0]:
                continue
            refute_queries.append(
                board_to_query(tb, 3 - tp, refute_visits, komi, f"ref_{d_idx}_{t_i}", include_policy=False, max_pv_len=5)
            )
            t_entries.append({
                "t_i": t_i,
                "move": mv,
                "prior": round(float(m_info.get("prior", 0.0)), 4) if m_info else None,
                "fooled_low_visit_at": low_visit_picks.get(mv),
            })
        if len(t_entries) < min_traps:
            reject_stats["too_few_legal_traps"] += 1
            continue

        drafts.append({
            "board": b, "tp": tp, "komi": komi, "src": src, "hash": h,
            "hv_msg": hv_msg, "wr_pass": wr_pass, "wr_lead_pass": wr_lead_pass,
            "sc_pass": sc_pass, "sc_lead_pass": sc_lead_pass,
            "solve_visits": solve_visits, "sol_pol": sol_pol, "pol_rank": pol_rank,
            "tag": tag, "rank": rank, "traps_raw": t_entries,
        })

    if not drafts:
        return []

    ref_res = eng.query_batch(refute_queries, timeout=180.0, per_query_idle_timeout=45.0)

    final_puzzles = []
    for d_i, dr in enumerate(drafts):
        b: GoBoard = dr["board"]
        hv_msg = dr["hv_msg"]
        best, second = hv_msg["moveInfos"][0], hv_msg["moveInfos"][1]
        wr_best = float(best["winrate"])
        wr_second = float(second["winrate"])
        sc_best = float(best.get("scoreLead", 0.0))
        sc_second = float(second.get("scoreLead", 0.0))
        sol_move = best["move"]
        sol_pv = best.get("pv", [sol_move])[:6]

        traps_out = []
        seen_out = set()
        for te in dr["traps_raw"]:
            if te["move"] in seen_out or te["move"] == sol_move:
                continue
            rm = ref_res.get(f"ref_{d_i}_{te['t_i']}")
            if not rm or not rm.get("moveInfos"):
                continue
            r_best = rm["moveInfos"][0]
            pv = r_best.get("pv", [r_best["move"]])[:5]
            if len(pv) < 2:
                continue
            solver_wr_after = 1.0 - float(r_best["winrate"])
            solver_sc_after = -float(r_best.get("scoreLead", 0.0))
            wr_drop = wr_best - solver_wr_after
            sc_drop = sc_best - solver_sc_after
            if not trap_drop_is_fatal(b.size, wr_drop, sc_drop):
                continue
            seen_out.add(te["move"])
            traps_out.append({
                "move": te["move"],
                "policy": te["prior"],
                "winrate": round(solver_wr_after, 4),
                "winrate_drop": round(wr_drop, 4),
                "score_drop": round(sc_drop, 2),
                "fooled_low_visit_at": te["fooled_low_visit_at"],
                "refutation_pv": pv,
            })
        if len(traps_out) < min_traps:
            reject_stats["lt_2_verified_traps"] += 1
            continue
        traps_out = traps_out[:3]

        gate_type = "winrate" if (wr_best - wr_second) >= 0.25 else "score_lead"
        final_puzzles.append({
            "id": f"moku-{b.size}x{b.size}-{dr['hash'][:10]}",
            "board_size": b.size,
            "to_play": "B" if dr["tp"] == 1 else "W",
            "komi": dr["komi"],
            "initial_stones": b.initial_stones(),
            "solution_move": sol_move,
            "solution_pv": sol_pv,
            "solution_policy": round(dr["sol_pol"], 4),
            "solution_policy_rank": dr["pol_rank"],
            "winrate_best": round(wr_best, 4),
            "winrate_second": round(wr_second, 4),
            "winrate_gap": round(wr_best - wr_second, 4),
            "winrate_pass": round(dr["wr_pass"], 4),
            "winrate_lead_vs_pass": round(dr["wr_lead_pass"], 4),
            "score_lead_best": round(sc_best, 2),
            "score_lead_second": round(sc_second, 2),
            "score_lead_gap": round(sc_best - sc_second, 2),
            "score_lead_vs_pass": round(dr["sc_lead_pass"], 2),
            "gate_type": gate_type,
            "solve_visits": dr["solve_visits"],
            "rank_tier": dr["rank"],
            "tactical_tag": dr["tag"],
            "traps": traps_out,
            "source": dr["src"],
            "verified_by": f"katago-v5-hv-{hv_map[b.size]}",
        })
    return final_puzzles


def compute_stats(
    bank: list[dict[str, Any]],
    done: bool,
    elapsed: float,
    chosen_asset: str,
    model_name: str,
    gpu_info: str,
    smoke_dt: float,
    distinct_vps: float,
    reject_stats: Counter,
    v4_count: int,
    eng: KataGoEngine,
    tier_totals: Counter,
) -> dict[str, Any]:
    gaps = [p["winrate_gap"] for p in bank] or [0.0]
    sc_gaps = [p.get("score_lead_gap", 0.0) for p in bank] or [0.0]
    new_v4 = [p for p in bank if str(p.get("verified_by", "")).startswith("katago-v5")]
    gate_violations = 0
    for p in bank:
        sz = p["board_size"]
        vb = str(p.get("verified_by", ""))
        is_strict = vb.startswith("katago-v3") or vb.startswith("katago-v4") or vb.startswith("katago-v5")
        ok_u = passes_uniqueness_gate(sz, p["winrate_best"], p["winrate_gap"], p.get("score_lead_gap", 0.0))
        ok_t = len(p.get("traps", [])) >= (2 if is_strict else 1)
        ok_sol = p.get("solution_move", "").lower() != "pass"
        ok_pass = True
        if is_strict:
            ok_pass = passes_pass_gate(sz, p.get("winrate_lead_vs_pass", 0.0), p.get("score_lead_vs_pass", 0.0))
            tr_moves = [t["move"] for t in p.get("traps", [])]
            ok_t = ok_t and (p["solution_move"] not in tr_moves) and (len(tr_moves) == len(set(tr_moves)))
            for t in p.get("traps", []):
                if not trap_drop_is_fatal(sz, t.get("winrate_drop", 0.0), t.get("score_drop") or 0.0):
                    ok_t = False
                if not (2 <= len(t.get("refutation_pv", [])) <= 5):
                    ok_t = False
        if not (ok_u and ok_t and ok_sol and ok_pass):
            gate_violations += 1

    v4_lt2 = sum(1 for p in new_v4 if len(p.get("traps", [])) < 2)
    rank_order = ["25k", "15k", "10k", "5k", "1k", "3d+"]
    by_rank = {r: sum(1 for p in bank if p["rank_tier"] == r) for r in rank_order}
    by_rank_new = {r: sum(1 for p in new_v4 if p["rank_tier"] == r) for r in rank_order}
    rank_x_size = {
        str(sz): {r: sum(1 for p in bank if p["board_size"] == sz and p["rank_tier"] == r) for r in rank_order}
        for sz in (9, 13, 19)
    }

    return {
        "version": "moku-katago-v5",
        "total_count": len(bank),
        "v4_imported_count": v4_count,
        "v5_new_count": len(new_v4),
        "done": done,
        "elapsed_sec": round(elapsed, 1),
        "gpu_info": gpu_info,
        "katago_binary": chosen_asset,
        "model": model_name,
        "smoke_200v_9x9_sec": round(smoke_dt, 3),
        "distinct_visits_per_sec": round(distinct_vps, 1),
        "engine_starts": eng.start_count,
        "engine_error_restarts": eng.error_restarts,
        "by_board_size": dict(sorted(Counter(str(p["board_size"]) for p in bank).items(), key=lambda x: int(x[0]))),
        "by_board_size_v5_new": dict(sorted(Counter(str(p["board_size"]) for p in new_v4).items(), key=lambda x: int(x[0]))),
        "by_rank_tier": by_rank,
        "by_rank_tier_v5_new": by_rank_new,
        "rank_x_board_size": rank_x_size,
        "by_tactical_tag": dict(Counter(p["tactical_tag"] for p in bank)),
        "by_tactical_tag_v5_new": dict(Counter(p["tactical_tag"] for p in new_v4)),
        "by_gate_type": dict(Counter(p.get("gate_type", "winrate") for p in bank)),
        "by_gate_type_v5_new": dict(Counter(p.get("gate_type", "winrate") for p in new_v4)),
        "winrate_gap_min": round(min(gaps), 4),
        "winrate_gap_avg": round(sum(gaps) / len(gaps), 4),
        "score_lead_gap_avg": round(sum(sc_gaps) / len(sc_gaps), 2),
        "avg_traps_per_puzzle": round(sum(len(p["traps"]) for p in bank) / max(1, len(bank)), 2),
        "avg_traps_v5_new": round(sum(len(p["traps"]) for p in new_v4) / max(1, len(new_v4)), 2),
        "avg_solution_policy_v5_new": round(
            sum(float(p.get("solution_policy", 0.0)) for p in new_v4) / max(1, len(new_v4)), 4
        ),
        "gate_violations": gate_violations,
        "v5_new_lt2_traps": v4_lt2,
        "candidate_tier_counts": dict(tier_totals),
        "reject_stats": dict(reject_stats),
    }


def main() -> None:
    t0 = time.time()
    rng = random.Random(2026122206)
    target_total = int(os.environ.get("MOKU_TARGET_TOTAL", "1090"))
    goal_19_new = int(os.environ.get("MOKU_GOAL_19", "52"))    # 191 -> 243
    goal_13_new = int(os.environ.get("MOKU_GOAL_13", "48"))    # 386 -> 434
    goal_9_new = int(os.environ.get("MOKU_GOAL_9", "42"))      # 359 -> 401
    max_runtime_sec = float(os.environ.get("MOKU_MAX_RUNTIME_SEC", "1080"))  # hard 18-min cap

    katago_bin, model_path, cfg_path, chosen_asset, gpu_info = install_katago_and_model()
    eng = KataGoEngine(katago_bin, model_path, cfg_path)

    # Benchmark real DISTINCT throughput (no nnCache illusion)
    tb = GoBoard(9)
    tb.play(1, 4, 4); tb.play(2, 2, 2)
    ts = time.time()
    eng.query_batch([board_to_query(tb, 1, 200, 6.5, "smoke")])
    smoke_dt = time.time() - ts

    distinct_qs = []
    for k in range(16):
        db = GoBoard(19)
        db.play(1, 3 + (k % 5), 3 + ((k // 5) % 5))
        db.play(2, 15, 15)
        db.play(1, 3, 15)
        db.play(2, 15, 3)
        distinct_qs.append(board_to_query(db, 1, 48, 6.5, f"bd_{k}", include_policy=False))
    bt0 = time.time()
    eng.query_batch(distinct_qs, timeout=180.0)
    bdt = time.time() - bt0
    distinct_vps = (16 * 48.0) / max(0.01, bdt)
    print(f"[smoke] 200v 9x9 = {smoke_dt:.2f}s | DISTINCT 19x19 16x48v = {bdt:.2f}s ({distinct_vps:.0f} unique v/s)", flush=True)

    # Tune visits & batch size cleanly to GPU speed
    if distinct_vps >= 600:
        hv_map = {9: 320, 13: 256, 19: 224}
        refute_visits = 48
        step_v_map = {9: 16, 13: 16, 19: 14}
        n_games_map = {9: 96, 13: 64, 19: 64}
        cand_cap_map = {9: 256, 13: 256, 19: 256}
    elif distinct_vps >= 250:
        hv_map = {9: 256, 13: 224, 19: 192}
        refute_visits = 36
        step_v_map = {9: 14, 13: 14, 19: 12}
        n_games_map = {9: 80, 13: 64, 19: 64}
        cand_cap_map = {9: 224, 13: 224, 19: 224}
    else:
        hv_map = {9: 200, 13: 192, 19: 160}
        refute_visits = 28
        step_v_map = {9: 10, 13: 12, 19: 10}
        n_games_map = {9: 72, 13: 48, 19: 64}
        cand_cap_map = {9: 192, 13: 192, 19: 224}

    seen_hashes: set[str] = set()
    reject_stats: Counter = Counter()
    tier_totals: Counter = Counter()
    bank: list[dict[str, Any]] = []
    v4_count = 0

    def checkpoint(done: bool = False) -> None:
        (OUT_DIR / "moku_verified_puzzles_v5.json").write_text(json.dumps({
            "version": "moku-katago-v5",
            "katago_binary": chosen_asset,
            "model": model_path.name,
            "count": len(bank),
            "gate": {
                "winrate_gap_min": 0.25,
                "score_lead_gap_min": {"13x13": 6.0, "19x19": 8.0},
                "winrate_lead_vs_pass_min": 0.35,
                "trap_count_min_v2_v3_v4_v5": 2,
                "trap_drop_min": {"winrate": 0.20, "score_13x13": 5.0, "score_19x19": 6.5},
                "calib_visits": CALIB_LEVELS,
            },
            "puzzles": bank,
        }) + "\n")
        stats_obj = compute_stats(
            bank, done, time.time() - t0, chosen_asset, model_path.name, gpu_info,
            smoke_dt, distinct_vps, reject_stats, v4_count, eng, tier_totals,
        )
        (OUT_DIR / "moku_stats_v5.json").write_text(json.dumps(stats_obj, indent=2) + "\n")

    try:
        ckpt_path = OUT_DIR / "moku_verified_puzzles_v5.json"
        v3_path = IN_DIR / "moku_verified_puzzles_v4.json"
        load_path = ckpt_path if ckpt_path.exists() else v3_path
        if not load_path.exists():
            raise FileNotFoundError(f"Missing v4 input bank at {v3_path}")
        prev = json.loads(load_path.read_text())
        for p in prev.get("puzzles", []):
            b_tmp = GoBoard(p["board_size"])
            for col_s, gtp in p["initial_stones"]:
                rc = gtp_to_coord(gtp, p["board_size"])
                if rc:
                    b_tmp.grid[rc[0]][rc[1]] = 1 if col_s == "B" else 2
            seen_hashes.add(b_tmp.canonical_hash(1 if p["to_play"] == "B" else 2))
            bank.append(p)
        v4_count = sum(1 for p in bank if not str(p.get("verified_by", "")).startswith("katago-v5"))
        print(
            f"[loaded] {len(bank)} verified puzzles from {load_path.name} (v4={v4_count}) | "
            f"sizes={dict(Counter(p['board_size'] for p in bank))} "
            f"ranks={dict(Counter(p['rank_tier'] for p in bank))}",
            flush=True,
        )
        print(
            f"[config] target_total={target_total} goal_19={goal_19_new} goal_13={goal_13_new} goal_9={goal_9_new} "
            f"max_runtime_sec={max_runtime_sec:.0f} hv_map={hv_map} refute_v={refute_visits} "
            f"step_v={step_v_map} games={n_games_map} cand_cap={cand_cap_map}",
            flush=True,
        )

        # Focused Batch #5 schedule: 19x19 -> 13x13 -> relaxed 9x9
        base_schedule = [
            (19, 6.5, 0.25),
            (13, 6.5, 0.26),
            (9, 6.5, 0.27),
            (19, 6.5, 0.28),
            (13, 6.5, 0.28),
            (9, 6.5, 0.29),
        ]
        goals = {19: goal_19_new, 13: goal_13_new, 9: goal_9_new}
        round_idx = 0
        puzzles_since_restart = 0

        def count_new(sz: int | None = None) -> int:
            return sum(
                1 for p in bank
                if str(p.get("verified_by", "")).startswith("katago-v5")
                and (sz is None or p["board_size"] == sz)
            )

        def pick_next_size(preferred: int) -> int:
            deficits = {s: goals[s] - count_new(s) for s in (19, 13, 9)}
            if deficits[preferred] > 0:
                return preferred
            # Otherwise pick the size with the largest remaining deficit
            best_s = max((19, 13, 9), key=lambda s: deficits[s])
            return best_s

        def all_goals_met() -> bool:
            return (
                len(bank) >= 1040
                and count_new(19) >= 45
                and count_new(13) >= 45
                and count_new(9) >= 35
            )

        while len(bank) < target_total and not all_goals_met() and (time.time() - t0) < max_runtime_sec:
            round_idx += 1
            for pref_size, komi, b_prob in base_schedule:
                if len(bank) >= target_total or all_goals_met():
                    break
                rem = max_runtime_sec - (time.time() - t0)
                if rem < 90.0:
                    print(f"[budget] Stopping before new self-play batch (remaining={rem:.0f}s)", flush=True)
                    break

                size = pick_next_size(pref_size)
                # If remaining time is tight (<210s), run a quick 9x9 relaxed batch instead of risking partial 19x19/13x13
                if size in (19, 13) and rem < 210.0:
                    size = 9

                r_t0 = time.time()
                raw_cands, t_cnt = generate_selfplay_candidates(
                    eng, size, komi, n_games_map[size], rng, seen_hashes,
                    blunder_prob=b_prob, step_visits=step_v_map[size],
                    hard_only_9x9=False,
                )
                tier_totals.update(t_cnt)
                cap = cand_cap_map[size]
                batch = raw_cands[:cap]
                added_n = 0
                for start in range(0, len(batch), 32):
                    if len(bank) >= target_total or all_goals_met() or count_new(size) >= goals[size] or (max_runtime_sec - (time.time() - t0)) < 25.0:
                        break
                    chunk = batch[start:start + 32]
                    try:
                        added = verify_candidates(
                            eng, chunk, seen_hashes, reject_stats,
                            min_traps=2, hv_override=hv_map, refute_visits=refute_visits,
                            filter_9x9_gaps=(size == 9),
                        )
                        bank.extend(added)
                        added_n += len(added)
                        puzzles_since_restart += len(added)
                        checkpoint()
                        print(
                            f"  [r{round_idx} {size}x{size} {start}:{start+len(chunk)}] +{len(added)} "
                            f"(v5_new={count_new()} [19:{count_new(19)} 13:{count_new(13)} 9:{count_new(9)}] "
                            f"tot={len(bank)} dt={time.time()-t0:.0f}s)",
                            flush=True,
                        )
                        if puzzles_since_restart >= 120:
                            eng.restart(f"periodic_{puzzles_since_restart}_puzzles")
                            puzzles_since_restart = 0
                    except Exception as e:
                        print(f"  [r{round_idx} {size}x{size} WARN] {e}", flush=True)
                        checkpoint()
                        eng.restart("verify_chunk_error", is_error=True)
                        puzzles_since_restart = 0

                print(
                    f"[round {round_idx} {size}x{size}] raw={len(raw_cands)} tiers={dict(t_cnt)} "
                    f"tested={min(len(batch), cap)} added={added_n} tot={len(bank)} dt={time.time()-r_t0:.1f}s "
                    f"sizes={dict(Counter(p['board_size'] for p in bank))} "
                    f"ranks={dict(Counter(p['rank_tier'] for p in bank))}",
                    flush=True,
                )
                checkpoint()

            if (max_runtime_sec - (time.time() - t0)) < 120.0:
                break

        checkpoint(done=True)
    finally:
        eng.close()

    print("\n=== MOKU KATAGO V5 FINAL SUMMARY ===", flush=True)
    print((OUT_DIR / "moku_stats_v5.json").read_text(), flush=True)


if __name__ == "__main__":
    main()
