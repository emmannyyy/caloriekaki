#!/usr/bin/env python3
"""Pure-Python reader for Copernicus DEM GLO-30 Cloud-Optimised GeoTIFF (float32)."""

from __future__ import annotations

import os
import struct
import zlib
from pathlib import Path
from typing import Dict, List, Tuple

DEFAULT_DEM_PATH = Path(
    os.environ.get("ROUTE_CACHE_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes/cache")
) / "N01E103_DEM.tif"


class GeoTiffDemReader:
    """Minimal pure-Python tiled/stripped TIFF reader supporting DEFLATE float32/int."""

    TYPE_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}

    def __init__(self, path: Path = DEFAULT_DEM_PATH) -> None:
        self.path = Path(path)
        self._fp = open(self.path, "rb")
        header = self._fp.read(8)
        if header[:2] == b"II":
            self.endian = "<"
        elif header[:2] == b"MM":
            self.endian = ">"
        else:
            raise ValueError(f"Not a valid TIFF file: {self.path}")
        magic, ifd_offset = struct.unpack(self.endian + "HI", header[2:8])
        if magic != 42:
            raise ValueError(f"Unsupported TIFF magic {magic} (BigTIFF not supported)")

        self.tags = self._read_ifd(ifd_offset)
        self.width = int(self.tags[256][0])
        self.height = int(self.tags[257][0])
        self.bits_per_sample = int(self.tags[258][0])
        self.compression = int(self.tags.get(259, [1])[0])
        self.predictor = int(self.tags.get(317, [1])[0])
        self.sample_format = int(self.tags.get(339, [1])[0])

        if 322 in self.tags:
            self.is_tiled = True
            self.tile_w = int(self.tags[322][0])
            self.tile_h = int(self.tags[323][0])
            self.offsets = self.tags[324]
            self.byte_counts = self.tags[325]
            self.tiles_across = (self.width + self.tile_w - 1) // self.tile_w
        else:
            self.is_tiled = False
            self.tile_w = self.width
            self.tile_h = int(self.tags.get(278, [self.height])[0])
            self.offsets = self.tags[273]
            self.byte_counts = self.tags[279]
            self.tiles_across = 1

        tie = self.tags[33922]  # ModelTiepointTag: (i, j, k, x, y, z)
        scale = self.tags[33550]  # ModelPixelScaleTag: (sx, sy, sz)
        self.origin_i = float(tie[0])
        self.origin_j = float(tie[1])
        self.origin_lng = float(tie[3])
        self.origin_lat = float(tie[4])
        self.scale_lng = float(scale[0])
        self.scale_lat = float(scale[1])

        self._tile_cache: Dict[int, List[float]] = {}

    def _read_ifd(self, offset: int) -> Dict[int, List[float | int]]:
        self._fp.seek(offset)
        (num_entries,) = struct.unpack(self.endian + "H", self._fp.read(2))
        tags: Dict[int, List[float | int]] = {}
        for _ in range(num_entries):
            entry = self._fp.read(12)
            tag, ftype, count = struct.unpack(self.endian + "HHI", entry[:8])
            val_bytes = entry[8:12]
            unit_size = self.TYPE_SIZES.get(ftype, 1)
            total_size = unit_size * count
            if total_size <= 4:
                raw = val_bytes[:total_size]
            else:
                (val_offset,) = struct.unpack(self.endian + "I", val_bytes)
                pos = self._fp.tell()
                self._fp.seek(val_offset)
                raw = self._fp.read(total_size)
                self._fp.seek(pos)
            tags[tag] = self._unpack_values(ftype, count, raw)
        return tags

    def _unpack_values(self, ftype: int, count: int, raw: bytes) -> List[float | int]:
        fmt_map = {1: "B", 3: "H", 4: "I", 6: "b", 8: "h", 9: "i", 11: "f", 12: "d"}
        if ftype in fmt_map:
            return list(struct.unpack(self.endian + fmt_map[ftype] * count, raw))
        return []

    def _decode_tile(self, tile_idx: int) -> List[float]:
        cached = self._tile_cache.get(tile_idx)
        if cached is not None:
            return cached
        offset = int(self.offsets[tile_idx])
        length = int(self.byte_counts[tile_idx])
        self._fp.seek(offset)
        raw = self._fp.read(length)

        if self.compression == 1:
            buf = bytearray(raw)
        elif self.compression in (8, 32946):
            buf = bytearray(zlib.decompress(raw))
        else:
            raise NotImplementedError(f"Unsupported TIFF compression: {self.compression}")

        bps_bytes = self.bits_per_sample // 8
        row_bytes = self.tile_w * bps_bytes
        rows = len(buf) // row_bytes

        if self.predictor == 2:
            # Horizontal differencing (integer samples)
            for r in range(rows):
                start = r * row_bytes
                for c in range(bps_bytes, row_bytes):
                    buf[start + c] = (buf[start + c] + buf[start + c - bps_bytes]) & 0xFF
        elif self.predictor == 3:
            # Floating-point horizontal differencing (TIFF Tech Note 3)
            out = bytearray(len(buf))
            for r in range(rows):
                start = r * row_bytes
                row = bytearray(buf[start : start + row_bytes])
                for c in range(1, row_bytes):
                    row[c] = (row[c] + row[c - 1]) & 0xFF
                # De-interleave byte planes into sample order (big-endian plane layout)
                w = self.tile_w
                for p in range(w):
                    for b in range(bps_bytes):
                        dst_b = (bps_bytes - 1 - b) if self.endian == "<" else b
                        out[start + p * bps_bytes + dst_b] = row[b * w + p]
            buf = out

        n = len(buf) // bps_bytes
        if self.sample_format == 3 and bps_bytes == 4:
            vals = list(struct.unpack(f"{self.endian}{n}f", buf))
        elif self.sample_format == 2 and bps_bytes == 2:
            vals = [float(v) for v in struct.unpack(f"{self.endian}{n}h", buf)]
        elif self.sample_format == 1 and bps_bytes == 2:
            vals = [float(v) for v in struct.unpack(f"{self.endian}{n}H", buf)]
        else:
            raise NotImplementedError(
                f"Unsupported sample_format={self.sample_format}, bps={self.bits_per_sample}"
            )

        # Keep memory bounded
        if len(self._tile_cache) > 16:
            self._tile_cache.clear()
        self._tile_cache[tile_idx] = vals
        return vals

    def sample(self, lat: float, lng: float) -> float:
        """Bilinearly sample elevation in metres at (lat, lng)."""
        fx = self.origin_i + (lng - self.origin_lng) / self.scale_lng
        fy = self.origin_j + (self.origin_lat - lat) / self.scale_lat
        x0 = max(0, min(self.width - 2, int(fx)))
        y0 = max(0, min(self.height - 2, int(fy)))
        dx = max(0.0, min(1.0, fx - x0))
        dy = max(0.0, min(1.0, fy - y0))

        z00 = self._pixel(x0, y0)
        z10 = self._pixel(x0 + 1, y0)
        z01 = self._pixel(x0, y0 + 1)
        z11 = self._pixel(x0 + 1, y0 + 1)
        top = z00 * (1.0 - dx) + z10 * dx
        bot = z01 * (1.0 - dx) + z11 * dx
        val = top * (1.0 - dy) + bot * dy
        return max(0.0, val)

    def _pixel(self, x: int, y: int) -> float:
        tx = x // self.tile_w
        ty = y // self.tile_h
        tile_idx = ty * self.tiles_across + tx
        vals = self._decode_tile(tile_idx)
        lx = x - tx * self.tile_w
        ly = y - ty * self.tile_h
        v = vals[ly * self.tile_w + lx]
        if v != v or v < -500.0 or v > 9000.0:
            return 0.0
        return v

    def close(self) -> None:
        self._fp.close()


def main() -> None:
    reader = GeoTiffDemReader()
    print(
        f"DEM: {reader.width}x{reader.height} tiled={reader.is_tiled} "
        f"tile={reader.tile_w}x{reader.tile_h} comp={reader.compression} "
        f"pred={reader.predictor} fmt={reader.sample_format} bps={reader.bits_per_sample}"
    )
    print(
        f"Origin: ({reader.origin_lat:.6f}, {reader.origin_lng:.6f}) "
        f"scale=({reader.scale_lat:.8f}, {reader.scale_lng:.8f})"
    )
    landmarks: List[Tuple[str, float, float]] = [
        ("Marina Bay", 1.2834, 103.8607),
        ("East Coast Park", 1.3008, 103.9122),
        ("MacRitchie Reservoir", 1.3422, 103.8199),
        ("Mount Faber Peak", 1.2712, 103.8195),
        ("Bukit Timah Hill", 1.3547, 103.7764),
    ]
    for name, lat, lng in landmarks:
        print(f"  {name:24s} ({lat:.4f}, {lng:.4f}) -> {reader.sample(lat, lng):.1f} m")
    reader.close()


if __name__ == "__main__":
    main()
