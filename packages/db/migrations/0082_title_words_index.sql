-- SR1 (8 Dec 2026, the engineer chose C): a keyword is matched first on the job's title and employer name as plain words ('simple', no stemming),
-- so "doctor" no longer finds an advert that asks for a doctorate (src/search.ts, filterSql). This index serves that match. The code does not need
-- it to be right: the deploy runs before this is applied, and until then the same text is read row by row from the live jobs.
set role portal_owner;

create index job_live_title_words on job using gin (to_tsvector('simple', title || ' ' || employer_name)) with (fastupdate = off) where status = 'live';

reset role;
