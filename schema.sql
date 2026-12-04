-- =====================================================================
-- اتحاد العمارة — قاعدة البيانات (Supabase)
-- الصق الملف ده كله مرة واحدة في: Supabase › SQL Editor › New query › Run
-- آمن لو اتشغّل أكتر من مرة (مش بيمسح بيانات).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- settings
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  building_name text not null default 'عمارة 5 مدينة المستقبل',
  start_month text not null default '2027-01' check (start_month ~ '^\d{4}-\d{2}$'),
  currency text not null default 'ج.م',
  receipt_footer text not null default 'شكرًا لالتزامك — اتحاد الشاغلين',
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict do nothing;
alter table settings add column if not exists view_url text;   -- رابط صفحة السكان (بيتملى لوحده من التطبيق)

-- ---------------------------------------------------------------- people who use the app
-- role: owner (المالك: كل الصلاحيات) | editor (مسؤول تسجيل) | pending (مستني موافقة) | disabled
create table if not exists members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text,
  email text,
  role text not null default 'pending' check (role in ('owner','editor','pending','disabled')),
  created_at timestamptz not null default now()
);

create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and role in ('owner','editor'))
$$;

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and role = 'owner')
$$;

-- The first account ever created becomes the owner; everyone after waits for the owner's approval.
create or replace function on_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into members (user_id, name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), new.email,
          case when exists (select 1 from members where role = 'owner') then 'pending' else 'owner' end)
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists trg_new_user on auth.users;
create trigger trg_new_user after insert on auth.users for each row execute function on_new_user();

-- The owner can never remove the last owner (so the building is never left without one).
create or replace function guard_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'owner' and new.role <> 'owner'
     and (select count(*) from members where role = 'owner') <= 1 then
    raise exception 'لازم يفضل مالك واحد على الأقل';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_members on members;
create trigger trg_guard_members before update on members for each row execute function guard_members();

