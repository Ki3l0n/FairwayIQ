import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatMicrosUsd,
  getRequiredAttributions,
  GolfKitClient,
  GolfKitError,
} from "../src/golfkit.ts";

describe("GolfKitClient", () => {
  it("throws when GOLFKIT_API_KEY is missing or a placeholder", () => {
    const previous = process.env.GOLFKIT_API_KEY;
    try {
      delete process.env.GOLFKIT_API_KEY;
      assert.throws(() => new GolfKitClient(), /GOLFKIT_API_KEY/);
      assert.throws(
        () => new GolfKitClient({ apiKey: "gk_live_your_key_here" }),
        /GOLFKIT_API_KEY/,
      );
      assert.throws(
        () => new GolfKitClient({ apiKey: "REPLACE_WITH_GOLFKIT_API_KEY" }),
        /GOLFKIT_API_KEY/,
      );
    } finally {
      if (previous !== undefined) {
        process.env.GOLFKIT_API_KEY = previous;
      } else {
        delete process.env.GOLFKIT_API_KEY;
      }
    }
  });

  it("calls REST tools with bearer auth and parses body and headers", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          data: {
            terms: { version: "2026-12-17.2", odbl: true },
            courses: [{ courseId: "1", name: "Pebble Beach Golf Links" }],
          },
          usage: {
            tool: "search_courses",
            costMicros: 1000,
            balanceMicros: 999000,
            requestId: "req_123",
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Grassy-Cost-Micro": "1000",
            "X-Grassy-Balance-Micro": "999000",
            "X-Grassy-Terms": "2026-12-17.2",
          },
        },
      );
    };

    const client = new GolfKitClient({
      apiKey: "gk_test_123",
      fetchFn: mockFetch,
    });

    const result = await client.searchCourses({
      query: "Pebble Beach",
      limit: 3,
    });

    assert.equal(capturedUrl, "https://api.golfkit.dev/v1/tools/search_courses");
    assert.equal(capturedInit?.method, "POST");
    const reqHeaders = new Headers(capturedInit?.headers);
    assert.equal(reqHeaders.get("Authorization"), "Bearer gk_test_123");
    assert.equal(reqHeaders.get("Content-Type"), "application/json");
    assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
      query: "Pebble Beach",
      limit: 3,
    });

    assert.equal(result.usage?.requestId, "req_123");
    assert.equal(result.headers.costMicros, 1000);
    assert.equal(result.headers.balanceMicros, 999000);
    assert.equal(result.headers.terms, "2026-12-17.2");
  });

  it("throws GolfKitError with metadata on 401 and 429 responses", async () => {
    const unauthorizedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "unauthorized",
            message: "Invalid API key.",
            charged: false,
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );

    const client401 = new GolfKitClient({
      apiKey: "gk_test_bad",
      fetchFn: unauthorizedFetch,
    });

    await assert.rejects(
      () => client401.listFeedback(),
      (err: unknown) => {
        assert.ok(err instanceof GolfKitError);
        assert.equal(err.status, 401);
        assert.equal(err.code, "unauthorized");
        assert.equal(err.charged, false);
        return true;
      },
    );

    const rateLimitedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "rate_limited",
            message: "Slow down.",
            charged: false,
            refunded: true,
            requestId: "req_429",
            retryAfterSeconds: 12,
          },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "12",
          },
        },
      );

    const client429 = new GolfKitClient({
      apiKey: "gk_test_ok",
      fetchFn: rateLimitedFetch,
    });

    await assert.rejects(
      () => client429.searchCourses({ query: "Augusta" }),
      (err: unknown) => {
        assert.ok(err instanceof GolfKitError);
        assert.equal(err.status, 429);
        assert.equal(err.code, "rate_limited");
        assert.equal(err.refunded, true);
        assert.equal(err.requestId, "req_429");
        assert.equal(err.retryAfterSeconds, 12);
        return true;
      },
    );
  });
});

describe("helpers", () => {
  it("formats micros as USD", () => {
    assert.equal(formatMicrosUsd(0), "$0.00");
    assert.equal(formatMicrosUsd(1000), "$0.001");
    assert.equal(formatMicrosUsd(1500000), "$1.50");
    assert.equal(formatMicrosUsd(123456), "$0.123456");
  });

  it("extracts required attributions from terms", () => {
    assert.deepEqual(
      getRequiredAttributions({
        odbl: { license: "ODbL-1.0" },
        mapbox: { text: "© Mapbox © OpenStreetMap" },
        weather: { source: "Open-Meteo" },
      }),
      [
        "© OpenStreetMap contributors",
        "© Mapbox © OpenStreetMap (include 'Improve this map' link)",
        "Weather data by Open-Meteo.com",
      ],
    );
    assert.deepEqual(getRequiredAttributions({}), []);
  });
});
