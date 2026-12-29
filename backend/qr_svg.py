"""Pure-Python QR Code SVG generator (Byte mode, ECC Level M, Versions 1..10) & LAN IP discovery."""

from __future__ import annotations

import ipaddress
import socket
from typing import Any

# GF(256) with primitive polynomial 0x11D (x^8 + x^4 + x^3 + x^2 + 1)
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator_poly(ec_len: int) -> list[int]:
    g = [1]
    for i in range(ec_len):
        factor = [1, _GF_EXP[i]]
        nxt = [0] * (len(g) + 1)
        for j, gj in enumerate(g):
            nxt[j] ^= _gf_mul(gj, factor[0])
            nxt[j + 1] ^= _gf_mul(gj, factor[1])
        g = nxt
    return g


def _rs_encode_block(data: list[int], ec_len: int) -> list[int]:
    gen = _rs_generator_poly(ec_len)
    buf = list(data) + [0] * ec_len
    for i in range(len(data)):
        coef = buf[i]
        if coef != 0:
            for j in range(1, len(gen)):
                buf[i + j] ^= _gf_mul(gen[j], coef)
    return buf[len(data):]


# Version specs for Error Correction Level M (Versions 1..10):
# version -> (total_codewords, ec_per_block, blocks_list[(num_blocks, data_cw_per_block), ...], align_centers)
_VERSION_SPECS_M: dict[int, tuple[int, int, list[tuple[int, int]], list[int]]] = {
    1: (26, 10, [(1, 16)], []),
    2: (44, 16, [(1, 28)], [6, 18]),
    3: (70, 26, [(1, 44)], [6, 22]),
    4: (100, 18, [(2, 32)], [6, 26]),
    5: (134, 24, [(2, 43)], [6, 30]),
    6: (172, 16, [(4, 27)], [6, 34]),
    7: (196, 18, [(4, 31)], [6, 22, 38]),
    8: (242, 22, [(2, 38), (2, 39)], [6, 24, 42]),
    9: (292, 22, [(3, 36), (2, 37)], [6, 26, 46]),
    10: (346, 26, [(4, 43), (1, 44)], [6, 28, 50]),
}

# Precomputed 15-bit BCH format info strings for ECC level M (0b00) and masks 0..7
_ECC_M_FORMAT_BITS = 0b00
_FORMAT_MASK = 0b101010000010010
_FORMAT_GEN = 0b10100110111

_VERSION_GEN = 0b1111100100101


def _compute_format_bits(mask: int) -> int:
    data = (_ECC_M_FORMAT_BITS << 3) | (mask & 0b111)
    rem = data << 10
    for i in range(14, 9, -1):
        if (rem >> i) & 1:
            rem ^= _FORMAT_GEN << (i - 10)
    return ((data << 10) | rem) ^ _FORMAT_MASK


def _compute_version_bits(version: int) -> int:
    rem = version << 12
    for i in range(17, 11, -1):
        if (rem >> i) & 1:
            rem ^= _VERSION_GEN << (i - 12)
    return (version << 12) | rem


def _select_version_m(byte_len: int) -> int:
    for v in range(1, 11):
        _, _, blocks, _ = _VERSION_SPECS_M[v]
        data_cw = sum(n * k for n, k in blocks)
        # Mode (4 bits) + count (8 bits for v1..9, 16 bits for v10)
        count_bits = 8 if v <= 9 else 16
        capacity_bits = data_cw * 8
        needed_bits = 4 + count_bits + byte_len * 8
        if needed_bits <= capacity_bits:
            return v
    raise ValueError(f"QR-Text zu lang ({byte_len} Bytes, max. ~213 Bytes für Version 10-M).")


