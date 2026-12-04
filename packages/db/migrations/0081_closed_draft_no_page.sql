-- EB1 (Figma "Employer BUG", frame 752-30, 4 Dec 2026): 0068 let a draft have no own page address, but every path that closes a draft (the employer's
-- Close, a company's removal, the retention run's 'abandoned') left the row breaking job_check1, so the close failed with a 500. A closed job never
-- reopens (the job guard) and is never in search, so it may keep no address too. A job that is live, in review or under review still needs one.
set role portal_owner;

alter table job drop constraint job_check1, add constraint job_check1 check (application_route <> 'own_page' or own_page_url is not null or status in ('draft','closed'));

reset role;
