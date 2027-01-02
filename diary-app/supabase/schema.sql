-- 다이어리 전용 표. 여행OK! 저장소 안에 있지만 여행 앱의 표는 건드리지 않는다.
create table if not exists public.diary_docs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 120),
  data jsonb check (data is null or octet_length(data::text) < 1000000), -- null이면 지운 문서
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists diary_docs_changed on public.diary_docs (user_id, updated_at);
-- 캘린더 구독(ics)과 수면 저장(sleep)에 쓰는 비밀 주소의 열쇠
create table if not exists public.diary_tokens (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('ics','sleep')),
  token text not null unique check (token ~ '^[0-9a-f]{48}$'),
  primary key (user_id, kind)
);
alter table public.diary_docs enable row level security;
alter table public.diary_tokens enable row level security;
revoke all on public.diary_docs, public.diary_tokens from anon;

-- 승인된 계정이 자기 것만 읽고 쓴다. 관리자나 가족 계정도 남의 일기는 볼 수 없다.
create policy diary_docs_own on public.diary_docs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'approved'));
create policy diary_tokens_own on public.diary_tokens for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'approved'));

-- 바뀐 칸만 합친다. 다른 기기나 수면 단축어가 적은 칸을 덮어쓰지 않기 위해서다.
create or replace function public.diary_put(p_id text, p_set jsonb, p_del text[] default '{}')
returns public.diary_docs language sql security invoker set search_path = '' as $$
  insert into public.diary_docs as d (user_id, id, data, updated_at)
  values (auth.uid(), p_id, p_set, clock_timestamp())
  on conflict (user_id, id) do update
    set data = (coalesce(d.data, '{}'::jsonb) - p_del) || p_set, updated_at = clock_timestamp()
  returning d.*;
$$;
create or replace function public.diary_del(p_id text)
returns public.diary_docs language sql security invoker set search_path = '' as $$
  insert into public.diary_docs as d (user_id, id, data, updated_at)
  values (auth.uid(), p_id, null, clock_timestamp())
  on conflict (user_id, id) do update set data = null, updated_at = clock_timestamp()
  returning d.*;
$$;
revoke all on function public.diary_put(text, jsonb, text[]), public.diary_del(text) from public, anon;
grant execute on function public.diary_put(text, jsonb, text[]), public.diary_del(text) to authenticated;

-- 서버 함수(diary-link)만 부를 수 있다
create or replace function public.diary_sleep(p_token text, p_day date, p_min int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  select user_id into u from public.diary_tokens where token = p_token and kind = 'sleep';
  if u is null then return false; end if;
  if p_min between 1 and 1440 then
    insert into public.diary_docs as d (user_id, id, data, updated_at)
    values (u, 'day-' || to_char(p_day, 'YYYY-MM-DD'), jsonb_build_object('type', 'day', 'asleep', p_min::text), clock_timestamp())
    on conflict (user_id, id) do update
      set data = coalesce(d.data, '{}'::jsonb) || excluded.data, updated_at = clock_timestamp();
  end if;
  return true;
end $$;
-- 제목과 시간만 돌려준다. 메모, 일기, 맡길 사람은 나가지 않는다.
create or replace function public.diary_events(p_token text, p_from text)
returns table (id text, title text, date text, start int, dur int) language sql stable security definer set search_path = '' as $$
  select d.id, d.data->>'title', d.data->>'date', (d.data->>'start')::numeric::int, coalesce((d.data->>'dur')::numeric::int, 30)
  from public.diary_docs d join public.diary_tokens t on t.user_id = d.user_id
  where t.token = p_token and t.kind = 'ics' and d.data->>'type' = 'task'
    and jsonb_typeof(d.data->'start') = 'number' and d.data->>'date' ~ '^\d{4}-\d{2}-\d{2}$' and d.data->>'date' >= p_from
  order by 3, 4 limit 2000;
$$;
revoke all on function public.diary_sleep(text, date, int), public.diary_events(text, text) from public, anon, authenticated;
grant execute on function public.diary_sleep(text, date, int), public.diary_events(text, text) to service_role;

-- Claude 사용 횟수. 서버 함수(diary-ask)만 쓴다
create table if not exists public.diary_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.diary_usage enable row level security;
revoke all on public.diary_usage from public, anon, authenticated;
create or replace function public.diary_use(p_user uuid, p_max int)
returns boolean language sql security invoker set search_path = '' as $$
  with u as (
    insert into public.diary_usage as d (user_id, day, n)
    values (p_user, (now() at time zone 'Asia/Seoul')::date, 1)
    on conflict (user_id, day) do update set n = d.n + 1 where d.n < p_max
    returning 1)
  select exists (select 1 from u);
$$;
revoke all on function public.diary_use(uuid, int) from public, anon, authenticated;
grant all on public.diary_usage to service_role;
grant execute on function public.diary_use(uuid, int) to service_role;
