#!/usr/bin/env python3
"""
MIT-clean procedural generator for Chinese residential floor plans + hand-drawn paper sketches.
Produces paired (4-channel preprocessed input or RGB, 128x128 struct_mask, 128x128 room_mask)
across Beike-like color plans, B/W CAD plans, modern dark/light plans, and photographed sketches
on white/lined/grid paper with perspective warp, lighting shadows, and broken/wavy pen strokes.

Classes:
  struct_mask (uint8, 128x128):
    0: outside
    1: interior
    2: wall
    3: door (mainDoor / roomDoor / balconyDoor)
    4: window

  room_mask (uint8, 128x128, 255=ignore for blank unlabelled box sketches):
    0: outside
    1: living (living / dining / hallway)
    2: bedroom (masterBed / bedroom / study)
    3: kitchen
    4: bathroom
    5: balcony
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

TARGET_SIZE = 128

# struct_mask IDs
S_OUTSIDE = 0
S_INTERIOR = 1
S_WALL = 2
S_DOOR = 3
S_WINDOW = 4

# room_mask IDs
R_OUTSIDE = 0
R_LIVING = 1
R_BEDROOM = 2
R_KITCHEN = 3
R_BATH = 4
R_BALCONY = 5
R_IGNORE = 255


@dataclass
class RoomRect:
    kind: str  # living, masterBed, bedroom, kitchen, bath, study, balcony
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def w(self) -> float:
        return self.x2 - self.x1

    @property
    def h(self) -> float:
        return self.y2 - self.y1

    @property
    def room_class(self) -> int:
        if self.kind in ("living",):
            return R_LIVING
        if self.kind in ("masterBed", "bedroom", "study"):
            return R_BEDROOM
        if self.kind == "kitchen":
            return R_KITCHEN
        if self.kind == "bath":
            return R_BATH
        if self.kind == "balcony":
            return R_BALCONY
        return R_LIVING


@dataclass
class OpeningSeg:
    kind: str  # mainDoor, roomDoor, window, balconyDoor
    x1: float
    y1: float
    x2: float
    y2: float
    nx: float  # unit normal pointing into room/house (for swing arc)
    ny: float


@dataclass
class SyntheticPlan:
    rooms: List[RoomRect]
    openings: List[OpeningSeg]
    has_furniture: bool
    has_labels: bool
    empty_box_only: bool


def _rect_overlap_1d(a1: float, a2: float, b1: float, b2: float, min_len: float = 0.08) -> Optional[Tuple[float, float]]:
    lo = max(a1, b1)
    hi = min(a2, b2)
    if hi - lo >= min_len:
        return (lo, hi)
    return None


def _shared_wall(a: RoomRect, b: RoomRect, eps: float = 0.015) -> Optional[Tuple[float, float, float, float, float, float]]:
    """Returns (x1, y1, x2, y2, nx_to_a, ny_to_a) if rooms share a wall."""
    if abs(a.x2 - b.x1) < eps:
        ov = _rect_overlap_1d(a.y1, a.y2, b.y1, b.y2)
        if ov:
            return (a.x2, ov[0], a.x2, ov[1], -1.0, 0.0)
    if abs(b.x2 - a.x1) < eps:
        ov = _rect_overlap_1d(a.y1, a.y2, b.y1, b.y2)
        if ov:
            return (a.x1, ov[0], a.x1, ov[1], 1.0, 0.0)
    if abs(a.y2 - b.y1) < eps:
        ov = _rect_overlap_1d(a.x1, a.x2, b.x1, b.x2)
        if ov:
            return (ov[0], a.y2, ov[1], a.y2, 0.0, -1.0)
    if abs(b.y2 - a.y1) < eps:
        ov = _rect_overlap_1d(a.x1, a.x2, b.x1, b.x2)
        if ov:
            return (ov[0], a.y1, ov[1], a.y1, 0.0, 1.0)
    return None


def _clip_interior_segment(
    seg: Tuple[float, float, float, float, float, float],
    span_frac: float,
    rng: random.Random,
    center_bias: bool = False,
) -> Optional[Tuple[float, float, float, float, float, float]]:
    x1, y1, x2, y2, nx, ny = seg
    dx = x2 - x1
    dy = y2 - y1
    L = math.hypot(dx, dy)
    if L < 0.07:
        return None
    target_len = min(L * 0.72, max(0.06, span_frac))
    margin = (L - target_len) * 0.5 if center_bias else rng.uniform(0.015, max(0.016, L - target_len - 0.015))
    margin = max(0.01, min(L - target_len - 0.01, margin))
    t0 = margin / L
    t1 = (margin + target_len) / L
    return (x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1, nx, ny)


def generate_layout(rng: random.Random) -> SyntheticPlan:
    """Generates a realistic Chinese residential layout or rental unit in normalized [0, 1] box."""
    archetype = rng.choices(
        ["studio", "one_bed", "two_bed", "three_bed", "l_shape", "t_u_shape"],
        weights=[0.18, 0.22, 0.26, 0.16, 0.12, 0.06],
    )[0]

    # Normalized outer margin: 25% compact/wide-margin framing (matches architectural CAD white space)
    if rng.random() < 0.25:
        ox1 = rng.uniform(0.16, 0.30)
        oy1 = rng.uniform(0.16, 0.30)
        ox2 = rng.uniform(0.70, 0.84)
        oy2 = rng.uniform(0.70, 0.84)
    else:
        ox1 = rng.uniform(0.08, 0.18)
        oy1 = rng.uniform(0.08, 0.18)
        ox2 = rng.uniform(0.82, 0.92)
        oy2 = rng.uniform(0.82, 0.92)
    if archetype in ("studio", "one_bed"):
        if rng.random() < 0.5:
            ox1 += rng.uniform(0.03, 0.08)
            ox2 -= rng.uniform(0.03, 0.08)
        else:
            oy1 += rng.uniform(0.03, 0.07)
            oy2 -= rng.uniform(0.03, 0.07)

    W = ox2 - ox1
    H = oy2 - oy1
    rooms: List[RoomRect] = []
    openings: List[OpeningSeg] = []

    if archetype == "studio":
        # Open studio + bathroom corner + optional mini kitchen + optional balcony
        bath_left = rng.random() < 0.5
        bw = W * rng.uniform(0.28, 0.38)
        bh = H * rng.uniform(0.32, 0.44)
        bx1, bx2 = (ox1, ox1 + bw) if bath_left else (ox2 - bw, ox2)
        by1, by2 = (oy1, oy1 + bh) if rng.random() < 0.5 else (oy2 - bh, oy2)
        rooms.append(RoomRect("bath", bx1, by1, bx2, by2))
        # Living / bedroom main block(s)
        if by1 <= oy1 + 0.01:
            # bath at top corner
            if rng.random() < 0.55:
                rooms.append(RoomRect("kitchen", bx1, by2, bx2, min(oy2 - H * 0.18, by2 + H * rng.uniform(0.25, 0.36))))
                if rooms[-1].y2 < oy2 - 0.05:
                    rooms.append(RoomRect("living", bx1, rooms[-1].y2, bx2, oy2))
            else:
                rooms.append(RoomRect("living", bx1, by2, bx2, oy2))
            mx1, mx2 = (bx2, ox2) if bath_left else (ox1, bx1)
            bal_h = H * rng.uniform(0.16, 0.22) if rng.random() < 0.7 else 0.0
            rooms.append(RoomRect("masterBed", mx1, oy1, mx2, oy2 - bal_h))
            if bal_h > 0:
                rooms.append(RoomRect("balcony", mx1, oy2 - bal_h, mx2, oy2))
        else:
            rooms.append(RoomRect("living", bx1, oy1, bx2, by1))
            mx1, mx2 = (bx2, ox2) if bath_left else (ox1, bx1)
            rooms.append(RoomRect("masterBed", mx1, oy1, mx2, oy2))

    elif archetype == "one_bed":
        split_x = ox1 + W * rng.uniform(0.30, 0.40)
        split_y = oy1 + H * rng.uniform(0.36, 0.48)
        rooms.append(RoomRect("kitchen", ox1, oy1, split_x, split_y))
        rooms.append(RoomRect("bath", ox1, split_y, split_x, oy2))
        sx2 = split_x + (ox2 - split_x) * rng.uniform(0.45, 0.56)
        bal_h = H * rng.uniform(0.15, 0.22) if rng.random() < 0.8 else 0.0
        rooms.append(RoomRect("living", split_x, oy1, sx2, oy2 - bal_h))
        rooms.append(RoomRect("masterBed", sx2, oy1, ox2, oy2 - bal_h))
        if bal_h > 0:
            rooms.append(RoomRect("balcony", split_x, oy2 - bal_h, ox2, oy2))

    elif archetype == "two_bed":
        left_w = W * rng.uniform(0.28, 0.36)
        right_w = W * rng.uniform(0.28, 0.36)
        cx1 = ox1 + left_w
        cx2 = ox2 - right_w
        ky = oy1 + H * rng.uniform(0.26, 0.36)
        by = ky + H * rng.uniform(0.24, 0.32)
        rooms.append(RoomRect("kitchen", ox1, oy1, cx1, ky))
        rooms.append(RoomRect("bath", ox1, ky, cx1, by))
        rooms.append(RoomRect("bedroom", ox1, by, cx1, oy2))
        bal_h = H * rng.uniform(0.15, 0.21) if rng.random() < 0.85 else 0.0
        rooms.append(RoomRect("living", cx1, oy1, cx2, oy2 - bal_h))
        if bal_h > 0:
            rooms.append(RoomRect("balcony", cx1, oy2 - bal_h, cx2, oy2))
        if rng.random() < 0.5:
            my = oy1 + H * rng.uniform(0.46, 0.62)
            rooms.append(RoomRect("masterBed", cx2, oy1, ox2, my))
            rooms.append(RoomRect("study", cx2, my, ox2, oy2))
        else:
            rooms.append(RoomRect("masterBed", cx2, oy1, ox2, oy2))

    elif archetype == "three_bed":
        c1 = ox1 + W * rng.uniform(0.27, 0.34)
        c2 = ox2 - W * rng.uniform(0.28, 0.35)
        r1 = oy1 + H * rng.uniform(0.32, 0.40)
        r2 = oy1 + H * rng.uniform(0.62, 0.72)
        rooms.append(RoomRect("kitchen", ox1, oy1, c1, r1))
        rooms.append(RoomRect("bath", ox1, r1, c1, r2))
        rooms.append(RoomRect("bedroom", ox1, r2, c1, oy2))
        bal_h = H * rng.uniform(0.14, 0.20)
        rooms.append(RoomRect("living", c1, oy1, c2, oy2 - bal_h))
        rooms.append(RoomRect("balcony", c1, oy2 - bal_h, c2, oy2))
        mr = oy1 + H * rng.uniform(0.48, 0.58)
        rooms.append(RoomRect("bedroom", c2, oy1, ox2, mr))
        rooms.append(RoomRect("masterBed", c2, mr, ox2, oy2))

    elif archetype == "l_shape":
        # Cut one quadrant out for an explicit missing corner L-shape
        cut_right = rng.random() < 0.5
        cut_top = rng.random() < 0.65
        mid_x = ox1 + W * rng.uniform(0.45, 0.60)
        mid_y = oy1 + H * rng.uniform(0.38, 0.55)
        if cut_top and cut_right:
            kx = ox1 + (mid_x - ox1) * rng.uniform(0.42, 0.52)
            rooms.append(RoomRect("kitchen", ox1, oy1, kx, mid_y))
            rooms.append(RoomRect("bath", kx, oy1, mid_x, mid_y))
            rooms.append(RoomRect("living", ox1, mid_y, mid_x, oy2))
            rooms.append(RoomRect("masterBed", mid_x, mid_y, ox2, oy2))
        elif cut_top and not cut_right:
            kx = mid_x + (ox2 - mid_x) * rng.uniform(0.48, 0.58)
            rooms.append(RoomRect("bath", mid_x, oy1, kx, mid_y))
            rooms.append(RoomRect("kitchen", kx, oy1, ox2, mid_y))
            rooms.append(RoomRect("masterBed", ox1, mid_y, mid_x, oy2))
            rooms.append(RoomRect("living", mid_x, mid_y, ox2, oy2))
        elif not cut_top and cut_right:
            rooms.append(RoomRect("living", ox1, oy1, mid_x, mid_y))
            rooms.append(RoomRect("masterBed", mid_x, oy1, ox2, mid_y))
            kx = ox1 + (mid_x - ox1) * rng.uniform(0.45, 0.55)
            rooms.append(RoomRect("kitchen", ox1, mid_y, kx, oy2))
            rooms.append(RoomRect("bath", kx, mid_y, mid_x, oy2))
        else:
            rooms.append(RoomRect("masterBed", ox1, oy1, mid_x, mid_y))
            rooms.append(RoomRect("living", mid_x, oy1, ox2, mid_y))
            kx = mid_x + (ox2 - mid_x) * rng.uniform(0.45, 0.55)
            rooms.append(RoomRect("bath", mid_x, mid_y, kx, oy2))
            rooms.append(RoomRect("kitchen", kx, mid_y, ox2, oy2))

    else:  # t_u_shape: concave U or T floorplan
        wing_x1 = ox1 + W * rng.uniform(0.28, 0.34)
        wing_x2 = ox2 - W * rng.uniform(0.28, 0.34)
        notch_y = oy1 + H * rng.uniform(0.24, 0.35)
        rooms.append(RoomRect("bedroom", ox1, oy1, wing_x1, oy2))
        rooms.append(RoomRect("living", wing_x1, notch_y, wing_x2, oy2))
        if rng.random() < 0.65:
            bh = H * rng.uniform(0.32, 0.42)
            rooms.append(RoomRect("bath", wing_x2, oy1, ox2, oy1 + bh))
            rooms.append(RoomRect("masterBed", wing_x2, oy1 + bh, ox2, oy2))
        else:
            rooms.append(RoomRect("masterBed", wing_x2, oy1, ox2, oy2))

    # Randomly rotate layout 0/90/180/270 for full orientation diversity
    rot_k = rng.choice([0, 1, 2, 3])
    if rot_k:
        rotated_rooms: List[RoomRect] = []
        for r in rooms:
            pts = [(r.x1, r.y1), (r.x2, r.y2)]
            for _ in range(rot_k):
                pts = [(1.0 - y, x) for (x, y) in pts]
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            rotated_rooms.append(RoomRect(r.kind, min(xs), min(ys), max(xs), max(ys)))
        rooms = rotated_rooms

    # Build interior doors along shared walls connected to living (or first large room)
    hub_idx = next((i for i, r in enumerate(rooms) if r.kind == "living"), 0)
    for i in range(len(rooms)):
        for j in range(i + 1, len(rooms)):
            sh = _shared_wall(rooms[i], rooms[j])
            if not sh:
                continue
            # Prefer connecting living to non-living, or balcony to bedroom
            kinds = {rooms[i].kind, rooms[j].kind}
            if "living" in kinds or (i == hub_idx or j == hub_idx):
                if "balcony" in kinds:
                    clipped = _clip_interior_segment(sh, rng.uniform(0.14, 0.24), rng, center_bias=True)
                    if clipped:
                        openings.append(OpeningSeg("balconyDoor", *clipped))
                else:
                    clipped = _clip_interior_segment(sh, rng.uniform(0.08, 0.12), rng)
                    if clipped:
                        openings.append(OpeningSeg("roomDoor", *clipped))
            elif kinds == {"masterBed", "balcony"} or kinds == {"bedroom", "balcony"}:
                clipped = _clip_interior_segment(sh, rng.uniform(0.12, 0.20), rng, center_bias=True)
                if clipped:
                    openings.append(OpeningSeg("balconyDoor", *clipped))

    # Find exterior walls for mainDoor and exterior windows
    exterior_segs: List[Tuple[RoomRect, Tuple[float, float, float, float, float, float]]] = []
    for r in rooms:
        candidates = [
            (r.x1, r.y1, r.x2, r.y1, 0.0, 1.0),
            (r.x2, r.y1, r.x2, r.y2, -1.0, 0.0),
            (r.x1, r.y2, r.x2, r.y2, 0.0, -1.0),
            (r.x1, r.y1, r.x1, r.y2, 1.0, 0.0),
        ]
        for cand in candidates:
            cx = (cand[0] + cand[2]) * 0.5 + cand[4] * -0.02
            cy = (cand[1] + cand[3]) * 0.5 + cand[5] * -0.02
            inside_other = any(other is not r and other.x1 <= cx <= other.x2 and other.y1 <= cy <= other.y2 for other in rooms)
            if not inside_other:
                exterior_segs.append((r, cand))

    # Place 1 mainDoor on a living/hall/masterBed exterior edge
    door_candidates = [item for item in exterior_segs if item[0].kind in ("living", "masterBed")]
    if not door_candidates:
        door_candidates = exterior_segs
    rng.shuffle(door_candidates)
    main_door_seg = None
    for _, seg in door_candidates:
        clipped = _clip_interior_segment(seg, rng.uniform(0.09, 0.13), rng)
        if clipped:
            main_door_seg = OpeningSeg("mainDoor", *clipped)
            openings.append(main_door_seg)
            break

    # Place windows on exterior edges (except wall hosting mainDoor)
    for r, seg in exterior_segs:
        if r.kind == "bath" and rng.random() < 0.45:
            continue
        if main_door_seg and abs(seg[0] - main_door_seg.x1) < 0.2 and abs(seg[1] - main_door_seg.y1) < 0.2 and abs(seg[4] - main_door_seg.nx) < 0.1:
            continue
        prob = 0.92 if r.kind == "balcony" else (0.78 if r.kind in ("masterBed", "bedroom", "living") else 0.55)
        if rng.random() < prob:
            span = rng.uniform(0.18, 0.34) if r.kind == "balcony" else rng.uniform(0.10, 0.20)
            clipped = _clip_interior_segment(seg, span, rng, center_bias=True)
            if clipped:
                openings.append(OpeningSeg("window", *clipped))

    empty_box_only = rng.random() < 0.18
    has_furniture = (not empty_box_only) and (rng.random() < 0.78)
    has_labels = (not empty_box_only) and (rng.random() < 0.65)
    return SyntheticPlan(rooms=rooms, openings=openings, has_furniture=has_furniture, has_labels=has_labels, empty_box_only=empty_box_only)


def _draw_jitter_line(
    draw: ImageDraw.ImageDraw,
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    color: Tuple[int, int, int],
    width: int,
    rng: random.Random,
    jitter_amp: float,
    overshoot: float = 0.0,
    broken_prob: float = 0.0,
) -> None:
    dx = p2[0] - p1[0]
    dy = p2[1] - p1[1]
    L = math.hypot(dx, dy)
    if L < 1.0:
        return
    ux, uy = dx / L, dy / L
    sx = p1[0] - ux * overshoot * rng.uniform(0.2, 1.0)
    sy = p1[1] - uy * overshoot * rng.uniform(0.2, 1.0)
    ex = p2[0] + ux * overshoot * rng.uniform(0.2, 1.0)
    ey = p2[1] + uy * overshoot * rng.uniform(0.2, 1.0)
    steps = max(3, int(L / 10))
    pts: List[Tuple[float, float]] = []
    phase = rng.uniform(0, 6.28)
    nx, ny = -uy, ux
    for i in range(steps + 1):
        t = i / steps
        wave = math.sin(t * math.pi * rng.uniform(1.0, 2.5) + phase) * jitter_amp * 0.65
        noise = rng.gauss(0.0, jitter_amp * 0.45)
        pts.append((sx + (ex - sx) * t + nx * (wave + noise), sy + (ey - sy) * t + ny * (wave + noise)))

    for i in range(len(pts) - 1):
        if broken_prob > 0 and rng.random() < broken_prob:
            continue
        draw.line([pts[i], pts[i + 1]], fill=color, width=max(1, width + rng.choice([0, 0, 1 if width > 1 else 0])))


def _draw_furniture(draw: ImageDraw.ImageDraw, room: RoomRect, W: int, H: int, stroke: Tuple[int, int, int], fill: Tuple[int, int, int], is_sketch: bool, rng: random.Random) -> None:
    x1, y1, x2, y2 = room.x1 * W, room.y1 * H, room.x2 * W, room.y2 * H
    rw, rh = x2 - x1, y2 - y1
    if rw < 24 or rh < 24:
        return
    pad = min(rw, rh) * 0.16
    if room.kind in ("masterBed", "bedroom"):
        bw = min(rw * 0.62, max(16, rw - 2 * pad))
        bh = min(rh * 0.56, max(16, rh - 2 * pad))
        bx = x1 + (rw - bw) * (0.5 if rng.random() < 0.6 else 0.2)
        by = y1 + pad * 0.5
        if is_sketch:
            for seg in [((bx, by), (bx + bw, by)), ((bx + bw, by), (bx + bw, by + bh)), ((bx + bw, by + bh), (bx, by + bh)), ((bx, by + bh), (bx, by))]:
                _draw_jitter_line(draw, seg[0], seg[1], stroke, 1, rng, 1.1)
        else:
            draw.rectangle([bx, by, bx + bw, by + bh], fill=fill, outline=stroke, width=1)
            # two pillows
            pw, ph = bw * 0.34, min(bh * 0.25, 9)
            draw.rectangle([bx + bw * 0.1, by + 3, bx + bw * 0.1 + pw, by + 3 + ph], outline=stroke, width=1)
            draw.rectangle([bx + bw * 0.56, by + 3, bx + bw * 0.56 + pw, by + 3 + ph], outline=stroke, width=1)
    elif room.kind == "living":
        # sofa + coffee table
        sw, sh = rw * 0.52, min(rh * 0.20, 18)
        sx, sy = x1 + (rw - sw) * 0.5, y1 + rh * 0.22
        if is_sketch:
            _draw_jitter_line(draw, (sx, sy), (sx + sw, sy), stroke, 1, rng, 1.0)
            _draw_jitter_line(draw, (sx, sy), (sx, sy + sh), stroke, 1, rng, 1.0)
            _draw_jitter_line(draw, (sx + sw, sy), (sx + sw, sy + sh), stroke, 1, rng, 1.0)
            _draw_jitter_line(draw, (sx, sy + sh), (sx + sw, sy + sh), stroke, 1, rng, 1.0)
        else:
            draw.rectangle([sx, sy, sx + sw, sy + sh], fill=fill, outline=stroke, width=1)
            draw.rectangle([sx + sw * 0.2, sy + sh + 5, sx + sw * 0.8, sy + sh + 14], outline=stroke, width=1)
    elif room.kind == "bath":
        # toilet oval + vanity rect
        r = max(5, min(rw, rh) * 0.18)
        cx, cy = x1 + rw * 0.35, y1 + rh * 0.38
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=stroke, width=1)
        draw.rectangle([x1 + rw * 0.55, y1 + 4, x2 - 4, y1 + max(10, rh * 0.35)], outline=stroke, width=1)
    elif room.kind == "kitchen":
        # L or I counter + two stove circles
        ch = max(7, min(14, rh * 0.28))
        draw.rectangle([x1 + 3, y1 + 3, x2 - 3, y1 + 3 + ch], outline=stroke, fill=fill, width=1)
        cr = max(3, ch * 0.3)
        draw.ellipse([x1 + rw * 0.25 - cr, y1 + 3 + ch * 0.5 - cr, x1 + rw * 0.25 + cr, y1 + 3 + ch * 0.5 + cr], outline=stroke, width=1)
        draw.ellipse([x1 + rw * 0.55 - cr, y1 + 3 + ch * 0.5 - cr, x1 + rw * 0.55 + cr, y1 + 3 + ch * 0.5 + cr], outline=stroke, width=1)


def _random_perspective_coeffs(src_pts: List[Tuple[float, float]], dst_pts: List[Tuple[float, float]]) -> List[float]:
    matrix = []
    for p1, p2 in zip(dst_pts, src_pts):
        matrix.append([p1[0], p1[1], 1, 0, 0, 0, -p2[0] * p1[0], -p2[0] * p1[1]])
        matrix.append([0, 0, 0, p1[0], p1[1], 1, -p2[1] * p1[0], -p2[1] * p1[1]])
    A = np.asarray(matrix, dtype=np.float64)
    B = np.asarray(src_pts, dtype=np.float64).reshape(8)
    res = np.linalg.lstsq(A, B, rcond=None)[0]
    return res.tolist()


def render_sample(
    rng: random.Random,
    domain: Optional[str] = None,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, str]:
    """
    Renders one sample and returns:
      rgb_canvas (H, W, 3) uint8,
      x_4ch (4, 128, 128) float32,
      struct_mask (128, 128) uint8,
      room_mask (128, 128) uint8,
      domain_used str
    """
    if domain is None:
        domain = rng.choices(
            ["beike", "cad_bw", "modern_color", "sketch_lined", "sketch_grid", "sketch_blank"],
            weights=[0.24, 0.16, 0.16, 0.14, 0.15, 0.15],
        )[0]

    is_sketch = domain.startswith("sketch_")
    W, H = rng.choice([
        (256, 256), (320, 240), (240, 320), (300, 260), (288, 288),
        (384, 192), (192, 384), (360, 220), (220, 360),
    ])
    plan = generate_layout(rng)
    if is_sketch and rng.random() < 0.42:
        plan.empty_box_only = True
        plan.has_furniture = False

    # Base canvas color
    if domain == "beike":
        bg = (246, 244, 238)
        wall_col = rng.choice([(38, 36, 33), (52, 54, 58), (22, 22, 24)])
        win_col = (58, 150, 215)
        door_col = (120, 125, 132)
        room_fills = {
            "living": (245, 236, 218),
            "masterBed": (240, 226, 200),
            "bedroom": (242, 229, 206),
            "study": (232, 238, 222),
            "kitchen": (246, 226, 216),
            "bath": (218, 235, 245),
            "balcony": (222, 238, 222),
        }
    elif domain == "cad_bw":
        is_blueprint = rng.random() < 0.2
        bg = (240, 247, 255) if is_blueprint else (255, 255, 255)
        wall_col = (24, 54, 112) if is_blueprint else rng.choice([(0, 0, 0), (28, 28, 28)])
        win_col = (40, 80, 150) if is_blueprint else (85, 85, 85)
        door_col = (60, 100, 170) if is_blueprint else (75, 75, 75)
        room_fills = {k: bg for k in ("living", "masterBed", "bedroom", "study", "kitchen", "bath", "balcony")}
    elif domain == "modern_color":
        dark_bg = rng.random() < 0.38
        bg = (34, 38, 46) if dark_bg else (238, 236, 231)
        wall_col = (18, 20, 24) if not dark_bg else (235, 238, 242)
        win_col = (80, 175, 225)
        door_col = (150, 156, 166)
        room_fills = (
            {
                "living": (52, 57, 68),
                "masterBed": (58, 62, 74),
                "bedroom": (56, 60, 72),
                "study": (50, 62, 66),
                "kitchen": (64, 56, 58),
                "bath": (46, 62, 74),
                "balcony": (48, 64, 58),
            }
            if dark_bg
            else {
                "living": (253, 251, 247),
                "masterBed": (249, 242, 232),
                "bedroom": (247, 241, 234),
                "study": (239, 245, 238),
                "kitchen": (250, 238, 234),
                "bath": (232, 243, 250),
                "balcony": (234, 246, 236),
            }
        )
    else:
        # Paper textures for sketches
        paper_base = rng.choice([(252, 251, 248), (245, 240, 226), (255, 255, 255), (239, 233, 218)])
        bg = paper_base
        pen_choice = rng.choice(["black_gel", "blue_ballpoint", "pencil"])
        if pen_choice == "black_gel":
            wall_col = (26, 28, 32)
        elif pen_choice == "blue_ballpoint":
            wall_col = (28, 64, 154)
        else:
            wall_col = (78, 82, 88)
        win_col = wall_col
        door_col = wall_col
        room_fills = {k: paper_base for k in ("living", "masterBed", "bedroom", "study", "kitchen", "bath", "balcony")}

    img = Image.new("RGB", (W, H), bg)
    draw = ImageDraw.Draw(img)

    # Notebook lines / grid for sketch domains
    if domain == "sketch_lined":
        line_col = (max(0, bg[0] - 28), max(0, bg[1] - 22), min(255, bg[2] - 4))
        step = rng.randint(14, 24)
        offset = rng.randint(0, step - 1)
        for yy in range(offset, H, step):
            draw.line([(0, yy), (W, yy)], fill=line_col, width=1)
        if rng.random() < 0.6:
            mx = int(W * rng.uniform(0.08, 0.14))
            draw.line([(mx, 0), (mx, H)], fill=(225, 165, 165), width=1)
    elif domain == "sketch_grid":
        grid_col = (max(0, bg[0] - 24), max(0, bg[1] - 20), max(0, bg[2] - 12))
        step = rng.randint(12, 20)
        ox, oy = rng.randint(0, step - 1), rng.randint(0, step - 1)
        for xx in range(ox, W, step):
            draw.line([(xx, 0), (xx, H)], fill=grid_col, width=1)
        for yy in range(oy, H, step):
            draw.line([(0, yy), (W, yy)], fill=grid_col, width=1)

    # Ground-truth masks at native (W, H) before perspective/letterbox
    s_mask_img = Image.new("L", (W, H), S_OUTSIDE)
    r_mask_img = Image.new("L", (W, H), R_OUTSIDE)
    s_draw = ImageDraw.Draw(s_mask_img)
    r_draw = ImageDraw.Draw(r_mask_img)

    # 1) Paint room interiors onto img & masks
    for r in plan.rooms:
        rx1, ry1, rx2, ry2 = r.x1 * W, r.y1 * H, r.x2 * W, r.y2 * H
        fill_col = room_fills.get(r.kind, bg)
        if not is_sketch:
            draw.rectangle([rx1, ry1, rx2, ry2], fill=fill_col)
        s_draw.rectangle([rx1, ry1, rx2, ry2], fill=S_INTERIOR)
        r_draw.rectangle([rx1, ry1, rx2, ry2], fill=r.room_class)

    # 2) Optional furniture (not in masks as walls)
    if plan.has_furniture:
        furn_stroke = (145, 140, 134) if not is_sketch else wall_col
        furn_fill = (255, 255, 255) if domain != "modern_color" else room_fills["living"]
        for r in plan.rooms:
            _draw_furniture(draw, r, W, H, furn_stroke, furn_fill, is_sketch, rng)

    # 3) Walls around every room (aligned thickness, optional double-line hollow CAD walls)
    wall_px = rng.randint(2, 6) if not is_sketch else rng.randint(2, 5)
    mask_wall_px = max(3, wall_px)
    double_wall = domain == "cad_bw" and wall_px >= 4 and rng.random() < 0.35
    jitter_amp = 0.0 if not is_sketch else rng.uniform(1.0, 2.6)
    overshoot = 0.0 if not is_sketch else rng.uniform(1.5, 5.0)
    broken_p = 0.0 if not is_sketch else rng.uniform(0.0, 0.06)

    drawn_edges = set()
    for r in plan.rooms:
        x1, y1, x2, y2 = r.x1 * W, r.y1 * H, r.x2 * W, r.y2 * H
        for a, b in [((x1, y1), (x2, y1)), ((x2, y1), (x2, y2)), ((x2, y2), (x1, y2)), ((x1, y2), (x1, y1))]:
            key = (round(min(a[0], b[0])), round(min(a[1], b[1])), round(max(a[0], b[0])), round(max(a[1], b[1])))
            if is_sketch:
                _draw_jitter_line(draw, a, b, wall_col, wall_px, rng, jitter_amp, overshoot, broken_p)
            else:
                if key not in drawn_edges:
                    draw.line([a, b], fill=wall_col, width=wall_px)
                    if double_wall:
                        draw.line([a, b], fill=bg, width=max(1, wall_px - 2))
                    drawn_edges.add(key)
            s_draw.line([a, b], fill=S_WALL, width=mask_wall_px)

    # 4) Openings (clear wall behind gap, draw architectural door/window + label in s_mask)
    mask_open_px = max(4, wall_px + 1)
    for op in plan.openings:
        ox1, oy1, ox2, oy2 = op.x1 * W, op.y1 * H, op.x2 * W, op.y2 * H
        if op.kind in ("mainDoor", "roomDoor", "balconyDoor"):
            s_draw.line([(ox1, oy1), (ox2, oy2)], fill=S_DOOR, width=mask_open_px)
            # Clear wall gap visually
            gap_bg = room_fills["living"] if not is_sketch else bg
            draw.line([(ox1, oy1), (ox2, oy2)], fill=gap_bg, width=wall_px + 2)
            seg_len = math.hypot(ox2 - ox1, oy2 - oy1)
            # Door leaf & quarter arc
            hx, hy = ox1, oy1
            lx = hx + op.nx * seg_len
            ly = hy + op.ny * seg_len
            d_w = 2 if op.kind == "mainDoor" else 1
            if is_sketch:
                _draw_jitter_line(draw, (hx, hy), (lx, ly), door_col, d_w + 1, rng, 0.9)
                _draw_jitter_line(draw, (lx, ly), (ox2, oy2), door_col, 1, rng, 1.3)
            else:
                draw.line([(hx, hy), (lx, ly)], fill=door_col, width=d_w + 1)
                # Quarter-chord / curved hint
                mx = hx + (op.nx * 0.72 + (ox2 - ox1) / (seg_len + 1e-6) * 0.72) * seg_len * 0.96
                my = hy + (op.ny * 0.72 + (oy2 - oy1) / (seg_len + 1e-6) * 0.72) * seg_len * 0.96
                draw.line([(lx, ly), (mx, my), (ox2, oy2)], fill=door_col, width=1)
        else:
            # window
            s_draw.line([(ox1, oy1), (ox2, oy2)], fill=S_WINDOW, width=mask_open_px)
            if is_sketch:
                draw.line([(ox1, oy1), (ox2, oy2)], fill=bg, width=max(2, wall_px))
                _draw_jitter_line(draw, (ox1, oy1), (ox2, oy2), win_col, 1, rng, 0.8)
                nx_o, ny_o = op.nx * 2.2, op.ny * 2.2
                _draw_jitter_line(draw, (ox1 + nx_o, oy1 + ny_o), (ox2 + nx_o, oy2 + ny_o), win_col, 1, rng, 0.8)
            else:
                draw.line([(ox1, oy1), (ox2, oy2)], fill=(255, 255, 255), width=max(3, wall_px))
                draw.line([(ox1, oy1), (ox2, oy2)], fill=win_col, width=2)

    # 5) Optional synthetic text / watermark distractors (helps ignore text annotations)
    if plan.has_labels and not is_sketch:
        text_col = (110, 108, 102) if domain != "modern_color" else (195, 198, 205)
        for r in plan.rooms:
            if r.w * W > 32 and r.h * H > 24 and rng.random() < 0.75:
                cx, cy = int((r.x1 + r.x2) * 0.5 * W), int((r.y1 + r.y2) * 0.5 * H)
                # Small ASCII tag / squiggle simulating text annotation box
                draw.rectangle([cx - 8, cy - 3, cx + 8, cy + 3], fill=text_col)
        if domain == "beike" and rng.random() < 0.4:
            # Tiny diagonal watermark line simulation
            draw.line([(int(W * 0.15), int(H * 0.85)), (int(W * 0.85), int(H * 0.15))], fill=(228, 224, 218), width=1)

    # Outer architectural dimension bars & title distractors (strictly S_OUTSIDE in mask)
    if not is_sketch and plan.rooms and rng.random() < 0.45:
        hx1 = min(r.x1 for r in plan.rooms) * W
        hy1 = min(r.y1 for r in plan.rooms) * H
        hx2 = max(r.x2 for r in plan.rooms) * W
        hy2 = max(r.y2 for r in plan.rooms) * H
        dim_col = (135, 138, 142) if domain != "modern_color" else (140, 146, 156)
        if hy1 > 14:
            dy = max(6, hy1 - rng.uniform(7, 14))
            draw.line([(hx1, dy), (hx2, dy)], fill=dim_col, width=1)
            draw.line([(hx1, dy - 3), (hx1, dy + 3)], fill=dim_col, width=1)
            draw.line([(hx2, dy - 3), (hx2, dy + 3)], fill=dim_col, width=1)
        if hx1 > 16 and rng.random() < 0.6:
            dx = max(6, hx1 - rng.uniform(7, 14))
            draw.line([(dx, hy1), (dx, hy2)], fill=dim_col, width=1)
            draw.line([(dx - 3, hy1), (dx + 3, hy1)], fill=dim_col, width=1)
            draw.line([(dx - 3, hy2), (dx + 3, hy2)], fill=dim_col, width=1)

    # 6) Photometric / Perspective Camera Degradation (especially on sketches & occasional standard plans)
    apply_photo_degrade = (is_sketch and rng.random() < 0.82) or (not is_sketch and rng.random() < 0.18)
    if apply_photo_degrade:
        # Perspective skew + small rotation applied cleanly to image & both masks
        dx1, dy1 = rng.uniform(-0.04, 0.05) * W, rng.uniform(-0.04, 0.05) * H
        dx2, dy2 = rng.uniform(-0.05, 0.04) * W, rng.uniform(-0.04, 0.05) * H
        dx3, dy3 = rng.uniform(-0.05, 0.04) * W, rng.uniform(-0.05, 0.04) * H
        dx4, dy4 = rng.uniform(-0.04, 0.05) * W, rng.uniform(-0.05, 0.04) * H
        src = [(0.0, 0.0), (float(W), 0.0), (float(W), float(H)), (0.0, float(H))]
        dst = [(dx1, dy1), (W + dx2, dy2), (W + dx3, H + dy3), (dx4, H + dy4)]
        coeffs = _random_perspective_coeffs(src, dst)
        img = img.transform((W, H), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.BILINEAR, fillcolor=bg)
        s_mask_img = s_mask_img.transform((W, H), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.NEAREST, fillcolor=S_OUTSIDE)
        r_mask_img = r_mask_img.transform((W, H), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.NEAREST, fillcolor=R_OUTSIDE)

        # Uneven directional shadow / lighting gradient + warm/cool tint + noise
        arr = np.asarray(img, dtype=np.float32)
        yy, xx = np.mgrid[0:H, 0:W]
        nx_g = (xx / max(1, W - 1)) - 0.5
        ny_g = (yy / max(1, H - 1)) - 0.5
        theta = rng.uniform(0, 2 * math.pi)
        grad = nx_g * math.cos(theta) + ny_g * math.sin(theta)
        strength = rng.uniform(0.18, 0.48)
        illum = np.clip(1.0 - strength * (grad + 0.35), 0.48, 1.15)[:, :, None]
        if rng.random() < 0.5:
            # Hand/phone soft oval shadow
            cx_s, cy_s = rng.uniform(0.2, 0.8), rng.uniform(0.2, 0.8)
            dist_s = ((xx / W - cx_s) ** 2 + (yy / H - cy_s) ** 2) * rng.uniform(2.5, 5.0)
            shadow = np.clip(1.0 - rng.uniform(0.15, 0.35) * np.exp(-dist_s), 0.55, 1.0)[:, :, None]
            illum *= shadow
        tint = np.array([rng.uniform(0.93, 1.06), rng.uniform(0.94, 1.04), rng.uniform(0.88, 1.05)], dtype=np.float32)
        noise = np.random.default_rng(rng.randint(0, 2**31 - 1)).normal(0.0, rng.uniform(2.0, 7.5), size=arr.shape).astype(np.float32)
        arr = np.clip(arr * illum * tint + noise, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr, mode="RGB")
        if rng.random() < 0.45:
            img = img.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.3, 0.85)))

    # If blank empty box sketch, ignore room semantics so room_head only learns identifiable spaces
    r_arr_raw = np.asarray(r_mask_img, dtype=np.uint8)
    if plan.empty_box_only:
        # Preserve R_OUTSIDE, mask interior rooms as R_IGNORE
        r_arr_raw = np.where(r_arr_raw == R_OUTSIDE, R_OUTSIDE, R_IGNORE).astype(np.uint8)

    rgb_np = np.asarray(img, dtype=np.uint8)
    s_arr_raw = np.asarray(s_mask_img, dtype=np.uint8)

    x_4ch, pad_box = preprocess_rgb_to_4ch(rgb_np)
    s_128 = letterbox_mask(s_arr_raw, pad_box, fill_value=S_OUTSIDE)
    r_128 = letterbox_mask(r_arr_raw, pad_box, fill_value=R_OUTSIDE)
    return rgb_np, x_4ch, s_128, r_128, domain


def compute_corner_bg(rgb: np.ndarray) -> Tuple[float, float, float]:
    h, w, _ = rgb.shape
    c = (
        rgb[0, 0].astype(np.float32)
        + rgb[0, w - 1].astype(np.float32)
        + rgb[h - 1, 0].astype(np.float32)
        + rgb[h - 1, w - 1].astype(np.float32)
    ) * 0.25
    return (float(c[0]), float(c[1]), float(c[2]))


def letterbox_resize_rgb(rgb: np.ndarray, size: int = TARGET_SIZE) -> Tuple[np.ndarray, Tuple[int, int, int, int]]:
    h, w, _ = rgb.shape
    scale = min(size / w, size / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    pad_x = (size - nw) // 2
    pad_y = (size - nh) // 2
    bg = compute_corner_bg(rgb)
    out = np.empty((size, size, 3), dtype=np.float32)
    out[:, :, 0] = bg[0]
    out[:, :, 1] = bg[1]
    out[:, :, 2] = bg[2]

    # Exact align_corners=False bilinear sampling matching TypeScript engine bit-for-bit
    rgb_f = rgb.astype(np.float32)
    ys = np.clip((np.arange(nh, dtype=np.float32) + 0.5) * h / nh - 0.5, 0.0, max(0, h - 1))
    xs = np.clip((np.arange(nw, dtype=np.float32) + 0.5) * w / nw - 0.5, 0.0, max(0, w - 1))
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(h - 1, y0 + 1)
    x1 = np.minimum(w - 1, x0 + 1)
    wy = (ys - y0)[:, None, None]
    wx = (xs - x0)[None, :, None]

    top = rgb_f[y0[:, None], x0[None, :]] * (1.0 - wx) + rgb_f[y0[:, None], x1[None, :]] * wx
    bot = rgb_f[y1[:, None], x0[None, :]] * (1.0 - wx) + rgb_f[y1[:, None], x1[None, :]] * wx
    resized = top * (1.0 - wy) + bot * wy
    out[pad_y : pad_y + nh, pad_x : pad_x + nw] = resized
    return out, (pad_x, pad_y, nw, nh)


def letterbox_mask(mask: np.ndarray, pad_box: Tuple[int, int, int, int], fill_value: int = 0, size: int = TARGET_SIZE) -> np.ndarray:
    pad_x, pad_y, nw, nh = pad_box
    h, w = mask.shape
    out = np.full((size, size), fill_value, dtype=np.uint8)
    ys = np.clip(np.floor((np.arange(nh) + 0.5) * h / nh).astype(np.int32), 0, h - 1)
    xs = np.clip(np.floor((np.arange(nw) + 0.5) * w / nw).astype(np.int32), 0, w - 1)
    out[pad_y : pad_y + nh, pad_x : pad_x + nw] = mask[ys[:, None], xs[None, :]]
    return out


def compute_local_darkness(canvas_rgb: np.ndarray, radius: int = 4) -> np.ndarray:
    """9x9 clamped box mean minus gray, normalized by 64.0 in [-1, 1]. Matches TS bit-for-bit."""
    h, w, _ = canvas_rgb.shape
    gray = 0.299 * canvas_rgb[:, :, 0] + 0.587 * canvas_rgb[:, :, 1] + 0.114 * canvas_rgb[:, :, 2]
    acc = np.zeros((h, w), dtype=np.float32)
    denom = float((2 * radius + 1) ** 2)
    for dy in range(-radius, radius + 1):
        sy = np.clip(np.arange(h) + dy, 0, h - 1)
        for dx in range(-radius, radius + 1):
            sx = np.clip(np.arange(w) + dx, 0, w - 1)
            acc += gray[sy[:, None], sx[None, :]]
    local_mean = acc / denom
    return np.clip((local_mean - gray) / 64.0, -1.0, 1.0)


def preprocess_rgb_to_4ch(rgb: np.ndarray) -> Tuple[np.ndarray, Tuple[int, int, int, int]]:
    canvas, pad_box = letterbox_resize_rgb(rgb, TARGET_SIZE)
    darkness = compute_local_darkness(canvas, radius=4)
    x = np.empty((4, TARGET_SIZE, TARGET_SIZE), dtype=np.float32)
    x[0] = canvas[:, :, 0] / 127.5 - 1.0
    x[1] = canvas[:, :, 1] / 127.5 - 1.0
    x[2] = canvas[:, :, 2] / 127.5 - 1.0
    x[3] = darkness
    return x, pad_box


if __name__ == "__main__":
    rng = random.Random(42)
    rgb, x4, sm, rm, dom = render_sample(rng)
    print(f"Smoke test OK: domain={dom}, rgb={rgb.shape}, x4={x4.shape} [{x4.min():.2f}, {x4.max():.2f}], struct_classes={np.unique(sm).tolist()}, room_classes={np.unique(rm).tolist()}")
