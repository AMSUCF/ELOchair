-- Moving over (spec 05, §1.4). From this version on, what a proposal shows of a person is the
-- proposal's own entry for them (contribution_entries), and no longer their profile. So that
-- nothing changes for anyone on the day this lands, everyone who is on a proposal gets an entry
-- that says what the proposal showed of them that day:
--   - someone who has confirmed: the name and the affiliation of their profile, and one bio of
--     their profile's (the one in the proposal's language, else the one in the conference's
--     main language, else the first there is by the language's code);
--   - someone who is invited: the name and the affiliation the owner typed, and nothing of
--     their profile.
-- Someone who declined or left gets none: the chairs go on seeing what the owner typed for
-- them, which stays on their row of contributions.
--
-- The statement is the one the app itself runs for whoever has no entry (giveEntries in
-- apps/server/src/services/entries.ts): when a proposal is started, when someone is invited,
-- and at every start of the server. This copy is the one that ran on the day, and is not
-- edited afterwards.
INSERT INTO "contribution_entries" ("submission_id", "person_id", "name", "affiliation", "bio")
SELECT c."submission_id", c."person_id",
  CASE WHEN c."status" = 'confirmed'
    THEN nullif(btrim(p."display_name"), '')
    ELSE nullif(btrim(c."invited_name"), '') END,
  CASE WHEN c."status" = 'confirmed'
    THEN nullif(btrim(p."affiliation"), '')
    ELSE nullif(btrim(c."invited_affiliation"), '') END,
  CASE WHEN c."status" = 'confirmed' AND jsonb_typeof(p."bios") = 'object' THEN coalesce(
    nullif(btrim(p."bios" ->> s."language", E' \t\n\r'), ''),
    nullif(btrim(p."bios" ->> (k."config" ->> 'defaultLanguage'), E' \t\n\r'), ''),
    (SELECT btrim(b."value", E' \t\n\r') FROM jsonb_each_text(p."bios") AS b
      WHERE btrim(b."value", E' \t\n\r') <> '' ORDER BY b."key" LIMIT 1)
  ) END
FROM "contributions" c
JOIN "people" p ON p."id" = c."person_id"
JOIN "submissions" s ON s."id" = c."submission_id"
JOIN "conferences" k ON k."id" = s."conference_id"
WHERE c."status" <> 'declined'
  AND NOT EXISTS (
    SELECT 1 FROM "contribution_entries" e
    WHERE e."submission_id" = c."submission_id" AND e."person_id" = c."person_id"
  )
ON CONFLICT DO NOTHING;
