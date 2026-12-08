-- CH1 (8 Dec 2026): fetched chef jobs in the five roles DETE excepts from the Ineligible list (executive, head or sous chef, chef de partie, commis chef;
-- packages/rules/src/chef.ts) go live on the General Employment Permit with their own badge, general_permit_eligible, instead of being refused.
--   1. The job checks: the badge may be general_permit_eligible, and only on a General job (the mirror of job_check5). A fetched job is Critical Skills unless it
--      carries the General badge (job_check3), and a live fetched job carries one of the two fetched badges (job_check4). Same names, so the clash rules still read them.
--   2. private.job_guard is copied whole from 0045_job_review_marks.sql (its last definition); only the fetcher's badge line changes, marked 0084.
--   3. private.job_twin is copied whole from 0065_jobsireland_twin.sql (its last definition); only the restore test changes, marked 0084, so a hidden General
--      JobsIreland twin comes back live like a Critical Skills one.
--   4. The open refused chef adverts the fetcher stopped at "6 not on Critical Skills list" lose their hash, so the next fetch reads and assesses them again.
-- The fetch checks for job_general_badge_permit and keeps the General route off until it exists (packages/fetcher/run/main.ts), so this may run any time after the
-- release. Run it after the release, not before: the old code would refuse the re-read adverts again and save their hash.
set role portal_owner;

alter table job drop constraint job_badge_check,
  add constraint job_badge_check check (badge in ('sponsor_confirmed','critical_skills_eligible','general_permit_eligible')),
  drop constraint job_check3,
  add constraint job_check3 check (source <> 'fetched' or ((permit_type = 'critical_skills' or badge is not distinct from 'general_permit_eligible')
    and badge is distinct from 'sponsor_confirmed' and application_route <> 'on_site')),
  drop constraint job_check4,
  add constraint job_check4 check (source <> 'fetched' or status <> 'live' or (badge is not null and badge in ('critical_skills_eligible','general_permit_eligible'))),
  add constraint job_general_badge_permit check (badge is distinct from 'general_permit_eligible' or permit_type = 'general');

