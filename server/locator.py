"""Maidenhead grid locators: the way radio amateurs say where they are.

A locator names a box on the Earth, each pair of characters cutting the box
before it into smaller ones:

    EN        a field, 20 degrees of longitude by 10 of latitude
    EN71      a square, 2 degrees by 1
    EN71kb    a subsquare, 5 arc minutes by 2.5 (a few miles)
    EN71kb37  an extended square, 30 arc seconds by 15

The place search accepts one in place of a town name and answers with the
center of its box. Four characters are accepted but coarse: the box is about
a hundred miles across, and a pass seen from its center can differ from one
seen at its edge.
"""
from __future__ import annotations

import math
import re
from typing import Any

LOCATOR = re.compile(r"^([A-R]{2})([0-9]{2})(?:([A-X]{2})([0-9]{2})?)?$", re.IGNORECASE)

KM_PER_DEGREE = 111.32


def locate(text: str) -> dict[str, Any] | None:
    """The place a typed locator names, or None when the text is not one.

    Spaces and letter case are forgiven. The name comes back in the usual
    spelling: field in capitals, subsquare in small letters.
    """
    match = LOCATOR.match("".join(text.split()))
    if match is None:
        return None
    field, square, subsquare, extended = match.groups()
    field = field.upper()

    # The southwest corner, then each pair narrows it.
    longitude = -180.0 + (ord(field[0]) - ord("A")) * 20.0 + int(square[0]) * 2.0
    latitude = -90.0 + (ord(field[1]) - ord("A")) * 10.0 + int(square[1]) * 1.0
    width, height = 2.0, 1.0
    name = field + square
    if subsquare:
        subsquare = subsquare.lower()
        width, height = 2.0 / 24, 1.0 / 24
        longitude += (ord(subsquare[0]) - ord("a")) * width
        latitude += (ord(subsquare[1]) - ord("a")) * height
        name += subsquare
    if extended:
        width, height = width / 10, height / 10
        longitude += int(extended[0]) * width
        latitude += int(extended[1]) * height
        name += extended

    latitude += height / 2
    longitude += width / 2
    across = max(
        width * KM_PER_DEGREE * math.cos(math.radians(latitude)),
        height * KM_PER_DEGREE,
    )
    return {
        "name": name,
        "region": "",
        "country": "",
        "latitude": round(latitude, 4),
        "longitude": round(longitude, 4),
        # A locator carries no time zone; the page shows the visitor's own.
        "timezone": "",
        "grid": True,
        "coarse": subsquare is None,
        "across_km": round(across, 1),
    }
