import os
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

os.environ["DISABLE_RATE_LIMIT"] = "false"

import main  # noqa: E402


class PryzzBackendAuditTests(unittest.TestCase):
    def setUp(self) -> None:
        main._IP_REQUEST_LOG.clear()
        main._PRICE_OBSERVATIONS.clear()
        self.client = TestClient(main.app)

    def test_validate_external_url_rejects_unsafe_schemes(self) -> None:
        self.assertEqual(
            main.validate_external_url("https://jumia.com.ng/item"),
            "https://jumia.com.ng/item",
        )
        self.assertIsNone(main.validate_external_url("javascript:alert(1)"))
        self.assertIsNone(main.validate_external_url("data:text/html,hi"))
        self.assertIsNone(main.validate_external_url("/relative/path"))

    def test_no_fabricated_prices_when_live_sources_empty(self) -> None:
        empty_venues = {
            "resolved_location": "GRA, Port Harcourt",
            "user_lat": 4.779,
            "user_lon": 7.012,
            "location_source": "Geoapify Places Live (OSM)",
            "venues": [
                {
                    "name": "Market Square GRA",
                    "address": "Tombia Ext, Port Harcourt",
                    "shop_type": "supermarket",
                    "availability_note": "Verified venue · call ahead for shelf price/stock",
                    "distance": "1.8 km",
                    "distance_km": 1.8,
                    "eta_mins": 6,
                    "distance_mode": "road_routing",
                    "lat": 4.8242,
                    "lon": 7.0021,
                    "maps_url": "https://www.google.com/maps/dir/?api=1&destination=4.824200,7.002100",
                }
            ],
        }

        with (
            patch.object(main, "fetch_real_venues", AsyncMock(return_value=empty_venues)),
            patch.object(main, "fetch_live_fx_rates", AsyncMock(return_value=({"NGN": 1385.0, "USD": 1.0, "EUR": 0.92, "GBP": 0.77}, "live"))),
            patch.object(main, "fetch_jiji_listings", AsyncMock(return_value=[])),
            patch.object(main, "fetch_serper_snippets", AsyncMock(return_value=[])),
        ):
            resp = self.client.post(
                "/api/search",
                json={"query": "Nonexistent Quantum Widget X99", "location": "GRA, Port Harcourt", "currency": "NGN"},
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertFalse(data["price_verified"])
            self.assertIsNone(data["best_price"])
            self.assertIsNone(data["median_price"])
            self.assertEqual(data["listings"], [])
            self.assertEqual(data["observations"], [])
            self.assertEqual(len(data["venues"]), 1)
            self.assertEqual(data["venues"][0]["distance_mode"], "road_routing")

    def test_cors_restricts_untrusted_origins(self) -> None:
        resp_ok = self.client.options(
            "/api/search",
            headers={
                "Origin": "https://pryzz.vercel.app",
                "Access-Control-Request-Method": "POST",
            },
        )
        self.assertEqual(resp_ok.headers.get("access-control-allow-origin"), "https://pryzz.vercel.app")

        resp_bad = self.client.options(
            "/api/search",
            headers={
                "Origin": "https://evil-phishing-site.example",
                "Access-Control-Request-Method": "POST",
            },
        )
        self.assertIsNone(resp_bad.headers.get("access-control-allow-origin"))

    def test_rate_limiter_enforces_threshold(self) -> None:
        os.environ.pop("GEOAPIFY_API_KEY", None)
        with patch("main.httpx.AsyncClient") as mock_client:
            mock_inst = mock_client.return_value.__aenter__.return_value
            mock_inst.get = AsyncMock(side_effect=Exception("skip external call"))
            for _ in range(main._RATE_LIMIT_MAX_REQ):
                r = self.client.post("/api/reverse-geocode", json={"lat": 4.8, "lon": 7.0})
                self.assertEqual(r.status_code, 200)

            r_blocked = self.client.post("/api/reverse-geocode", json={"lat": 4.8, "lon": 7.0})
            self.assertEqual(r_blocked.status_code, 429)

    def test_broadened_category_detection(self) -> None:
        self.assertEqual(main.detect_category("Ibom Air flight ticket Lagos to Abuja"), "flights")
        self.assertEqual(main.detect_category("shortlet apartment in Lekki"), "hotels")
        self.assertEqual(main.detect_category("best buka for amala"), "restaurants")
        self.assertEqual(main.detect_category("chilled zobo drink"), "drinks")
        self.assertEqual(main.detect_category("gala and chin chin snacks"), "snacks")
        self.assertEqual(main.detect_category("ankara kaftan outfit"), "boutiques")
        self.assertEqual(main.detect_category("20000mah power bank"), "tech")

    def test_narrowing_filters_and_venue_price_enrichment(self) -> None:
        constraints = main.extract_query_constraints("Apple iPhone 16 Pro 256GB under 950000 near GRA")
        self.assertIn("256gb", constraints["specs"])
        self.assertEqual(constraints["max_price"], 950000.0)
        self.assertEqual(main.clean_retail_query("cheapest 1L Peak milk near GRA"), "1L Peak milk")

        listings = [
            main.MarketListing(
                title="Apple iPhone 16 Pro 256GB",
                merchant="Slot Nigeria",
                condition="New",
                price=900000.0,
                currency_symbol="₦",
                url="https://slot.ng/iphone",
                source="Google Shopping",
                checked_at="2026-12-19T16:00:00Z",
            ),
            main.MarketListing(
                title="Apple iPhone 16 Pro 128GB",
                merchant="Other Store",
                condition="New",
                price=800000.0,
                currency_symbol="₦",
                url="https://example.com/128",
                source="Google Shopping",
                checked_at="2026-12-19T16:00:00Z",
            ),
        ]
        narrowed = main.apply_narrowing_filters(listings, constraints)
        self.assertEqual(len(narrowed), 1)
        self.assertEqual(narrowed[0].merchant, "Slot Nigeria")

        venues = main.enrich_venues_with_prices(
            [
                {
                    "name": "Slot Nigeria",
                    "address": "GRA",
                    "shop_type": "electronics",
                    "availability_note": "",
                    "distance": "1.2 km",
                    "distance_km": 1.2,
                    "eta_mins": 5,
                    "distance_mode": "road_routing",
                    "lat": 4.8,
                    "lon": 7.0,
                    "maps_url": "https://www.google.com/maps/dir/?api=1&destination=4.8,7.0",
                },
                {
                    "name": "Market Square GRA",
                    "address": "GRA",
                    "shop_type": "supermarket",
                    "availability_note": "",
                    "distance": "2.0 km",
                    "distance_km": 2.0,
                    "eta_mins": 7,
                    "distance_mode": "road_routing",
                    "lat": 4.81,
                    "lon": 7.01,
                    "maps_url": "https://www.google.com/maps/dir/?api=1&destination=4.81,7.01",
                },
            ],
            {},
            900000.0,
            narrowed,
            "NGN",
        )
        self.assertEqual(venues[0].price_basis, "venue_listed")
        self.assertEqual(venues[0].estimated_price, 900000.0)
        self.assertEqual(venues[1].price_basis, "regional_estimate")
        self.assertEqual(venues[1].estimated_price, 900000.0)


if __name__ == "__main__":
    unittest.main()