-- ---------------------------------------------------------------- building structure
create table if not exists floors (
  id bigserial primary key,
  name text not null,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists units (
  id bigserial primary key,
  floor_id bigint not null references floors(id),
  name text not null,
  kind text not null default 'apartment' check (kind in ('apartment','factory','shop','other')),
  owner_name text, owner_phone text,
  tenant_name text, tenant_phone text,
  contact text not null default 'owner' check (contact in ('owner','tenant')),
  opening_balance numeric(12,2) not null default 0,   -- متأخرات قبل بداية التسجيل (موجب = عليه)
  view_token text not null unique default encode(gen_random_bytes(12), 'hex'),
  notes text,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- Resident / non-resident, with the month it applies from (history kept).
create table if not exists unit_status (
  id bigserial primary key,
  unit_id bigint not null references units(id),
  status text not null check (status in ('resident','nonresident')),
  from_month text not null check (from_month ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now()
);

-- Monthly maintenance amounts, each from a month (raising the fee never changes old months).
create table if not exists fee_rates (
  id bigserial primary key,
  key text not null check (key in ('resident','nonresident','factory','shop','other')),
  amount numeric(12,2) not null check (amount >= 0),
  from_month text not null check (from_month ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now()
);

-- Exceptional amount for one unit, from a month (optionally until a month).
create table if not exists fee_overrides (
  id bigserial primary key,
  unit_id bigint not null references units(id),
  amount numeric(12,2) not null check (amount >= 0),
  from_month text not null check (from_month ~ '^\d{4}-\d{2}$'),
  to_month text check (to_month ~ '^\d{4}-\d{2}$'),
  note text,
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);

-- People (or the bank) who hold the building's money.
create table if not exists holders (
  id bigserial primary key,
  name text not null,
  phone text,
  kind text not null default 'person' check (kind in ('person','bank')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Extra amounts (development, repairs, rare events) charged to units.
create table if not exists levies (
  id bigserial primary key,
  title text not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text
);
create table if not exists levy_items (
  id bigserial primary key,
  levy_id bigint not null references levies(id),
  unit_id bigint not null references units(id),
  amount numeric(12,2) not null check (amount >= 0)
);

-- ---------------------------------------------------------------- money in from units
create table if not exists payments (
  id bigserial primary key,
  unit_id bigint not null references units(id),
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  receipt_no text,
  photo text,                       -- مسار صورة الإيصال في التخزين
  holder_id bigint references holders(id),
  method text not null default 'cash',
  payer_name text,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,              -- اتبعت على واتساب
  handed_at timestamptz,            -- اتسلّم باليد
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text
);
-- What each payment covers: a month, an extra amount, or the opening balance.
create table if not exists allocations (
  id bigserial primary key,
  payment_id bigint not null references payments(id),
  month text check (month ~ '^\d{4}-\d{2}$'),
  levy_item_id bigint references levy_items(id),
  opening boolean not null default false,
  amount numeric(12,2) not null check (amount > 0)
);

-- ---------------------------------------------------------------- expenses and other income
create table if not exists categories (
  id bigserial primary key,
  type text not null check (type in ('expense','income')),
  name text not null,
  parent_id bigint references categories(id),   -- بند تحت تصنيف
  active boolean not null default true,
  sort int not null default 0
);

create table if not exists recurring (
  id bigserial primary key,
  type text not null default 'expense' check (type in ('expense','income')),
  title text not null,
  amount numeric(12,2) not null check (amount >= 0),
  category_id bigint references categories(id),
  item_id bigint references categories(id),
  holder_id bigint references holders(id),
  day int not null default 1 check (day between 1 and 28),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists entries (
  id bigserial primary key,
  type text not null check (type in ('expense','income')),
  entry_date date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  category_id bigint references categories(id),
  item_id bigint references categories(id),
  holder_id bigint references holders(id),
  description text,
  photo text,
  recurring_id bigint references recurring(id),
  recurring_month text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text
);

create table if not exists transfers (
  id bigserial primary key,
  from_holder bigint not null references holders(id),
  to_holder bigint not null references holders(id),
  amount numeric(12,2) not null check (amount > 0),
  transfer_date date not null default current_date,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text
);

-- ---------------------------------------------------------------- audit log (who did what, when)
create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  tbl text not null,
  row_id text,
  data jsonb
);

create or replace function audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare act text := lower(tg_op);
begin
  if tg_op = 'UPDATE' then
    if to_jsonb(new) ? 'cancelled_at' and (to_jsonb(old)->>'cancelled_at') is null and (to_jsonb(new)->>'cancelled_at') is not null then
      act := 'cancel';
    end if;
    insert into audit_log (user_id, action, tbl, row_id, data)
    values (auth.uid(), act, tg_table_name, (to_jsonb(new)->>'id'),
            jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  else
    insert into audit_log (user_id, action, tbl, row_id, data)
    values (auth.uid(), act, tg_table_name, (to_jsonb(new)->>'id'), to_jsonb(new));
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings','members','floors','units','unit_status','fee_rates','fee_overrides','holders',
                           'levies','levy_items','payments','allocations','categories','recurring','entries','transfers']
  loop
    execute format('drop trigger if exists trg_audit on %I', t);
    execute format('create trigger trg_audit after insert or update on %I for each row execute function audit()', t);
  end loop;
end $$;

-- Recorded money is never edited, only cancelled (and a cancelled record stays cancelled).
create or replace function protect_money() returns trigger
language plpgsql as $$
begin
  if old.cancelled_at is not null then
    raise exception 'العملية دي ملغية ومينفعش تتعدل';
  end if;
  if tg_table_name = 'payments' then
    if new.unit_id <> old.unit_id or new.amount <> old.amount or new.paid_on <> old.paid_on
       or new.holder_id is distinct from old.holder_id or new.created_by is distinct from old.created_by then
      raise exception 'مينفعش تعديل المبلغ أو الشقة أو التاريخ — ألغِ العملية وسجّلها من جديد';
    end if;
  elsif tg_table_name = 'entries' then
    if new.amount <> old.amount or new.type <> old.type or new.entry_date <> old.entry_date
       or new.holder_id is distinct from old.holder_id then
      raise exception 'مينفعش تعديل المبلغ أو التاريخ — ألغِ العملية وسجّلها من جديد';
    end if;
  elsif tg_table_name = 'transfers' then
    if new.amount <> old.amount or new.from_holder <> old.from_holder or new.to_holder <> old.to_holder then
      raise exception 'مينفعش تعديل التحويل — ألغِه وسجّله من جديد';
    end if;
  end if;
  if new.cancelled_at is not null and old.cancelled_at is null then
    new.cancelled_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists trg_protect on payments;
create trigger trg_protect before update on payments for each row execute function protect_money();
drop trigger if exists trg_protect on entries;
create trigger trg_protect before update on entries for each row execute function protect_money();
drop trigger if exists trg_protect on transfers;
create trigger trg_protect before update on transfers for each row execute function protect_money();
drop trigger if exists trg_protect on levies;
create trigger trg_protect before update on levies for each row execute function protect_money();

-- A payment's split (allocations) must add up to its amount.
create or replace function check_allocations(p_payment bigint) returns void
language plpgsql as $$
declare total numeric; amt numeric;
begin
  select amount into amt from payments where id = p_payment;
  select coalesce(sum(amount), 0) into total from allocations where payment_id = p_payment;
  if total > amt then raise exception 'توزيع الدفعة أكبر من مبلغها'; end if;
end $$;
create or replace function trg_alloc_check() returns trigger language plpgsql as $$
begin perform check_allocations(new.payment_id); return new; end $$;
drop trigger if exists trg_alloc on allocations;
create trigger trg_alloc after insert on allocations for each row execute function trg_alloc_check();

-- ---------------------------------------------------------------- record a payment in one step (payment + its months)
create or replace function record_payment(p jsonb, p_alloc jsonb) returns bigint
language plpgsql security invoker set search_path = public as $$
declare new_id bigint; a jsonb;
begin
  if not is_member() then raise exception 'مش مسموح'; end if;
  insert into payments (unit_id, paid_on, amount, receipt_no, photo, holder_id, method, payer_name, note)
  values ((p->>'unit_id')::bigint, coalesce((p->>'paid_on')::date, current_date), (p->>'amount')::numeric,
          p->>'receipt_no', p->>'photo', nullif(p->>'holder_id','')::bigint, coalesce(p->>'method','cash'),
          p->>'payer_name', p->>'note')
  returning id into new_id;
  for a in select * from jsonb_array_elements(coalesce(p_alloc, '[]'::jsonb)) loop
    insert into allocations (payment_id, month, levy_item_id, opening, amount)
    values (new_id, a->>'month', nullif(a->>'levy_item_id','')::bigint, coalesce((a->>'opening')::boolean, false),
            (a->>'amount')::numeric);
  end loop;
  return new_id;
end $$;

-- ---------------------------------------------------------------- residents' read-only page
-- Everything one unit's statement needs, found by the unit's secret link. Nothing about other units.
create or replace function resident_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u units; res jsonb;
begin
  select * into u from units where view_token = p_token and active;
  if not found then return null; end if;
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'updated_at' from settings s where id = 1),
    'unit', jsonb_build_object('id', u.id, 'name', u.name, 'kind', u.kind, 'opening_balance', u.opening_balance,
              'floor', (select name from floors where id = u.floor_id),
              'person', coalesce(case when u.contact = 'tenant' then u.tenant_name else u.owner_name end, '')),
    'status', coalesce((select jsonb_agg(to_jsonb(x) order by x.from_month) from unit_status x where x.unit_id = u.id), '[]'),
    'rates', coalesce((select jsonb_agg(to_jsonb(x) order by x.from_month) from fee_rates x), '[]'),
    'overrides', coalesce((select jsonb_agg(to_jsonb(x)) from fee_overrides x where x.unit_id = u.id and not x.cancelled), '[]'),
    'levies', coalesce((select jsonb_agg(jsonb_build_object('id', li.id, 'levy_id', l.id, 'title', l.title, 'month', l.month, 'amount', li.amount))
                        from levy_items li join levies l on l.id = li.levy_id
                        where li.unit_id = u.id and l.cancelled_at is null), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'paid_on', p.paid_on, 'amount', p.amount,
                              'receipt_no', p.receipt_no,
                              'allocations', coalesce((select jsonb_agg(jsonb_build_object('month', a.month, 'levy_item_id', a.levy_item_id,
                                                  'opening', a.opening, 'amount', a.amount)) from allocations a where a.payment_id = p.id), '[]'))
                          order by p.paid_on, p.id)
                          from payments p where p.unit_id = u.id and p.cancelled_at is null), '[]'),
    -- Building totals per month (no names): maintenance collected, other income, expenses by category.
    'building', jsonb_build_object(
       'collected', coalesce((select jsonb_object_agg(m, t) from (
            select to_char(p.paid_on, 'YYYY-MM') m, sum(p.amount) t from payments p where p.cancelled_at is null group by 1) z), '{}'),
       'entries', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'type', type, 'category', cat, 'total', t)) from (
            select to_char(e.entry_date, 'YYYY-MM') m, e.type, coalesce(c.name, 'أخرى') cat, sum(e.amount) t
            from entries e left join categories c on c.id = e.category_id
            where e.cancelled_at is null group by 1, 2, 3) z), '[]'),
       'units_count', (select count(*) from units where active)
    )
  ) into res;
  return res;
