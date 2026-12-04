import type { PageSeed } from "../pageParts";
import { elo2027Page } from "./elo2027";

/**
 * The pages the repository holds, by the slug of the conference each is for. Apart from the
 * configurations (conferences/index.ts), which are read as a list of configurations.
 */
export const conferencePages: Record<string, PageSeed> = { elo2027: elo2027Page };
