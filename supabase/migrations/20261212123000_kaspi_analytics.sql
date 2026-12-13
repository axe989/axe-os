create table public.kaspi_analytics_finance (
  event_id text primary key,
  occurred_on date not null,
  order_code text not null,
  sku text,
  product_name text,
  brand text,
  category text,
  kind text not null check (kind in ('sale', 'refund')),
  amount_kzt numeric(14,2) not null check (amount_kzt > 0),
  services_kzt numeric(14,2) check (services_kzt >= 0),
  commission_kzt numeric(14,2) check (commission_kzt >= 0),
  delivery_kzt numeric(14,2) check (delivery_kzt >= 0),
  cost_kzt numeric(14,2) check (cost_kzt >= 0),
  imported_at timestamptz not null default now(),
  check (services_kzt is null or services_kzt >= coalesce(commission_kzt,0) + coalesce(delivery_kzt,0))
);

create function public.preserve_kaspi_analytics_finance_details() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.sku := coalesce(new.sku, old.sku);
  new.product_name := coalesce(new.product_name, old.product_name);
  new.brand := coalesce(new.brand, old.brand);
  new.category := coalesce(new.category, old.category);
  new.services_kzt := coalesce(new.services_kzt, old.services_kzt);
  new.commission_kzt := coalesce(new.commission_kzt, old.commission_kzt);
  new.delivery_kzt := coalesce(new.delivery_kzt, old.delivery_kzt);
  new.cost_kzt := coalesce(new.cost_kzt, old.cost_kzt);
  return new;
end;
$$;

create trigger kaspi_analytics_finance_preserve_details
before update on public.kaspi_analytics_finance
for each row execute function public.preserve_kaspi_analytics_finance_details();

create index kaspi_analytics_finance_period_idx on public.kaspi_analytics_finance (occurred_on, event_id);
create index kaspi_analytics_finance_order_idx on public.kaspi_analytics_finance (order_code);

create table public.kaspi_analytics_ads (
  occurred_on date not null,
  campaign text not null,
  sku text not null,
  product_name text,
  brand text,
  category text,
  clicks integer not null check (clicks >= 0),
  spend_kzt numeric(14,2) not null check (spend_kzt >= 0),
  imported_at timestamptz not null default now(),
  primary key (occurred_on, campaign, sku)
);

create table public.kaspi_analytics_inbound (
  id bigint generated always as identity primary key,
  snapshot_on date not null unique,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  imported_at timestamptz not null default now()
);

alter table public.kaspi_analytics_finance enable row level security;
alter table public.kaspi_analytics_ads enable row level security;
alter table public.kaspi_analytics_inbound enable row level security;

revoke all on public.kaspi_analytics_finance, public.kaspi_analytics_ads, public.kaspi_analytics_inbound
  from public, anon, authenticated;
grant select, insert, update on public.kaspi_analytics_finance, public.kaspi_analytics_ads, public.kaspi_analytics_inbound to service_role;
grant usage, select on sequence public.kaspi_analytics_inbound_id_seq to service_role;