end $$;

-- ---------------------------------------------------------------- permissions (row level security)
do $$
declare t text;
begin
  foreach t in array array['settings','members','floors','units','unit_status','fee_rates','fee_overrides','holders',
                           'levies','levy_items','payments','allocations','categories','recurring','entries','transfers','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists p_read on %I', t);
    execute format('drop policy if exists p_owner_ins on %I', t);
    execute format('drop policy if exists p_owner_upd on %I', t);
    execute format('drop policy if exists p_member_ins on %I', t);
    execute format('drop policy if exists p_member_upd on %I', t);
    execute format('create policy p_read on %I for select to authenticated using (is_member())', t);
  end loop;
  -- Structure and money settings: the owner only.
  foreach t in array array['settings','floors','units','unit_status','fee_rates','fee_overrides','holders','levies','levy_items','recurring']
  loop
    execute format('create policy p_owner_ins on %I for insert to authenticated with check (is_owner())', t);
    execute format('create policy p_owner_upd on %I for update to authenticated using (is_owner()) with check (is_owner())', t);
  end loop;
  -- Day-to-day recording: every approved member (owner or editor).
  foreach t in array array['payments','allocations','entries','transfers','categories']
  loop
    execute format('create policy p_member_ins on %I for insert to authenticated with check (is_member())', t);
  end loop;
  foreach t in array array['payments','entries','transfers']
  loop
    execute format('create policy p_member_upd on %I for update to authenticated using (is_member()) with check (is_member())', t);
  end loop;
