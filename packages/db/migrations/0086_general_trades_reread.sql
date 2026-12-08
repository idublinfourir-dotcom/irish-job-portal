-- CH2 (8 Dec 2026): fetched jobs in the trades DETE excepts from its Ineligible list (HGV and bus or coach drivers with the licence, dairy or pig farm assistants,
-- meat processor and seafood operatives, steel fixers, curtain wallers, fencing operators, plastic lining technicians, fish filleters, horticulture workers,
-- concrete pump operators, CNC operators) go live on the General Employment Permit with the badge general_permit_eligible (packages/rules/src/chain/assess.ts
-- GENERAL_ROUTES, packages/rules/src/general-exceptions.ts), instead of being refused. 0084's job checks already take the General badge for any code, so nothing
-- there changes. This only clears the hash of the open refused adverts with these titles that the fetcher stopped at "5 occupation not recognised" (most had no
-- code before the trade title rules, packages/matcher/src/rules/tradeRules.ts) or "6 not on Critical Skills list", so the next fetch reads and assesses them again.
-- By title only, the words of the matcher's trade rules: a re-read that is still refused (a mechanic, no licence shown) just writes its stage again.
-- Idempotent (a cleared hash stays cleared, a second run touches nothing). Run it after the release and after 0084, any time before the fetch.
set role portal_owner;

update fetched_advert set content_hash = null
where result = 'rejected' and gone_at is null and content_hash is not null and stage in ('5 occupation not recognised', '6 not on Critical Skills list')
  and title ~* '\y((hgv|lgv|heavy goods( vehicle)?|truck|artic|articulated|lorry|rigid|class 1|class one|category c|cat c)\W+dri[vb]ers?|dri[vb]ers?\W+(hgv|lgv|c ?\+ ?e|class 1|artic)|(bus|minibus|coach)\W+dri[vb]ers?|(dairy|pig)\s+(farm\s+)?assis\w*|meat\s+process(ing|or)\s+operat(ive|or)s?|(de ?)?boners?|seafood\s+(process(ing|or)\s+)?operat(ive|or)s?|steel ?fixers?|curtain[- ]?wallers?|fenc(ing|e)\s+(operat(or|ive)s?|erectors?)|plastic\s+lining\s+technicians?|(fish\s+)?filleters?|horticultur(e|al)\s+(workers?|operatives?)|concrete\s+pump\s+operat(or|ive)s?|(cnc|computer numerical control(led)?)\y.*\yoperat(or|ive)s?|operat(or|ive)s?\y.*\ycnc)\y';

reset role;