def _encode_data_codewords(payload: bytes, version: int) -> list[int]:
    _, _, blocks, _ = _VERSION_SPECS_M[version]
    total_data_cw = sum(n * k for n, k in blocks)
    capacity_bits = total_data_cw * 8

    bits: list[int] = []

    def _append_bits(val: int, count: int) -> None:
        for i in range(count - 1, -1, -1):
            bits.append((val >> i) & 1)

    # Byte mode indicator: 0100
    _append_bits(0b0100, 4)
    count_bits = 8 if version <= 9 else 16
    _append_bits(len(payload), count_bits)
    for b in payload:
        _append_bits(b, 8)

    # Terminator (up to 4 zero bits)
    term_len = min(4, capacity_bits - len(bits))
    if term_len > 0:
        bits.extend([0] * term_len)

    # Pad to byte boundary
    while len(bits) % 8 != 0:
        bits.append(0)

    # Convert to bytes
    cw: list[int] = []
    for i in range(0, len(bits), 8):
        val = 0
        for j in range(8):
            val = (val << 1) | bits[i + j]
        cw.append(val)

    # Pad codewords alternating 0xEC, 0x11
    pad_bytes = (0xEC, 0x11)
    idx = 0
    while len(cw) < total_data_cw:
        cw.append(pad_bytes[idx % 2])
        idx += 1
    return cw


def _interleave_with_ecc(data_cw: list[int], version: int) -> list[int]:
    _, ec_len, blocks, _ = _VERSION_SPECS_M[version]
    data_blocks: list[list[int]] = []
    ec_blocks: list[list[int]] = []
    pos = 0
    for count, size in blocks:
        for _ in range(count):
            blk = data_cw[pos:pos + size]
            pos += size
            data_blocks.append(blk)
            ec_blocks.append(_rs_encode_block(blk, ec_len))

    out: list[int] = []
    max_data = max(len(b) for b in data_blocks)
    for i in range(max_data):
        for blk in data_blocks:
            if i < len(blk):
                out.append(blk[i])
    for i in range(ec_len):
        for blk in ec_blocks:
            if i < len(blk):
                out.append(blk[i])
    return out


def _place_finder(modules: list[list[int]], reserved: list[list[bool]], top: int, left: int, size: int) -> None:
    for dr in range(-1, 8):
        for dc in range(-1, 8):
            r, c = top + dr, left + dc
            if not (0 <= r < size and 0 <= c < size):
                continue
            reserved[r][c] = True
            if 0 <= dr <= 6 and 0 <= dc <= 6:
                if dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4):
                    modules[r][c] = 1
                else:
                    modules[r][c] = 0
            else:
                modules[r][c] = 0


def _place_alignment(modules: list[list[int]], reserved: list[list[bool]], cr: int, cc: int) -> None:
    for dr in range(-2, 3):
        for dc in range(-2, 3):
            r, c = cr + dr, cc + dc
            reserved[r][c] = True
            if abs(dr) == 2 or abs(dc) == 2 or (dr == 0 and dc == 0):
                modules[r][c] = 1
            else:
                modules[r][c] = 0


def _place_format_info(modules: list[list[int]], size: int, mask: int) -> None:
    fmt = _compute_format_bits(mask)

    def _bit(i: int) -> int:
        return (fmt >> i) & 1

    # Around top-left finder
    for i in range(6):
        modules[8][i] = _bit(14 - i)
    modules[8][7] = _bit(8)
    modules[8][8] = _bit(7)
    modules[7][8] = _bit(6)
    for i in range(6):
        modules[5 - i][8] = _bit(5 - i)

    # Bottom-left vertical & top-right horizontal
    for i in range(7):
        modules[size - 1 - i][8] = _bit(14 - i)
    for i in range(8):
        modules[8][size - 8 + i] = _bit(7 - i)


def _place_version_info(modules: list[list[int]], reserved: list[list[bool]], version: int, size: int) -> None:
    if version < 7:
        return
    bits = _compute_version_bits(version)
    for i in range(18):
        bit = (bits >> i) & 1
        a = size - 11 + (i % 3)
        b = i // 3
        modules[b][a] = bit
        reserved[b][a] = True
        modules[a][b] = bit
        reserved[a][b] = True


