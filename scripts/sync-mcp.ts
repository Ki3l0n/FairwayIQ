import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isPlaceholderApiKey } from "../src/golfkit.ts";

interface McpConfigFile {
  mcpServers?: Record<string, unknown>;
  [key: string]: unknown;
}

const DEFAULT_CONFIG_PATH = path.join(
  os.homedir(),
  ".gemini",
  "config",
  "mcp_config.json",
);

async function main(): Promise<void> {
  const apiKey = process.env.GOLFKIT_API_KEY;
  if (isPlaceholderApiKey(apiKey)) {
    console.error(
      "Error: GOLFKIT_API_KEY is missing or still set to a placeholder.",
    );
    console.error(
      "Create a key at https://golfkit.dev/app, save it in .env (or export it), and rerun `npm run setup:mcp`.",
    );
    process.exit(1);
  }

  const configPath = process.env.MCP_CONFIG_PATH || DEFAULT_CONFIG_PATH;
  let config: McpConfigFile = {};

  try {
    const raw = await readFile(configPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error(`Expected JSON object in ${configPath}`);
    }
    config = parsed as McpConfigFile;
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      config = {};
    } else {
      throw error;
    }
  }

  const mcpServers =
    typeof config.mcpServers === "object" &&
    config.mcpServers !== null &&
    !Array.isArray(config.mcpServers)
      ? { ...config.mcpServers }
      : {};

  mcpServers.golfkit = {
    serverUrl: "https://api.golfkit.dev/mcp",
    headers: {
      Authorization: `Bearer ${(apiKey as string).trim()}`,
    },
    disabled: false,
  };

  const nextConfig: McpConfigFile = {
    ...config,
    mcpServers,
  };

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(
    configPath,
    `${JSON.stringify(nextConfig, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );

  console.log(`Updated ${configPath} and enabled the "golfkit" MCP server.`);
  console.log(
    "Next: in Antigravity, open Plugins > Installed > MCP Servers and restart \"golfkit\".",
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
