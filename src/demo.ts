import {
  formatMicrosUsd,
  getRequiredAttributions,
  GolfKitClient,
  GolfKitError,
  type GolfKitTerms,
} from "./golfkit.ts";

interface CourseSummary {
  courseId?: string | number;
  id?: string | number;
  name?: string;
  city?: string;
  state?: string;
  country?: string;
  location?: string;
  hasVerifiedGeometry?: boolean;
  geometryAvailable?: boolean;
}

interface SearchCoursesResult {
  terms?: GolfKitTerms;
  courses?: CourseSummary[];
  results?: CourseSummary[];
}

const query = process.argv.slice(2).join(" ").trim() || "Pebble Beach";

async function main(): Promise<void> {
  const client = new GolfKitClient();
  const res = await client.searchCourses<SearchCoursesResult>({
    query,
    limit: 3,
  });

  const courses = res.data.courses ?? res.data.results ?? [];
  console.log(`Query: "${query}" (${courses.length} result(s))`);

  for (const course of courses) {
    const id = course.courseId ?? course.id ?? "?";
    const name = course.name ?? "Unknown course";
    const location =
      course.location ??
      [course.city, course.state, course.country].filter(Boolean).join(", ");
    const hasGeometry =
      course.hasVerifiedGeometry ?? course.geometryAvailable ?? false;

    console.log(
      `- [${id}] ${name}${location ? ` — ${location}` : ""} (verified geometry: ${hasGeometry ? "yes" : "no"})`,
    );
  }

  const costMicros = res.usage?.costMicros ?? res.headers.costMicros;
  const balanceMicros = res.usage?.balanceMicros ?? res.headers.balanceMicros;
  const parts: string[] = [];
  if (costMicros !== null) {
    parts.push(`cost: ${formatMicrosUsd(costMicros)}`);
  }
  if (balanceMicros !== null) {
    parts.push(`balance: ${formatMicrosUsd(balanceMicros)}`);
  }
  if (parts.length > 0) {
    console.log(`Usage: ${parts.join(", ")}`);
  }

  const attributions = getRequiredAttributions(res.data.terms);
  if (attributions.length > 0) {
    console.log(`Attributions required: ${attributions.join(" | ")}`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof GolfKitError) {
    console.error(
      `GolfKit API error (${error.status} ${error.code}): ${error.message}`,
    );
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(String(error));
  }
  process.exit(1);
});
