"""Maidenhead grid locators in the place search.

The expected positions are worked out by hand from the definition of the
grid, not by running the code under test.
"""
from __future__ import annotations

import pytest

from conftest import FakeInternet
from server.locator import locate


def test_a_six_character_locator_is_the_center_of_its_subsquare():
    # EN71kb. E: 4 fields of 20 degrees east of 180 W is 100 W. 7: 14 degrees
    # more, 86 W. k: 10 subsquares of 5 minutes, 85 W 10'. Center: 2.5 minutes
    # more, 85.125 W. N: 13 fields of 10 degrees north of 90 S is 40 N. 1: 41 N.
    # b: one subsquare of 2.5 minutes, 41 N 2.5'. Center: 1.25 more, 41.0625 N.
    assert locate("EN71kb") == {
        "name": "EN71kb",
        "region": "",
        "country": "",
        "latitude": 41.0625,
        "longitude": -85.125,
        "timezone": "",
        "grid": True,
        "coarse": False,
        "across_km": 7.0,
    }


def test_a_known_station_lies_inside_its_locator():
    # W1AW, the ARRL's station in Newington, Connecticut, gives FN31pr and
    # stands at about 41.7147 N, 72.7272 W.
    place = locate("FN31pr")
    assert place["latitude"] == pytest.approx(41.7292, abs=1e-4)
    assert place["longitude"] == pytest.approx(-72.7083, abs=1e-4)
    assert abs(place["latitude"] - 41.7147) <= 1.25 / 60
    assert abs(place["longitude"] - -72.7272) <= 2.5 / 60


def test_a_four_character_locator_is_accepted_and_marked_coarse():
    place = locate("EN71")
    assert (place["latitude"], place["longitude"]) == (41.5, -85.0)
    assert place["coarse"] is True
    # Two degrees of longitude at 41.5 N: 2 x 111.32 x cos(41.5) is 166.7 km,
    # about a hundred miles.
    assert place["across_km"] == pytest.approx(166.7, abs=0.1)
    # Near the equator the square is at its widest, toward a pole it is
    # taller than wide and the height is what counts.
    assert locate("JJ00")["across_km"] == pytest.approx(222.6, abs=0.1)
    assert locate("JR08")["across_km"] == pytest.approx(111.3, abs=0.1)
    # JO01 lies just east of London: the prime meridian is the edge of field J.
    assert (locate("JO01")["latitude"], locate("JO01")["longitude"]) == (51.5, 1.0)


def test_an_eight_character_locator_narrows_the_subsquare():
    place = locate("EN71kb37")
    # 3 of 10 across a 5 minute subsquare, then half a cell: 85 W 10' less
    # 1.5' less 0.25'. 7 of 10 up a 2.5 minute one, then half a cell.
    assert place["longitude"] == pytest.approx(-(85 + 10 / 60) + 1.75 / 60, abs=1e-4)
    assert place["latitude"] == pytest.approx(41 + (2.5 + 1.75 + 0.125) / 60, abs=1e-4)
    assert place["coarse"] is False
    assert place["across_km"] < 1


def test_the_corners_of_the_world_stay_on_it():
    low = locate("AA00aa00")
    high = locate("RR99xx99")
    assert (low["latitude"], low["longitude"]) == (-89.9979, -179.9958)
    assert (high["latitude"], high["longitude"]) == (89.9979, 179.9958)


def test_case_and_spaces_are_forgiven_and_the_name_is_tidied():
    for typed in ("en71kb", "EN71KB", "En71Kb", " EN71 kb ", "en 71 kb"):
        assert locate(typed)["name"] == "EN71kb", typed
        assert locate(typed)["latitude"] == 41.0625
    assert locate("en71")["name"] == "EN71"
    assert locate("fn31PR08")["name"] == "FN31pr08"


@pytest.mark.parametrize("text", [
    "", "E", "EN", "EN7", "EN71k", "EN71kb3", "EN71kb371",   # the wrong length
    "SN71", "ES71", "EN71ky", "EN71yb",                      # letters past the grid's edge
    "E171", "ENA1", "EN71k7", "71ENkb", "EN71kbab",          # the wrong kind of character
    "Paris", "Fort Wayne", "York", "EN71kb!", "EN-71",
])
def test_anything_else_is_not_a_locator(text):
    assert locate(text) is None


def test_the_place_search_answers_a_locator_without_asking_the_place_service(client, internet: FakeInternet):
    response = client.get("/api/places", params={"q": "en71kb"})
    assert response.status_code == 200
    places = response.json()["places"]
    assert len(places) == 1
    assert places[0]["name"] == "EN71kb"
    assert (places[0]["latitude"], places[0]["longitude"]) == (41.0625, -85.125)
    assert places[0]["grid"] is True
    # What the privacy page promises: a locator goes no further than the site.
    assert "geocoding-api.open-meteo.com" not in internet.calls

    # A town still goes to the place service, and is not a grid place.
    towns = client.get("/api/places", params={"q": "Philadelphia"}).json()["places"]
    assert towns[0]["name"] == "Philadelphia"
    assert "grid" not in towns[0]
    assert "geocoding-api.open-meteo.com" in internet.calls


def test_passes_are_predicted_for_a_locators_square(client):
    place = client.get("/api/places", params={"q": "FN20"}).json()["places"][0]
    response = client.get("/api/passes", params={
        "latitude": round(place["latitude"], 2), "longitude": round(place["longitude"], 2),
    })
    assert response.status_code == 200
    assert response.json()["observer"] == {"latitude": 40.5, "longitude": -75.0}


def test_the_page_offers_the_locator_and_keeps_it_out_of_what_it_stores():
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent
    index = (root / "web" / "index.html").read_text(encoding="utf-8")
    assert 'placeholder="Search a town, city or grid locator"' in index
    assert '<span id="where-zone">' in index
    app = (root / "web" / "app.js").read_text(encoding="utf-8")
    assert "grid: Boolean(raw.grid)," in app
    # The coarse note belongs to the result row only: the picked place is
    # cleaned before it is remembered or put in a calendar address.
    assert "chooseObserver(cleanObserver(results[Number(row.dataset.index)]));" in app
    assert "Pass times are shown in your own time zone for a grid locator." in app
    assert "A grid locator typed in that box is turned into a position by the site itself" in (
        root / "web" / "privacy" / "index.html"
    ).read_text(encoding="utf-8")
