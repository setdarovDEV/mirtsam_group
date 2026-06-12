"""Fractional ordering keys (LexoRank-style) over base-36 strings.

Reordering a playlist item computes a key strictly between its new
neighbours, so a drag-and-drop reorder is an O(1) single-row UPDATE
instead of renumbering the whole list. Keys only grow when the gap
between neighbours is exhausted, which in practice is rare.
"""

ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"
MIN_CHAR = ALPHABET[0]
MAX_CHAR = ALPHABET[-1]
BASE = len(ALPHABET)

_IDX = {c: i for i, c in enumerate(ALPHABET)}


def rank_between(prev: str | None, nxt: str | None) -> str:
    """Return a key k with prev < k < nxt (lexicographically)."""
    prev = prev or ""
    nxt = nxt or ""
    if prev and nxt and prev >= nxt:
        raise ValueError(f"prev must sort before next: {prev!r} >= {nxt!r}")

    result: list[str] = []
    i = 0
    while True:
        p = _IDX[prev[i]] if i < len(prev) else 0
        n = _IDX[nxt[i]] if i < len(nxt) else BASE
        if n - p > 1:
            result.append(ALPHABET[(p + n) // 2])
            return "".join(result)
        # digits equal or adjacent: copy prev's digit and keep walking
        result.append(ALPHABET[p])
        i += 1
        if i > len(prev) and not nxt:
            # appending past prev with open upper bound
            result[-1] = ALPHABET[BASE // 2]
            return "".join(result)
        if i > 64:
            raise ValueError("rank depth exceeded; playlist needs rebalancing")


def initial_ranks(count: int) -> list[str]:
    """Evenly spaced initial keys for `count` items."""
    ranks: list[str] = []
    prev: str | None = None
    for _ in range(count):
        prev = rank_between(prev, None)
        ranks.append(prev)
    return ranks
