import type { TrackManShot } from "./types.ts";

export interface TrackManMatchCandidate {
  shot: TrackManShot;
  deltaSec: number; // videoEffective - shot.timestamp in seconds
  absDeltaSec: number;
  confidence: "exact" | "close" | "possible";
}

export interface VideoTimestampInfo {
  timestampMs: number;
  source: "mp4_mvhd" | "file_lastModified";
}

const MAC_EPOCH_OFFSET_SEC = 2_082_844_800; // Seconds between 1904-01-01 and 1970-01-01

export function matchVideoToTrackMan(
  videoTimestampMs: number,
  clockOffsetSec: number,
  shots: TrackManShot[],
  windowSec = 15,
): TrackManMatchCandidate[] {
  const effectiveVideoMs = videoTimestampMs + clockOffsetSec * 1000;
  const candidates: TrackManMatchCandidate[] = [];

  for (const shot of shots) {
    const deltaSec = (effectiveVideoMs - shot.timestamp) / 1000;
    const absDeltaSec = Math.abs(deltaSec);
    if (absDeltaSec <= windowSec) {
      const confidence: TrackManMatchCandidate["confidence"] =
        absDeltaSec <= 3 ? "exact" : absDeltaSec <= 8 ? "close" : "possible";
      candidates.push({
        shot,
        deltaSec,
        absDeltaSec,
        confidence,
      });
    }
  }

  candidates.sort((a, b) => a.absDeltaSec - b.absDeltaSec);
  return candidates;
}

function findMvhdTimestampMs(buffer: ArrayBuffer): number | null {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;
  // Scan for ASCII "mvhd" (0x6d 0x76 0x68 0x64)
  for (let i = 4; i < len - 24; i++) {
    if (
      bytes[i] === 0x6d &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x68 &&
      bytes[i + 3] === 0x64
    ) {
      const version = bytes[i + 4];
      let creationTimeSec = 0;
      if (version === 0) {
        creationTimeSec = view.getUint32(i + 8, false);
      } else if (version === 1 && i + 16 < len) {
        const high = view.getUint32(i + 8, false);
        const low = view.getUint32(i + 12, false);
        creationTimeSec = high * 0x100000000 + low;
      } else {
        continue;
      }

      const unixSec = creationTimeSec - MAC_EPOCH_OFFSET_SEC;
      // Accept plausible timestamps between 2015 and 2035
      if (unixSec >= 1_420_070_400 && unixSec <= 2_051_222_400) {
        return unixSec * 1000;
      }
    }
  }
  return null;
}

export async function extractVideoTimestamp(file: File): Promise<VideoTimestampInfo> {
  const fallbackMs = file.lastModified || Date.now();
  try {
    const chunkSize = 262_144; // 256 KB
    const headBuf = await file.slice(0, Math.min(file.size, chunkSize)).arrayBuffer();
    const fromHead = findMvhdTimestampMs(headBuf);
    if (fromHead !== null) {
      return { timestampMs: fromHead, source: "mp4_mvhd" };
    }

    if (file.size > chunkSize) {
      const start = Math.max(0, file.size - chunkSize);
      const tailBuf = await file.slice(start, file.size).arrayBuffer();
      const fromTail = findMvhdTimestampMs(tailBuf);
      if (fromTail !== null) {
        return { timestampMs: fromTail, source: "mp4_mvhd" };
      }
    }
  } catch {
    // Fall back safely to file.lastModified
  }

  return { timestampMs: fallbackMs, source: "file_lastModified" };
}
