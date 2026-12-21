export const DEFAULT_GOLFKIT_BASE_URL = "https://api.golfkit.dev";

export const GOLFKIT_TOOLS = [
  "search_courses",
  "get_course",
  "get_course_score",
  "get_course_profile",
  "get_course_contact",
  "get_course_logo",
  "get_course_sentiment",
  "find_courses_by_architect",
  "get_course_environment",
  "list_tees",
  "get_tee",
  "get_tee_rating",
  "get_tee_scorecard",
  "get_hole_yardage",
  "get_course_handicap",
  "recommend_tee",
  "get_strokes_on_hole",
  "score_hole",
  "list_holes",
  "get_hole",
  "get_green",
  "request_course_refresh",
  "get_course_refresh",
  "get_green_shape",
  "get_fairway",
  "get_bunkers",
  "get_water",
  "get_tee_boxes",
  "request_location",
  "get_shared_location",
  "locate_golfer",
  "get_green_distances",
  "get_hazard_distances",
  "get_distance_to_point",
  "get_layup",
  "get_hole_elevation",
  "get_elevation_at_point",
  "get_plays_like",
  "get_green_3d",
  "get_green_slope",
  "get_putt_read",
  "list_pro_metrics",
  "get_pro_range",
  "prepare_swing_session",
  "start_swing_analysis",
  "get_swing_status",
  "get_swing_score",
  "get_swing_findings",
  "get_swing_coaching",
  "get_swing_frames",
  "get_swing_metrics",
  "start_shot_tracer",
  "get_shot_tracer",
  "delete_swing_analysis",
  "get_daily_challenge",
  "get_surface_at_point",
  "get_game_pin_positions",
  "get_playable_hole",
  "get_playable_nine",
  "get_playable_course",
  "bake_course",
  "get_bake_status",
  "search_tee_times",
  "get_booking_options",
  "get_hole_map",
  "get_course_map",
  "get_wind",
  "get_hole_wind",
  "get_round_wind",
  "get_balance",
  "get_usage",
  "get_licensing",
  "start_licensing_checkout",
  "submit_feedback",
  "get_feedback",
  "list_feedback",
] as const;

export type GolfKitToolName = (typeof GOLFKIT_TOOLS)[number];

export interface GolfKitTerms {
  version?: string;
  url?: string;
  rule?: string;
  odbl?: unknown;
  mapbox?: unknown;
  weather?: unknown;
  elevationAttribution?: string;
  [key: string]: unknown;
}

export interface GolfKitUsage {
  tool: string;
  costMicros: number;
  balanceMicros: number;
  requestId?: string;
  charged?: boolean;
  notChargedReason?: string;
  breakdown?: unknown;
}

export interface GolfKitResponse<TData = Record<string, unknown>> {
  data: TData;
  usage?: GolfKitUsage;
  headers: {
    costMicros: number | null;
    balanceMicros: number | null;
    terms: string | null;
  };
}

export interface GolfKitClientOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export interface SearchCoursesArgs {
  query?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  limit?: number;
}

export interface CourseIdArgs {
  courseId: string | number;
}

export interface GetTeeScorecardArgs {
  courseId: string | number;
  tee: string;
  gender?: "M" | "F";
  handicapIndex?: number | string;
  courseHandicap?: number;
  allowancePercent?: number;
}

export interface ListHolesArgs {
  courseId: string | number;
  tee?: string;
  gender?: "M" | "F";
}

export interface GetHoleArgs {
  courseId: string | number;
  hole: number;
  tee?: string;
  gender?: "M" | "F";
}

export interface ListFeedbackArgs {
  status?:
    | "received"
    | "triaged"
    | "in_progress"
    | "fixed"
    | "stored"
    | "declined"
    | "duplicate";
  limit?: number;
  cursor?: string;
}

export interface GolfKitToolData extends Record<string, unknown> {
  terms?: GolfKitTerms;
  elevationAttribution?: string;
}

export interface GolfKitErrorOptions {
  status: number;
  code: string;
  message: string;
  charged?: boolean;
  refunded?: boolean;
  requestId?: string;
  retryAfterSeconds?: number;
  terms?: GolfKitTerms;
}

export class GolfKitError extends Error {
  readonly status: number;
  readonly code: string;
  readonly charged?: boolean;
  readonly refunded?: boolean;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly terms?: GolfKitTerms;

  constructor(options: GolfKitErrorOptions) {
    super(options.message);
    this.name = "GolfKitError";
    this.status = options.status;
    this.code = options.code;
    this.charged = options.charged;
    this.refunded = options.refunded;
    this.requestId = options.requestId;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.terms = options.terms;
  }
}

const PLACEHOLDER_KEYS = new Set([
  "gk_live_your_key_here",
  "REPLACE_WITH_GOLFKIT_API_KEY",
]);