end $$;
-- Members: everyone sees their own row (to know they are waiting); the owner manages roles.
drop policy if exists p_self on members;
create policy p_self on members for select to authenticated using (user_id = auth.uid());
create policy p_owner_upd on members for update to authenticated using (is_owner()) with check (is_owner());
-- Categories: the owner can rename or hide them.
create policy p_owner_upd on categories for update to authenticated using (is_owner()) with check (is_owner());
-- No delete policy on any table: nothing is ever deleted.

-- Newer Supabase projects don't open new tables to the app automatically, so open them here.
-- Row level security above still decides who sees and changes what; nothing can be deleted.
grant usage on schema public to anon, authenticated;
grant select, insert, update on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke delete on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;
grant execute on function resident_view(text) to anon, authenticated;
grant execute on function record_payment(jsonb, jsonb) to authenticated;
grant execute on function is_member() to authenticated;
grant execute on function is_owner() to authenticated;

-- ---------------------------------------------------------------- receipt / invoice photos (private)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict do nothing;
    execute 'drop policy if exists files_read on storage.objects';
    execute 'drop policy if exists files_write on storage.objects';
    execute $p$create policy files_read on storage.objects for select to authenticated using (bucket_id = 'files' and public.is_member())$p$;
    execute $p$create policy files_write on storage.objects for insert to authenticated with check (bucket_id = 'files' and public.is_member())$p$;
  end if;
