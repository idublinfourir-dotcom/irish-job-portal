-- CH2 (8 Dec 2026): fetched care worker jobs (SOC 6145: health care assistant, care worker, home carer, home support) go live on the General Employment Permit at
-- the lower minimum with the badge general_permit_eligible (packages/rules/src/chain/assess.ts GENERAL_ROUTES, packages/rules/src/care.ts), instead of being refused.
-- 0084's job checks and functions already take the General badge for any code (badge general_permit_eligible only with permit_type general), so nothing there
-- changes. This only clears the hash of the open refused care adverts the fetcher stopped at "6 not on Critical Skills list", so the next fetch reads and assesses
-- them again. By title only: a re-read that is still refused just writes its stage again. Idempotent (a cleared hash stays cleared, a second run touches nothing).
-- Run it after the release and after 0084, any time before the fetch: the old code would refuse the re-read adverts again and save their hash.
set role portal_owner;

update fetched_advert set content_hash = null
where result = 'rejected' and gone_at is null and content_hash is not null and stage = '6 not on Critical Skills list'
  and title ~* '\y(health\s*care\s+assistants?|care\s+assistants?|care\s+workers?|carers?|home\s+(care|support))\y';

reset role;
