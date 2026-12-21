import type {
  ClubModelSuggestion,
  FittingRegion,
  MyBagClub,
  ShaftFlex,
} from "./types.ts";

export interface MarketplaceLink {
  id: string;
  name: string;
  badge: string;
  url: string;
  shipsToRegion: boolean;
}

export interface TradeInLink {
  id: string;
  name: string;
  subtitle: string;
  url: string;
}

export function getCurrencyForRegion(region: FittingRegion): {
  code: "EUR" | "GBP" | "USD";
  symbol: string;
  label: string;
} {
  if (region === "uk") return { code: "GBP", symbol: "£", label: "UK (£)" };
  if (region === "us") return { code: "USD", symbol: "$", label: "US ($)" };
  return { code: "EUR", symbol: "€", label: "Ireland / EU (€)" };
}

export function buildMarketplaceSearchLinks(params: {
  query: string;
  category: ClubModelSuggestion["category"];
  handedness: "right" | "left";
  flex?: ShaftFlex;
  region: FittingRegion;
  brand?: string;
}): MarketplaceLink[] {
  const parts = [params.query.trim()];
  if (params.handedness === "left") {
    parts.push("left handed");
  }
  const encodedQuery = encodeURIComponent(parts.join(" "));
  const golfbidderDomain =
    params.region === "uk" ? "www.golfbidder.co.uk" : "www.golfbidder.com";

  const links: MarketplaceLink[] = [
    {
      id: "golfbidder",
      name: "Golfbidder",
      badge: params.region === "uk" ? "UK" : "EU / IE",
      url: `https://${golfbidderDomain}/catalogsearch/result/?q=${encodedQuery}`,
      shipsToRegion: params.region !== "us",
    },
    {
      id: "golfclubs4cash",
      name: "GolfClubs4Cash",
      badge: "UK & EU",
      url: `https://www.golfclubs4cash.co.uk/search?q=${encodedQuery}`,
      shipsToRegion: params.region !== "us",
    },
    {
      id: "2ndswing",
      name: "2nd Swing",
      badge: "US",
      url: `https://www.2ndswing.com/catalogsearch/result/?q=${encodedQuery}`,
      shipsToRegion: params.region === "us",
    },
  ];

  const isCallaway =
    (params.brand ?? "").toLowerCase().includes("callaway") ||
    params.query.toLowerCase().includes("callaway") ||
    (params.brand ?? "").toLowerCase().includes("odyssey");

  if (isCallaway) {
    const cpoHost =
      params.region === "us"
        ? "www.callawaygolfpreowned.com"
        : "eu.callawaygolfpreowned.com";
    links.push({
      id: "callaway_preowned",
      name: "Callaway Pre-Owned",
      badge: params.region === "us" ? "US" : "EU",
      url: `https://${cpoHost}/search?q=${encodedQuery}`,
      shipsToRegion: true,
    });
  }

  return links.sort((a, b) => Number(b.shipsToRegion) - Number(a.shipsToRegion));
}

export function buildTradeInLinks(region: FittingRegion): TradeInLink[] {
  const golfbidderDomain =
    region === "uk" ? "www.golfbidder.co.uk" : "www.golfbidder.com";

  const links: TradeInLink[] = [
    {
      id: "golfbidder_trade",
      name: "Golfbidder Sell / Part-Exchange",
      subtitle: "Combined basket cash or upgrade credit (EU & UK)",
      url: `https://${golfbidderDomain}/sell-or-part-exchange`,
    },
    {
      id: "gc4c_trade",
      name: "GolfClubs4Cash Trade-In",
      subtitle: "Instant quote portal with UK & European shipping",
      url: "https://www.golfclubs4cash.co.uk/pages/trade-in-page",
    },
    {
      id: "2ndswing_trade",
      name: "2nd Swing Trade-In",
      subtitle: "Trade-in value estimator (US / international)",
      url: "https://www.2ndswing.com/trade-in",
    },
  ];

  if (region === "us") {
    return [links[2], links[0], links[1]];
  }
  return links;
}

export function formatTradeInClipboardText(
  clubs: MyBagClub[],
  handedness: "right" | "left",
  currencySymbol: string,
): string {
  const candidates = clubs.filter((c) => c.tradeInCandidate);
  const targetList = candidates.length > 0 ? candidates : clubs;
  const lines = [
    `Trade-In List (${handedness === "left" ? "Left-Handed" : "Right-Handed"})`,
    "Club | Brand & Model | Loft | Flex | Condition | Est. Trade-In",
  ];
  let total = 0;

  for (const c of targetList) {
    const modelText = [c.brand, c.model].filter(Boolean).join(" ") || "—";
    const loftText = c.loftDeg !== undefined ? `${c.loftDeg}°` : "—";
    const flexText = c.shaftFlex ?? "—";
    const condText = c.condition ? c.condition.replace("_", " ") : "—";
    const val = c.estimatedTradeInValue ?? 0;
    total += val;
    const valText =
      c.estimatedTradeInValue !== undefined
        ? `${currencySymbol}${val.toFixed(0)}`
        : "Quote needed";
    lines.push(
      `${c.name} | ${modelText} | ${loftText} | ${flexText} | ${condText} | ${valText}`,
    );
  }

  if (total > 0) {
    lines.push(`Total Est. Trade-In: ${currencySymbol}${total.toFixed(0)}`);
  }

  return lines.join("\n");
}
