import {
  formatMicrosUsd,
  GolfKitClient,
  GolfKitError,
} from "./golfkit.ts";

const checkBalance = process.argv.includes("--balance");

async function main(): Promise<void> {
  // Step A: Public catalog reachability check (no API key required)
  const catalog = await GolfKitClient.listTools();
  const toolCount = extractToolCount(catalog);
  console.log(
    toolCount !== null
      ? `Catalog reachable: ${toolCount} tools available.`
      : "Catalog reachable.",
  );

  // Step B: Instantiate authenticated client (never logs the key)
  const client = new GolfKitClient();

  // Step C: Free authentication check via list_feedback (requires no balance)
  await client.listFeedback({ limit: 1 });
  console.log("Auth OK: list_feedback succeeded (free call).");

  // Step D: Optional prepaid balance check ($0.001)
  if (checkBalance) {
    const balanceRes = await client.getBalance();
    const balanceMicros =
      balanceRes.usage?.balanceMicros ?? balanceRes.headers.balanceMicros;
    const costMicros =
      balanceRes.usage?.costMicros ?? balanceRes.headers.costMicros;

    console.log(
      `Balance: ${balanceMicros !== null ? formatMicrosUsd(balanceMicros) : "unknown"}` +
        (costMicros !== null ? ` (check cost: ${formatMicrosUsd(costMicros)})` : ""),
    );
    const toolGroups =
      balanceRes.data.toolGroups ??
      balanceRes.data.enabledToolGroups ??
      balanceRes.data.groups;
    if (toolGroups !== undefined) {
      console.log(`Enabled tool groups: ${JSON.stringify(toolGroups)}`);
    }
  } else {
    console.log(
      "Tip: Run `npm run verify -- --balance` to check your prepaid balance ($0.001).",
    );
  }
}

function extractToolCount(catalog: unknown): number | null {
  if (Array.isArray(catalog)) {
    return catalog.length;
  }
  if (
    typeof catalog === "object" &&
    catalog !== null &&
    "tools" in catalog &&
    Array.isArray(catalog.tools)
  ) {
    return catalog.tools.length;
  }
  return null;
}

main().catch((error: unknown) => {
  if (error instanceof GolfKitError) {
    console.error(
      `GolfKit API error (${error.status} ${error.code}): ${error.message}`,
    );
    if (error.status === 401) {
      console.error(
        "Check that GOLFKIT_API_KEY in .env or your environment is a valid key from https://golfkit.dev/app.",
      );
    }
    if (error.requestId) {
      console.error(`Request ID: ${error.requestId}`);
    }
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(String(error));
  }
  process.exit(1);
});
