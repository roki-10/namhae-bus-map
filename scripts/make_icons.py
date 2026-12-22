"""Draw the home-screen bus icons as RGB PNGs using the standard library."""

from pathlib import Path
import struct
import zlib


def _chunk(kind, data):
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I", zlib.crc32(kind + data)))


def _bus_png(size):
    # Draw on a 100-unit square, sampling each pixel 4×4 for smooth edges.
    side = size * 4
    rows = [bytearray(side) for _ in range(side)]

    def rounded_rect(left, top, right, bottom, radius, ink):
        left, top, right, bottom, radius = (
            n * side / 100 for n in (left, top, right, bottom, radius)
        )
        for y in range(round(top), round(bottom)):
            dy = max(top + radius - (y + 0.5), (y + 0.5) - bottom + radius, 0)
            inset = radius - (radius**2 - dy**2)**0.5
            start, end = round(left + inset), round(right - inset)
            rows[y][start:end] = bytes([ink]) * (end - start)

    rounded_rect(20, 16, 80, 76, 10, 1)  # Body
    for x in (26, 62):
        rounded_rect(x, 68, x + 12, 84, 4, 1)  # Wheels
    rounded_rect(41, 21, 59, 25, 2, 0)  # Destination sign
    for x in (26, 52):
        rounded_rect(x, 30, x + 22, 56, 3, 0)  # Windows
    for x in (27, 65):
        rounded_rect(x, 62, x + 8, 70, 4, 0)  # Headlights

    blue = (0x17, 0x69, 0xE0)
    colors = [bytes(c + (255 - c) * n // 16 for c in blue) for n in range(17)]
    raw = bytearray()
    for y in range(0, side, 4):
        raw.append(0)  # PNG filter: None
        strip = rows[y:y + 4]
        for x in range(0, side, 4):
            coverage = sum(row.count(1, x, x + 4) for row in strip)
            raw.extend(colors[coverage])

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header)
            + _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b""))


def make_icons(out_dir) -> list[Path]:
    """Write the two manifest icons and the Apple touch icon."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)):
        path = out_dir / name
        path.write_bytes(_bus_png(size))
        paths.append(path)
    return paths


if __name__ == "__main__":
    make_icons(Path(__file__).resolve().parent.parent / "assets")
