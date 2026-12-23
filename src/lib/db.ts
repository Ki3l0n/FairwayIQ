import Dexie, { type EntityTable } from "dexie";
import type {
  ActiveRound,
  CoursePack,
  ImportedRound,
  ManualGreenNote,
  MyBagClub,
  OnCourseShot,
  SwingAnalysisRecord,
  TrackManSession,
} from "./types.ts";
import {
  applyCoursePackRetentionPolicy,
  REALTIME_OVERLAY_TTL_MS,
  RETAINED_COURSE_TTL_MS,
} from "./course-cache";

export { REALTIME_OVERLAY_TTL_MS, RETAINED_COURSE_TTL_MS };
export const COURSE_PACK_TTL_MS = REALTIME_OVERLAY_TTL_MS;

export class FairwayIQDB extends Dexie {
  coursePacks!: EntityTable<CoursePack, "courseId">;
  trackmanSessions!: EntityTable<TrackManSession, "id">;
  swingAnalyses!: EntityTable<SwingAnalysisRecord, "id">;
  onCourseShots!: EntityTable<OnCourseShot, "id">;
  importedRounds!: EntityTable<ImportedRound, "id">;
  myBagClubs!: EntityTable<MyBagClub, "id">;
  manualGreenNotes!: EntityTable<ManualGreenNote, "id">;
  activeRounds!: EntityTable<ActiveRound, "id">;

  constructor() {
    super("FairwayIQDB");
    this.version(1).stores({
      coursePacks: "courseId, downloadedAt, expiresAt",
      trackmanSessions: "id, importedAt",
      swingAnalyses: "id, jobId, createdAt",
      onCourseShots: "id, roundId, courseId, hole, club, timestamp",
      importedRounds: "id, courseName, playedAt",
      myBagClubs: "id, order, name",
      manualGreenNotes: "id, courseId, hole",
      activeRounds: "id, courseId, startedAt",
    });
  }
}

let dbInstance: FairwayIQDB | null = null;

export function getDb(): FairwayIQDB {
  if (!dbInstance) {
    dbInstance = new FairwayIQDB();
  }
  return dbInstance;
}

export const db =
  typeof window !== "undefined"
    ? getDb()
    : (new Proxy({} as FairwayIQDB, {
        get() {
          throw new Error("IndexedDB is only available in the browser.");
        },
      }));

/**
 * Enforces GolfKit's two-tier retention policy:
 * - Scorecards & OSM Course Shapes: kept up to 12 months (§5.6 Retained Data).
 * - Real-time Elevation & 3D Green Grids: stripped after 24 hours (§5.1a).
 * Never deletes user-owned data (onCourseShots, trackmanSessions, swingAnalyses, importedRounds, myBagClubs, manualGreenNotes).
 */
export async function purgeExpiredCoursePacks(now: number = Date.now()): Promise<number> {
  if (typeof window === "undefined") return 0;
  const database = getDb();
  const packs = await database.coursePacks.toArray();
  const deletedIds: string[] = [];
  const strippedPacks: CoursePack[] = [];

  for (const pack of packs) {
    const result = applyCoursePackRetentionPolicy(pack, now);
    if (result.action === "delete") {
      deletedIds.push(pack.courseId);
    } else if (result.action === "strip_realtime") {
      strippedPacks.push(result.pack);
    }
  }

  if (deletedIds.length > 0) {
    await database.coursePacks.bulkDelete(deletedIds);
  }
  if (strippedPacks.length > 0) {
    await database.coursePacks.bulkPut(strippedPacks);
  }
  return deletedIds.length + strippedPacks.length;
}

export const DEFAULT_BAG_CLUBS: MyBagClub[] = [
  { id: "club_driver", name: "Driver", shortName: "DR", order: 1, stockCarryM: 232, stockTotalM: 256, loftDeg: 10.5 },
  { id: "club_3w", name: "3 Wood", shortName: "3W", order: 2, stockCarryM: 210, stockTotalM: 228, loftDeg: 15 },
  { id: "club_5w", name: "5 Wood", shortName: "5W", order: 3, stockCarryM: 196, stockTotalM: 210, loftDeg: 18 },
  { id: "club_4h", name: "4 Hybrid", shortName: "4H", order: 4, stockCarryM: 184, stockTotalM: 196, loftDeg: 22 },
  { id: "club_5i", name: "5 Iron", shortName: "5i", order: 5, stockCarryM: 172, stockTotalM: 182, loftDeg: 25 },
  { id: "club_6i", name: "6 Iron", shortName: "6i", order: 6, stockCarryM: 161, stockTotalM: 170, loftDeg: 28 },
  { id: "club_7i", name: "7 Iron", shortName: "7i", order: 7, stockCarryM: 150, stockTotalM: 158, loftDeg: 32 },
  { id: "club_8i", name: "8 Iron", shortName: "8i", order: 8, stockCarryM: 138, stockTotalM: 145, loftDeg: 36 },
  { id: "club_9i", name: "9 Iron", shortName: "9i", order: 9, stockCarryM: 126, stockTotalM: 131, loftDeg: 40 },
  { id: "club_pw", name: "PW", shortName: "PW", order: 10, stockCarryM: 113, stockTotalM: 117, loftDeg: 45 },
  { id: "club_gw", name: "GW", shortName: "GW", order: 11, stockCarryM: 99, stockTotalM: 102, loftDeg: 50 },
  { id: "club_sw", name: "SW", shortName: "SW", order: 12, stockCarryM: 85, stockTotalM: 87, loftDeg: 54 },
  { id: "club_lw", name: "LW", shortName: "LW", order: 13, stockCarryM: 70, stockTotalM: 72, loftDeg: 58 },
  { id: "club_putter", name: "Putter", shortName: "PT", order: 14, stockCarryM: 0, stockTotalM: 0, loftDeg: 3 },
];

export async function seedDefaultBagIfEmpty(): Promise<void> {
  if (typeof window === "undefined") return;
  const database = getDb();
  const count = await database.myBagClubs.count();
  if (count === 0) {
    await database.myBagClubs.bulkPut(DEFAULT_BAG_CLUBS);
  }
}