def _mask_condition(mask: int, r: int, c: int) -> bool:
    if mask == 0:
        return (r + c) % 2 == 0
    if mask == 1:
        return r % 2 == 0
    if mask == 2:
        return c % 3 == 0
    if mask == 3:
        return (r + c) % 3 == 0
    if mask == 4:
        return (r // 2 + c // 3) % 2 == 0
    if mask == 5:
        return ((r * c) % 2 + (r * c) % 3) == 0
    if mask == 6:
        return (((r * c) % 2) + ((r * c) % 3)) % 2 == 0
    return (((r + c) % 2) + ((r * c) % 3)) % 2 == 0


def _penalty_score(mat: list[list[int]]) -> int:
    n = len(mat)
    score = 0

    # Rule 1: Runs of >= 5 same-color modules in rows and columns
    for r in range(n):
        run = 1
        prev = mat[r][0]
        for c in range(1, n):
            if mat[r][c] == prev:
                run += 1
            else:
                if run >= 5:
                    score += 3 + (run - 5)
                run = 1
                prev = mat[r][c]
        if run >= 5:
            score += 3 + (run - 5)

    for c in range(n):
        run = 1
        prev = mat[0][c]
        for r in range(1, n):
            if mat[r][c] == prev:
                run += 1
            else:
                if run >= 5:
                    score += 3 + (run - 5)
                run = 1
                prev = mat[r][c]
        if run >= 5:
            score += 3 + (run - 5)

    # Rule 2: 2x2 blocks of same color
    for r in range(n - 1):
        for c in range(n - 1):
            v = mat[r][c]
            if v == mat[r][c + 1] == mat[r + 1][c] == mat[r + 1][c + 1]:
                score += 3

    # Rule 3: Finder-like 1:1:3:1:1 patterns
    p1 = (1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0)
    p2 = (0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1)
    for r in range(n):
        row = mat[r]
        for c in range(n - 10):
            seg = tuple(row[c:c + 11])
            if seg == p1 or seg == p2:
                score += 40
    for c in range(n):
        for r in range(n - 10):
            seg = tuple(mat[r + k][c] for k in range(11))
            if seg == p1 or seg == p2:
                score += 40

    # Rule 4: Balance of dark modules
    dark = sum(sum(row) for row in mat)
    pct = (dark * 100.0) / (n * n)
    k = int(abs(pct - 50.0) // 5)
    score += k * 10
    return score


def encode_qr_matrix(text: str) -> list[list[int]]:
    """Encode UTF-8 text into a QR code matrix (1 = dark module, 0 = light module)."""
    payload = (text or "").encode("utf-8")
    version = _select_version_m(len(payload))
    _, _, _, align_centers = _VERSION_SPECS_M[version]
    size = 17 + 4 * version

    modules = [[0] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    # Finder patterns + separators
    _place_finder(modules, reserved, 0, 0, size)
    _place_finder(modules, reserved, 0, size - 7, size)
    _place_finder(modules, reserved, size - 7, 0, size)

    # Timing patterns
    for i in range(8, size - 8):
        val = 1 if i % 2 == 0 else 0
        modules[6][i] = val
        reserved[6][i] = True
        modules[i][6] = val
        reserved[i][6] = True

    # Alignment patterns
    for r in align_centers:
        for c in align_centers:
            if (r == 6 and c == 6) or (r == 6 and c == align_centers[-1]) or (r == align_centers[-1] and c == 6):
                continue
            _place_alignment(modules, reserved, r, c)

    # Reserve format info areas + dark module
    for i in range(9):
        reserved[8][i] = True
        reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
        reserved[size - 1 - i][8] = True
    modules[4 * version + 9][8] = 1
    reserved[4 * version + 9][8] = True

    # Version info for v >= 7
    _place_version_info(modules, reserved, version, size)

    # Interleave codewords and convert to bit stream
    data_cw = _encode_data_codewords(payload, version)
    final_cw = _interleave_with_ecc(data_cw, version)
    bits: list[int] = []
    for byte in final_cw:
        for i in range(7, -1, -1):
            bits.append((byte >> i) & 1)

    # Place data bits in upward/downward zigzag columns
    bit_idx = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    modules[r][c] = bits[bit_idx] if bit_idx < len(bits) else 0
                    bit_idx += 1
        upward = not upward
        col -= 2

    # Evaluate masks 0..7 and pick lowest penalty
    best_score = None
    best_matrix: list[list[int]] = modules
    for mask in range(8):
        cand = [row[:] for row in modules]
        for r in range(size):
            for c in range(size):
                if not reserved[r][c] and _mask_condition(mask, r, c):
                    cand[r][c] ^= 1
        _place_format_info(cand, size, mask)
        sc = _penalty_score(cand)
        if best_score is None or sc < best_score:
            best_score = sc
            best_matrix = cand

    return best_matrix


def generate_qr_svg(
    data: str,
    border: int = 4,
    dark: str = "#0f172a",
    light: str = "#ffffff",
    size_px: int = 280,
) -> str:
    """Return a clean crisp inline SVG QR code with white quiet-zone."""
    matrix = encode_qr_matrix(data)
    n = len(matrix)
    q = max(2, int(border))
    total = n + 2 * q

    path_parts: list[str] = []
    for r in range(n):
        row = matrix[r]
        c = 0
        while c < n:
            if row[c]:
                start = c
                while c < n and row[c]:
                    c += 1
                w = c - start
                path_parts.append(f"M{start + q},{r + q}h{w}v1h-{w}z")
            else:
                c += 1

    d_attr = "".join(path_parts)
    px = max(120, int(size_px))
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" '
        f'width="{px}" height="{px}" shape-rendering="crispEdges" role="img" aria-label="QR-Code">'
        f'<rect width="{total}" height="{total}" fill="{light}"/>'
        f'<path d="{d_attr}" fill="{dark}"/>'
        f"</svg>"
    )


def _ip_priority(ip_str: str) -> tuple[int, str]:
    try:
        ip = ipaddress.IPv4Address(ip_str)
    except ValueError:
        return (99, ip_str)
    if ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast:
        return (99, ip_str)
    octets = ip_str.split(".")
    first = int(octets[0])
    second = int(octets[1])
    if first == 192 and second == 168:
        return (0, ip_str)
    if first == 10:
        return (1, ip_str)
    if first == 172 and 16 <= second <= 31:
        return (2, ip_str)
    if ip.is_private:
        return (3, ip_str)
    return (4, ip_str)


def _is_usable_lan_ipv4(ip_str: str) -> bool:
    try:
        ip = ipaddress.IPv4Address(ip_str)
    except ValueError:
        return False
    if ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast or ip.is_reserved:
        return False
    if ip_str.startswith("127.") or ip_str.startswith("169.254."):
        return False
    return True


def get_lan_network_info(bind_host: str = "127.0.0.1", port: int = 8765) -> dict[str, Any]:
    """Detect active LAN IPv4 addresses without requiring internet access."""
    found: list[str] = []

    def _add(ip_str: str) -> None:
        if ip_str and _is_usable_lan_ipv4(ip_str) and ip_str not in found:
            found.append(ip_str)

    # 1. Offline UDP route-probe trick (no packet is sent)
    for target in (("192.168.1.1", 80), ("10.255.255.255", 1), ("8.8.8.8", 80)):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.settimeout(0.2)
                s.connect(target)
                _add(s.getsockname()[0])
        except OSError:
            continue

    # 2. Hostname interface enumeration
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, family=socket.AF_INET):
            ip_str = info[4][0]
            _add(ip_str)
    except OSError:
        hostname = ""

    # Sort with primary private LAN ranges first
    primary_hint = found[0] if found else None
    found.sort(key=lambda ip: (0 if ip == primary_hint and _ip_priority(ip)[0] <= 2 else 1, _ip_priority(ip)))

    host_norm = str(bind_host or "127.0.0.1").strip()
    lan_enabled = host_norm in ("0.0.0.0", "::", "")
    port_i = int(port or 8765)
    local_url = f"http://127.0.0.1:{port_i}"
    urls = [f"http://{ip}:{port_i}" for ip in found]
    session_urls = [f"http://{ip}:{port_i}/session" for ip in found]
    preferred_ip = found[0] if found else "127.0.0.1"
    preferred_url = f"http://{preferred_ip}:{port_i}" if found else local_url

    return {
        "bind_host": host_norm,
        "port": port_i,
        "hostname": hostname,
        "lan_enabled": lan_enabled,
        "lan_ips": found,
        "primary_ip": preferred_ip if found else "",
        "local_url": local_url,
        "preferred_url": preferred_url,
        "preferred_session_url": f"{preferred_url}/session",
        "urls": urls,
        "session_urls": session_urls,
        "warning": (
            ""
            if lan_enabled
            else "DAVID läuft aktuell nur lokal (127.0.0.1). Für iPad/Android bitte mit start_lan.bat oder --lan starten."
        ),
    }