create or replace function private.job_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare from_status text; restricted boolean; held boolean;
begin
  if tg_op = 'UPDATE' and new.source <> old.source then raise exception 'job guard: source never changes' using errcode = 'P0001'; end if;
  select coalesce(o.restricted_until > now(), false) into restricted from organisation o where o.id = new.organisation_id;
  -- every role: sponsor_confirmed is refused while the organisation is restricted. PICK: refused when the badge is set or changed to it, so strike 2's own clean-up of an existing badge is not blocked.
  if new.badge = 'sponsor_confirmed' and restricted and (tg_op = 'INSERT' or old.badge is distinct from new.badge) then
    raise exception 'job guard: sponsor_confirmed is refused while the organisation is restricted' using errcode = 'P0001'; end if;
  from_status := case when tg_op = 'INSERT' then 'draft' else old.status end; -- an insert is treated as a move from draft
  if current_user = 'app_portal' then
    if new.source not in ('employer','agency') then raise exception 'job guard: the portal writes only employer and agency jobs' using errcode = 'P0001'; end if;
    if tg_op = 'UPDATE' and new.organisation_id <> old.organisation_id then raise exception 'job guard: organisation never changes' using errcode = 'P0001'; end if;
    -- 0019 (D8, #227): every portal write names an active poster, recruiter or account owner of the job's own company
    if not exists (select 1 from membership m where m.id = new.posted_by_membership_id and m.organisation_id = new.organisation_id
        and m.status = 'active' and m.role in ('poster','recruiter','account_owner')) then
      raise exception 'job guard: the portal writes a job only for an active poster, recruiter or account owner of its company' using errcode = 'P0001'; end if;
    if new.badge is not null and new.badge <> 'sponsor_confirmed' then raise exception 'job guard: the portal sets only sponsor_confirmed or no badge' using errcode = 'P0001'; end if;
    if new.pass_route is not null and new.pass_route not in ('stated_pay','public_pay') then raise exception 'job guard: the portal sets pass_route only to stated_pay or public_pay' using errcode = 'P0001'; end if;
    if new.pay_floor_id is not null then raise exception 'job guard: the portal sets no pay floor' using errcode = 'P0001'; end if;
    if new.closes_at > now() + interval '30 days' then raise exception 'job guard: closes_at at most 30 days ahead' using errcode = 'P0001'; end if;
    -- 0028 (#244 a): the client was not found in the DETE names (set by job_defaults, which runs first)
    held := new.permit_employer_kind = 'client' and new.permit_employer_check = 'not_found';
    if new.status is distinct from from_status then
      if from_status = 'draft' and new.status = 'live' then
        if restricted or held then new.status := 'in_review'; end if; -- the guard changes the status, it does not refuse (#44)
        if held then perform set_config('app.client_hold_job', new.id::text, true); end if; -- read by job_queue_review: held for the client only
      elsif from_status = 'draft' and new.status = 'in_review' then null;
      elsif from_status in ('draft','in_review','live','under_review') and new.status = 'closed' then null;
      elsif from_status = 'live' and new.status = 'under_review' and tg_op = 'UPDATE' then null; -- 0044 (P14, #254): a renewal that no longer passes the rules
      -- 0045 (gap 1): a job a renewal moved for a non-pay rule goes back live on an update that changes a field the rules read (the portal runs them first)
      elsif from_status = 'under_review' and new.status = 'live' and tg_op = 'UPDATE' and old.under_review_reason is distinct from 'pay_check'
        and row(new.title, new.occupation_code, new.contract_type, new.contract_months, new.permit_type, new.salary_low, new.salary_high, new.pay_grade, new.health_insurance_eur,
                new.weekly_hours, new.county, new.permit_employer_kind, new.permit_employer_name, new.badge, new.search_vector)
          is distinct from row(old.title, old.occupation_code, old.contract_type, old.contract_months, old.permit_type, old.salary_low, old.salary_high, old.pay_grade, old.health_insurance_eur,
                old.weekly_hours, old.county, old.permit_employer_kind, old.permit_employer_name, old.badge, old.search_vector) then null;
      elsif from_status = 'under_review' and new.status = 'live' and tg_op = 'UPDATE'
        and row(new.salary_low, new.salary_high, new.pay_grade, new.health_insurance_eur) is distinct from row(old.salary_low, old.salary_high, old.pay_grade, old.health_insurance_eur) then null;
      else raise exception 'job guard: the portal may not move a job from % to %', from_status, new.status using errcode = 'P0001';
      end if;
    end if;
    -- 0028: a job that stays (or goes back) live may not name a new client that is not found; staff approved only the client it had
    if held and new.status = 'live' and tg_op = 'UPDATE' and row(new.permit_employer_kind, new.permit_employer_name) is distinct from row(old.permit_employer_kind, old.permit_employer_name) then
      raise exception 'job guard: a client not found in the DETE names needs staff review' using errcode = 'P0001'; end if;
  elsif current_user = 'app_fetcher' then
    if new.source <> 'fetched' then raise exception 'job guard: the fetcher writes only fetched jobs' using errcode = 'P0001'; end if;
    -- 0084: or general_permit_eligible (CH1)
    if new.badge is not null and new.badge not in ('critical_skills_eligible','general_permit_eligible') then
      raise exception 'job guard: the fetcher sets only critical_skills_eligible or general_permit_eligible' using errcode = 'P0001'; end if;
    if tg_op = 'UPDATE' and old.status in ('hidden','in_review') and new.status <> old.status then raise exception 'job guard: the fetcher never moves a job out of % ', old.status using errcode = 'P0001'; end if;
    -- F1: a job staff closed (removed, under_review_expired) never comes back. Only a job that expired or that the fetcher closed itself reopens, and only to live.
    if tg_op = 'UPDATE' and old.status = 'closed' and new.status <> 'closed' and not (new.status = 'live' and coalesce(old.close_reason, '') in ('expired','closed','recheck_failed','source_stale')) then
      raise exception 'job guard: the fetcher never reopens a closed job unless it expired or the fetcher closed it' using errcode = 'P0001'; end if;
    -- and a closed job keeps its reason while it stays closed, or a removed job could be relabelled 'closed' first and reopened second
    if tg_op = 'UPDATE' and old.status = 'closed' and new.status = 'closed' and new.close_reason is distinct from old.close_reason then
      raise exception 'job guard: the fetcher never changes the close reason of a closed job' using errcode = 'P0001'; end if;
    -- F4: no way back to draft, so the move into live that sets posted_at happens once
    if tg_op = 'UPDATE' and new.status = 'draft' and old.status <> 'draft' then raise exception 'job guard: the fetcher never moves a job back to draft' using errcode = 'P0001'; end if;
  end if;
  -- every role: posted_at is now() on each move into live from draft or in_review (an insert straight to live included)
  if new.status = 'live' and from_status in ('draft','in_review') and (tg_op = 'INSERT' or old.status <> 'live') then new.posted_at := now(); end if;
  return new;
end $$;

create or replace function private.job_twin() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare pair_owner bigint; pair_twin bigint; ji boolean := false; n bigint; twin_src bigint; twin_county text; ji_src bigint[]; -- 0065: ji to ji_src
begin
  if tg_op = 'UPDATE' and row(new.status, new.title, new.county, new.own_page_url) is not distinct from row(old.status, old.title, old.county, old.own_page_url) then return null; end if;
  if new.source = 'fetched' then
    if new.status = 'live' then -- 0065: no early return, so the restore below also runs for a fetched holder
      ji_src := array(select s.id from job_source s where s.kind = 'jobsireland'); -- 0065: the JobsIreland boards (one)
      ji := new.job_source_id = any(ji_src);
      -- a live employer job of the organisation with no twin yet, whose link is this advert's, else whose only same-title fetched job this is
      select e.id into pair_owner from job e
       where e.organisation_id = new.organisation_id and e.status = 'live' and e.source in ('employer','admin_manual')
         and not exists (select 1 from job t where t.twin_of_job_id = e.id and t.hidden_reason = 'duplicate')
         and (private.twin_url(e.own_page_url) = private.twin_url(new.own_page_url)
           or (e.title_key = new.title_key and (e.county is null or new.county is null or e.county = new.county)
               and (select count(*) from job f where f.organisation_id = new.organisation_id and f.source = 'fetched' and f.status = 'live'
                      and f.title_key = e.title_key and (f.county is null or e.county is null or f.county = e.county)) = 1))
       order by private.twin_url(e.own_page_url) = private.twin_url(new.own_page_url) desc, e.id limit 1;
      -- 0065: a JobsIreland job: the only live job of another source of its organisation with its title, if that job holds no twin yet
      if pair_owner is null and ji then
        select m.first_id into pair_owner from private.twin_matches(new.organisation_id, new.title_key, new.job_source_id, new.county) m where m.n = 1;
        if exists (select 1 from job t where t.twin_of_job_id = pair_owner and t.hidden_reason = 'duplicate') then pair_owner := null; end if;
      end if;
      if pair_owner is not null then
        update job set status = 'hidden', hidden_reason = 'duplicate', twin_of_job_id = pair_owner where id = new.id and status = 'live';
        perform private.job_twin_saved(new.id, pair_owner);
      end if;
    end if;
  elsif new.source in ('employer','admin_manual') then -- 0065: elsif, so the JobsIreland and restore parts below run for these too
    if new.status = 'live' and not exists (select 1 from job t where t.twin_of_job_id = new.id and t.hidden_reason = 'duplicate') then
      select f.id into pair_twin from job f
       where f.organisation_id = new.organisation_id and f.source = 'fetched' and f.status = 'live'
         and private.twin_url(f.own_page_url) = private.twin_url(new.own_page_url) order by f.id limit 1;
      if pair_twin is null then
        select min(f.id) into pair_twin from job f
         where f.organisation_id = new.organisation_id and f.source = 'fetched' and f.status = 'live'
           and f.title_key = new.title_key and (f.county is null or new.county is null or f.county = new.county)
        having count(*) = 1;
      end if;
      if pair_twin is not null then
        update job set status = 'hidden', hidden_reason = 'duplicate', twin_of_job_id = new.id where id = pair_twin;
        perform private.job_twin_saved(pair_twin, new.id);
      end if;
    end if;
  end if;
  -- 0065: a live job of another source with no twin hides the one live JobsIreland job of its organisation with its title, when this is that job's only match
  if new.status = 'live' and pair_owner is null and not ji and new.source <> 'agency' and new.organisation_id is not null then -- pair_owner: this job was just hidden
    if ji_src is null then ji_src := array(select s.id from job_source s where s.kind = 'jobsireland'); end if;
    -- from each JobsIreland board (one) through job_twin_board_idx, at most 2 rows: none, or two, is no twin. No board: no query.
    n := 0;
    foreach twin_src in array ji_src loop
      select min(f.id), count(*), min(f.county) into pair_twin, n, twin_county from (
        select f.id, f.county from job f
         where f.job_source_id = twin_src and f.organisation_id = new.organisation_id and f.title_key = new.title_key and f.source = 'fetched' and f.status = 'live'
           and (f.county is null or new.county is null or f.county = new.county) limit 2) f;
      exit when n > 0;
    end loop;
    if n <> 1 then pair_twin := null;
    elsif (select m.n from private.twin_matches(new.organisation_id, new.title_key, twin_src, twin_county) m) <> 1 then pair_twin := null; end if;
    -- checked only on a hit (rare): a new row holds no twin, and one that already holds one takes no second
    if pair_twin is not null and not exists (select 1 from job t where t.twin_of_job_id = new.id and t.hidden_reason = 'duplicate') then
      update job set status = 'hidden', hidden_reason = 'duplicate', twin_of_job_id = new.id where id = pair_twin;
      perform private.job_twin_saved(pair_twin, new.id);
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'live' and new.status <> 'live'
    and new.hidden_reason is distinct from 'duplicate' -- 0065: a holder hidden as a duplicate keeps its twin hidden under it
    and not exists (select 1 from organisation o where o.id = old.organisation_id and o.status in ('suspended','banned')) then
    with t as (
      select f.id, (f.search_vector is not null and f.badge in ('critical_skills_eligible','general_permit_eligible') -- 0084: either fetched badge
               and not exists (select 1 from fetched_advert a where a.id = f.fetched_advert_id and a.gone_at is not null)
               and not exists (select 1 from organisation o where o.id = f.organisation_id and o.status = 'closed')) as ok
        from job f where f.twin_of_job_id = old.id and f.hidden_reason = 'duplicate' and f.status = 'hidden')
    update job f set status = case when t.ok then 'live' else 'closed' end, hidden_reason = null, twin_of_job_id = null,
           close_reason = case when t.ok then null else 'closed' end, search_vector = case when t.ok then f.search_vector end
      from t where f.id = t.id;
  end if;
  return null;
end $$;

update fetched_advert set content_hash = null
where result = 'rejected' and gone_at is null and content_hash is not null and stage = '6 not on Critical Skills list' and title ~* '\y(chefs?|commis)\y';

reset role;