end $$;

-- ---------------------------------------------------------------- floor names in words, apartments numbered per floor
create or replace function floor_ordinal(n int) returns text language sql immutable as $$
  select 'الدور ' || coalesce((array['الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر',
    'الحادي عشر','الثاني عشر','الثالث عشر','الرابع عشر','الخامس عشر','السادس عشر','السابع عشر','الثامن عشر','التاسع عشر','العشرون'])[n], n::text)
$$;

-- ---------------------------------------------------------------- first-time content (only if empty)
do $$
declare f bigint; i int; j int; n int := 0;
begin
  if not exists (select 1 from floors) then
    insert into floors (name, sort) values ('دور الميزانين', 0) returning id into f;
    insert into units (floor_id, name, kind, sort) values (f, 'المصنع', 'factory', 0);
    for i in 1..11 loop
      insert into floors (name, sort) values (floor_ordinal(i), i) returning id into f;
      for j in 1..8 loop
        n := n + 1;
        insert into units (floor_id, name, kind, sort) values (f, floor_ordinal(i) || ' نموذج ' || j, 'apartment', n);
      end loop;
    end loop;
    insert into unit_status (unit_id, status, from_month)
      select id, 'resident', (select start_month from settings where id = 1) from units where kind <> 'factory';
  end if;
  if not exists (select 1 from fee_rates) then
    insert into fee_rates (key, amount, from_month)
      select k, 0, (select start_month from settings where id = 1) from unnest(array['resident','nonresident','factory','shop','other']) k;
  end if;
  if not exists (select 1 from categories) then
    with c as (insert into categories (type, name, sort) values
        ('expense','كهرباء',1),('expense','مياه',2),('expense','نظافة',3),('expense','البواب',4),('expense','الأسانسير',5),
        ('expense','صيانة عامة',6),('expense','أمن وحراسة',7),('expense','مصاريف إدارية',8),('expense','أخرى',99),
        ('income','إيجار مساحات',1),('income','تبرعات',2),('income','غرامات',3),('income','فوائد بنكية',4),('income','أخرى',99)
      returning id, type, name)
    insert into categories (type, name, parent_id, sort)
    select c.type, x.item, c.id, x.s from c join (values
        ('كهرباء','إنارة السلم',1),('كهرباء','الأسانسير',2),('كهرباء','موتور المياه',3),
        ('البواب','مرتب',1),('البواب','إكراميات',2),
        ('الأسانسير','صيانة دورية',1),('الأسانسير','قطع غيار',2),
        ('صيانة عامة','سباكة',1),('صيانة عامة','كهرباء',2),('صيانة عامة','نجارة',3),('صيانة عامة','دهانات',4),
        ('مصاريف إدارية','أدوات وطباعة',1),('مصاريف إدارية','مصاريف بنكية',2),
        ('إيجار مساحات','السطح',1),('إيجار مساحات','إعلانات',2)
      ) as x(cat, item, s) on x.cat = c.name and c.type = case when x.cat = 'إيجار مساحات' then 'income' else 'expense' end;
  end if;
end $$;

-- ---------------------------------------------------------------- rename the old default names (safe to run again)
-- "الدور 3" → "الدور الثالث", and "شقة 17" → "الدور الثالث نموذج 1" (numbered inside each floor).
-- Only names still exactly as first created are touched; anything you renamed yourself stays.
update floors set name = floor_ordinal(substring(name from '^الدور ([0-9]+)$')::int) where name ~ '^الدور [0-9]+$';
with r as (
  select * from (
    select u.id, u.name, f.name || ' نموذج ' || row_number() over (partition by u.floor_id order by u.sort, u.id) as new_name
    from units u join floors f on f.id = u.floor_id
    where u.kind = 'apartment'
  ) x where x.name ~ '^شقة [0-9]+$'
)
update units u set name = r.new_name from r where r.id = u.id;
