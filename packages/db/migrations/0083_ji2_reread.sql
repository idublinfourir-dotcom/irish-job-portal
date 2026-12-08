-- JI2 (8 Dec 2026): the matcher now codes an architect advert with building words (Revit, BIM) as 2431 instead of 2135, and a professor or lecturer in nursing
-- as 2311 instead of 2231 (packages/matcher/src/rules/occupation.ts). The fetcher rewrites a job's occupation only when it assesses the advert again, and it does that only
-- when the advert's hash differs (packages/fetcher/src/store.ts, UPDATE_JOB). So this clears the hash of the live fetched jobs the two changes can touch, by title only,
-- and tonight's fetch recodes them (and re-checks everything else about them, as any fetch of a changed advert does). Nothing else is touched: the job, its text and its badge stay
-- as they are until the fetch writes the new answer. Run it after the release, any time before the fetch.
set role portal_owner;

update fetched_advert a set content_hash = null
from job j
where j.fetched_advert_id = a.id and j.source = 'fetched' and j.status = 'live' and a.content_hash is not null
  and (a.title ~* '\yarchitect\y' or (a.title ~* '\y(professor|lecturer|lectureship)\y' and a.title ~* 'nurs'));

reset role;