function parseOptionalInt(value: string | null): number | null {
  if (value === null || value.trim() === "") {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPlaceholderApiKey(key: string | undefined): boolean {
  if (!key) {
    return true;
  }
  const trimmed = key.trim();
  return trimmed.length === 0 || PLACEHOLDER_KEYS.has(trimmed);
}

export function formatMicrosUsd(micros: number): string {
  const usd = micros / 1_000_000;
  const fixed = usd.toFixed(6).replace(/0+$/, "");
  const decimals = fixed.split(".")[1] ?? "";
  if (decimals.length < 2) {
    return `$${usd.toFixed(2)}`;
  }
  return `$${fixed}`;
}

export function getRequiredAttributions(
  terms?: GolfKitTerms,
  elevationAttribution?: string,
): string[] {
  const attributions: string[] = [];

  if (terms?.odbl) {
    attributions.push("© OpenStreetMap contributors");
  }
  if (terms?.mapbox) {
    attributions.push(
      "© Mapbox © OpenStreetMap (include 'Improve this map' link)",
    );
  }
  if (terms?.weather) {
    attributions.push("Weather data by Open-Meteo.com");
  }

  const elevation =
    elevationAttribution ??
    (typeof terms?.elevationAttribution === "string"
      ? terms.elevationAttribution
      : undefined);
  if (elevation && elevation.trim().length > 0) {
    attributions.push(elevation.trim());
  }

  return attributions;
}

export class GolfKitClient {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetchFn: typeof fetch;

  constructor(options: GolfKitClientOptions = {}) {
    const apiKey = options.apiKey ?? process.env.GOLFKIT_API_KEY;
    if (isPlaceholderApiKey(apiKey)) {
      throw new Error(
        "Missing or placeholder GOLFKIT_API_KEY. Create a key at https://golfkit.dev/app and set it in .env or your environment.",
      );
    }

    const baseUrl =
      options.baseUrl ??
      process.env.GOLFKIT_BASE_URL ??
      DEFAULT_GOLFKIT_BASE_URL;

    this.#apiKey = (apiKey as string).trim();
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#fetchFn = options.fetchFn ?? globalThis.fetch;
  }

  static async listTools(
    baseUrl: string = process.env.GOLFKIT_BASE_URL ?? DEFAULT_GOLFKIT_BASE_URL,
    fetchFn: typeof fetch = globalThis.fetch,
  ): Promise<unknown> {
    const normalized = baseUrl.replace(/\/+$/, "");
    const response = await fetchFn(`${normalized}/v1/tools`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new GolfKitError({
        status: response.status,
        code: "catalog_error",
        message: `Failed to fetch GolfKit tool catalog (${response.status} ${response.statusText})`,
      });
    }

    return response.json();
  }

  async listTools(): Promise<unknown> {
    return GolfKitClient.listTools(this.#baseUrl, this.#fetchFn);
  }

  async callTool<
    TData = GolfKitToolData,
    TArgs extends object = Record<string, unknown>,
  >(tool: GolfKitToolName, args?: TArgs): Promise<GolfKitResponse<TData>> {
    const response = await this.#fetchFn(`${this.#baseUrl}/v1/tools/${tool}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.#apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(args ?? {}),
    });

    const headers = {
      costMicros: parseOptionalInt(response.headers.get("X-Grassy-Cost-Micro")),
      balanceMicros: parseOptionalInt(
        response.headers.get("X-Grassy-Balance-Micro"),
      ),
      terms: response.headers.get("X-Grassy-Terms"),
    };

    const rawText = await response.text();
    let parsed: unknown = undefined;
    if (rawText.length > 0) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = undefined;
      }
    }

    if (!response.ok) {
      const errorObj =
        isRecord(parsed) && isRecord(parsed.error) ? parsed.error : undefined;
      const retryHeader = parseOptionalInt(response.headers.get("Retry-After"));
      const retryAfterSeconds =
        typeof errorObj?.retryAfterSeconds === "number"
          ? errorObj.retryAfterSeconds
          : (retryHeader ?? undefined);

      throw new GolfKitError({
        status: response.status,
        code:
          typeof errorObj?.code === "string"
            ? errorObj.code
            : `http_${response.status}`,
        message:
          typeof errorObj?.message === "string"
            ? errorObj.message
            : rawText || response.statusText || `HTTP ${response.status}`,
        charged:
          typeof errorObj?.charged === "boolean"
            ? errorObj.charged
            : undefined,
        refunded:
          typeof errorObj?.refunded === "boolean"
            ? errorObj.refunded
            : undefined,
        requestId:
          typeof errorObj?.requestId === "string"
            ? errorObj.requestId
            : undefined,
        retryAfterSeconds,
        terms: isRecord(errorObj?.terms)
          ? (errorObj.terms as GolfKitTerms)
          : undefined,
      });
    }

    if (!isRecord(parsed)) {
      throw new GolfKitError({
        status: response.status,
        code: "invalid_response",
        message: `Expected JSON object response from GolfKit tool "${tool}".`,
      });
    }

    const data = ("data" in parsed ? parsed.data : parsed) as TData;
    const usage = isRecord(parsed.usage)
      ? (parsed.usage as unknown as GolfKitUsage)
      : undefined;

    return { data, usage, headers };
  }

  searchCourses<TData = GolfKitToolData>(
    args: SearchCoursesArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, SearchCoursesArgs>("search_courses", args);
  }

  getCourse<TData = GolfKitToolData>(
    args: CourseIdArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, CourseIdArgs>("get_course", args);
  }

  listTees<TData = GolfKitToolData>(
    args: CourseIdArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, CourseIdArgs>("list_tees", args);
  }

  getTeeScorecard<TData = GolfKitToolData>(
    args: GetTeeScorecardArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, GetTeeScorecardArgs>("get_tee_scorecard", args);
  }

  listHoles<TData = GolfKitToolData>(
    args: ListHolesArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, ListHolesArgs>("list_holes", args);
  }

  getHole<TData = GolfKitToolData>(
    args: GetHoleArgs,
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, GetHoleArgs>("get_hole", args);
  }

  getBalance<TData = GolfKitToolData>(): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData>("get_balance", {});
  }

  getUsage<TData = GolfKitToolData>(): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData>("get_usage", {});
  }

  listFeedback<TData = GolfKitToolData>(
    args: ListFeedbackArgs = {},
  ): Promise<GolfKitResponse<TData>> {
    return this.callTool<TData, ListFeedbackArgs>("list_feedback", args);
  }
}
