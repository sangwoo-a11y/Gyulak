-- 귤락 온라인 랭킹. Supabase의 SQL Editor에 전체를 붙여 넣고 한 번 실행한다.
-- 다시 실행해도 기록은 지워지지 않는다.
-- 다른 앱이 쓰는 프로젝트에 넣어도 된다. gyulak_ 로 시작하는 것만 만들고 나머지는 건드리지 않는다.

create table if not exists public.gyulak_scores (
  player     uuid        not null,  -- 브라우저마다 만든 임의 번호. 밖으로 내보내지 않는다.
  kind       text        not null,
  nick       text        not null,
  score      int         not null,
  clean      int         not null,
  longest    numeric(4,1) not null,
  updated_at timestamptz not null default now(),
  primary key (player, kind)
);
create index if not exists gyulak_scores_rank on public.gyulak_scores (kind, score desc, updated_at);

-- 표는 직접 읽거나 쓸 수 없고, 아래 두 함수로만 다룬다.
alter table public.gyulak_scores enable row level security;
revoke all on public.gyulak_scores from public, anon, authenticated;

-- 예전 점수식을 쓰던 함수가 있으면 치운다.
drop function if exists public.gyulak_submit_score(uuid, text, text, int, numeric, int, int, int);

create or replace function public.gyulak_submit_score(
  p_player uuid, p_kind text, p_nick text,
  p_clean int, p_longest numeric, p_snaps int, p_bursts int, p_seconds int,
  p_longs int default 0  -- 5cm 이상 뽑은 귤락 수
) returns table (score int, place int, best boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_nick  text := left(btrim(regexp_replace(coalesce(p_nick, ''), '[[:cntrl:]]', '', 'g')), 10);
  v_score int;
  v_old   int;
  v_best  int;
  v_at    timestamptz;
begin
  -- 게임에서 나올 수 없는 기록은 받지 않는다.
  if p_player is null
     or p_kind is null or char_length(p_kind) not between 1 and 20
     or p_clean is null or p_clean not between 1 and 100
     or p_longest is null or p_longest not between 0 and 40
     or p_snaps is null or p_snaps not between 0 and 1000
     or p_bursts is null or p_bursts not between 0 and p_snaps
     or p_seconds is null or p_seconds < p_clean * 0.12
     or p_longs is null or p_longs not between 0 and 40
     or (p_longs > 0 and p_longest < 5)
  then
    raise exception 'invalid score' using errcode = '22023';
  end if;
  if v_nick = '' then v_nick := '익명'; end if;

  -- 점수는 서버에서 다시 계산한다. src/score.js의 식과 같아야 한다.
  v_score := greatest(0, round(
    p_clean * 10 + p_longest * 20 + p_longs * 50
    + case when p_clean >= 90 then greatest(0, 300 - p_seconds) else 0 end
    - p_snaps * 5 - p_bursts * 40))::int;

  select s.score into v_old from public.gyulak_scores s where s.player = p_player and s.kind = p_kind;

  insert into public.gyulak_scores as s (player, kind, nick, score, clean, longest)
  values (p_player, p_kind, v_nick, v_score, p_clean, p_longest)
  on conflict (player, kind) do update
    set nick = excluded.nick,
        clean = case when excluded.score > s.score then excluded.clean else s.clean end,
        longest = case when excluded.score > s.score then excluded.longest else s.longest end,
        updated_at = case when excluded.score > s.score then now() else s.updated_at end,
        score = greatest(s.score, excluded.score)
  returning s.score, s.updated_at into v_best, v_at;

  return query
    select v_score,
           (1 + count(*))::int,
           v_old is null or v_score > v_old
    from public.gyulak_scores s
    where s.kind = p_kind and (s.score > v_best or (s.score = v_best and s.updated_at < v_at));
end $$;

create or replace function public.gyulak_top_scores(p_kind text, p_limit int default 10)
returns table (nick text, score int)
language sql stable security definer set search_path = '' as $$
  select s.nick, s.score from public.gyulak_scores s
  where s.kind = p_kind
  order by s.score desc, s.updated_at
  limit least(greatest(coalesce(p_limit, 10), 1), 100)
$$;

revoke all on function public.gyulak_submit_score(uuid, text, text, int, numeric, int, int, int, int) from public;
revoke all on function public.gyulak_top_scores(text, int) from public;
grant execute on function public.gyulak_submit_score(uuid, text, text, int, numeric, int, int, int, int) to anon, authenticated;
grant execute on function public.gyulak_top_scores(text, int) to anon, authenticated;

notify pgrst, 'reload schema';
