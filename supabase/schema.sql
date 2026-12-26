create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique check (legacy_id is null or legacy_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  name text not null check (char_length(name) between 1 and 120),
  sku text,
  collection text not null default 'all-products' check (collection in ('new-collection', 'all-products')),
  category text not null check (char_length(category) between 1 and 60),
  color text not null default 'Black' check (char_length(color) between 1 and 40),
  fit text not null default 'regular' check (fit in ('regular', 'oversized')),
  price numeric(10, 2) not null check (price >= 0),
  compare_at_price numeric(10, 2) check (compare_at_price is null or compare_at_price >= 0),
  details text not null default '',
  size_chart text not null default '',
  active boolean not null default true,
  images text[] not null default '{}',
  variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default (
    'POSE-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  ),
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_phone text not null check (char_length(customer_phone) between 7 and 30),
  customer_email text,
  delivery_address text not null check (char_length(delivery_address) between 1 and 800),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  subtotal numeric(10, 2) not null check (subtotal >= 0),
  shipping_fee numeric(10, 2) not null default 0 check (shipping_fee >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'refunded', 'partially_refunded')),
  source text not null default 'manual' check (source in ('manual', 'whatsapp')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists coupon_code text,
  add column if not exists discount_amount numeric(10, 2) not null default 0,
  add column if not exists consent_at timestamptz,
  add column if not exists inventory_committed boolean not null default false,
  add column if not exists tracking_number text;

alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check
  check (source in ('manual', 'whatsapp', 'website'));
alter table public.orders drop constraint if exists orders_discount_amount_check;
alter table public.orders add constraint orders_discount_amount_check check (discount_amount >= 0);

create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  reason text not null check (char_length(reason) between 1 and 1000),
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'rejected', 'received', 'refunded', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  value numeric(10, 2) not null check (value > 0),
  minimum_order numeric(10, 2) not null default 0 check (minimum_order >= 0),
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_type <> 'percent' or value <= 100),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.store_settings (
  key text primary key check (key in ('shipping')),
  value jsonb not null check (jsonb_typeof(value) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.newsletter_subscribers (
  email text primary key
    check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  subscribed_at timestamptz not null default now()
);

insert into public.store_settings (key, value)
values (
  'shipping',
  '{"kerala_fee":70,"rest_of_india_fee":100,"dispatch_window":"24–48 hours","kerala_delivery_window":"2–4 working days","rest_of_india_delivery_window":"4–7 working days","carrier":"India Post"}'::jsonb
)
on conflict (key) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pose-product-images',
  'pose-product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at before update on public.orders
for each row execute function public.set_updated_at();

drop trigger if exists returns_set_updated_at on public.return_requests;
create trigger returns_set_updated_at before update on public.return_requests
for each row execute function public.set_updated_at();

drop trigger if exists coupons_set_updated_at on public.coupons;
create trigger coupons_set_updated_at before update on public.coupons
for each row execute function public.set_updated_at();

drop trigger if exists settings_set_updated_at on public.store_settings;
create trigger settings_set_updated_at before update on public.store_settings
for each row execute function public.set_updated_at();

alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.return_requests enable row level security;
alter table public.coupons enable row level security;
alter table public.store_settings enable row level security;
alter table public.newsletter_subscribers enable row level security;

revoke all on public.products, public.orders, public.return_requests, public.coupons, public.store_settings, public.newsletter_subscribers
  from anon, authenticated;
grant all on public.products, public.orders, public.return_requests, public.coupons, public.store_settings, public.newsletter_subscribers
  to service_role;

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists returns_order_id_idx on public.return_requests (order_id);

create or replace function public.confirm_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
  item jsonb;
  variant_count integer;
  stock_count integer;
  updated_variants jsonb;
begin
  select * into order_row
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;
  if order_row.status <> 'pending' then
    raise exception 'Only pending orders can be confirmed.';
  end if;
  if jsonb_array_length(order_row.items) = 0 then
    raise exception 'Order has no items.';
  end if;

  for item in select value from jsonb_array_elements(order_row.items)
  loop
    if nullif(item->>'product_id', '') is null then
      raise exception 'Order item is not linked to a stock-tracked product.';
    end if;

    perform 1 from public.products where id = (item->>'product_id')::uuid for update;
    if not found then
      raise exception 'A product in this order no longer exists.';
    end if;

    select count(*), coalesce(max((variant->>'stock')::integer), 0)
      into variant_count, stock_count
    from public.products product,
      lateral jsonb_array_elements(product.variants) as variants(variant)
    where product.id = (item->>'product_id')::uuid
      and variant->>'size' = item->>'size'
      and variant->>'color' = item->>'color'
      and coalesce(variant->>'sku', '') = coalesce(item->>'sku', '');

    if variant_count <> 1 then
      raise exception 'A size/color/SKU variant is missing or ambiguous.';
    end if;
    if stock_count < (item->>'quantity')::integer then
      raise exception 'Not enough stock to confirm this order.';
    end if;

    select jsonb_agg(
      case
        when variant->>'size' = item->>'size'
          and variant->>'color' = item->>'color'
          and coalesce(variant->>'sku', '') = coalesce(item->>'sku', '')
        then jsonb_set(variant, '{stock}', to_jsonb((variant->>'stock')::integer - (item->>'quantity')::integer))
        else variant
      end
      order by position
    )
    into updated_variants
    from public.products product,
      lateral jsonb_array_elements(product.variants) with ordinality as variants(variant, position)
    where product.id = (item->>'product_id')::uuid;

    update public.products set variants = updated_variants where id = (item->>'product_id')::uuid;
  end loop;

  return query
  update public.orders
  set status = 'confirmed', inventory_committed = true
  where id = p_order_id
  returning *;
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
  item jsonb;
  variant_count integer;
  updated_variants jsonb;
begin
  select * into order_row
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;
  if order_row.status not in ('pending', 'confirmed', 'packed') then
    raise exception 'Only pending, confirmed, or packed orders can be cancelled.';
  end if;

  if order_row.inventory_committed then
    for item in select value from jsonb_array_elements(order_row.items)
    loop
      perform 1 from public.products where id = (item->>'product_id')::uuid for update;
      if not found then
        raise exception 'A product in this order no longer exists; stock was not changed.';
      end if;

      select count(*) into variant_count
      from public.products product,
        lateral jsonb_array_elements(product.variants) as variants(variant)
      where product.id = (item->>'product_id')::uuid
        and variant->>'size' = item->>'size'
        and variant->>'color' = item->>'color'
        and coalesce(variant->>'sku', '') = coalesce(item->>'sku', '');

      if variant_count <> 1 then
        raise exception 'A size/color/SKU variant is missing or ambiguous; stock was not changed.';
      end if;

      select jsonb_agg(
        case
          when variant->>'size' = item->>'size'
            and variant->>'color' = item->>'color'
            and coalesce(variant->>'sku', '') = coalesce(item->>'sku', '')
          then jsonb_set(variant, '{stock}', to_jsonb((variant->>'stock')::integer + (item->>'quantity')::integer))
          else variant
        end
        order by position
      )
      into updated_variants
      from public.products product,
        lateral jsonb_array_elements(product.variants) with ordinality as variants(variant, position)
      where product.id = (item->>'product_id')::uuid;

      update public.products set variants = updated_variants where id = (item->>'product_id')::uuid;
    end loop;
  end if;

  return query
  update public.orders
  set status = 'cancelled', inventory_committed = false
  where id = p_order_id
  returning *;
end;
$$;

create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
begin
  if p_status = 'confirmed' then
    return query select * from public.confirm_order(p_order_id);
    return;
  end if;
  if p_status = 'cancelled' then
    return query select * from public.cancel_order(p_order_id);
    return;
  end if;

  select * into order_row from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found.';
  end if;
  if not (
    (order_row.status = 'confirmed' and p_status = 'packed')
    or (order_row.status = 'packed' and p_status = 'shipped')
    or (order_row.status = 'shipped' and p_status = 'delivered')
  ) then
    raise exception 'This order status change is not allowed.';
  end if;

  return query
  update public.orders set status = p_status where id = p_order_id returning *;
end;
$$;

create or replace function public.adjust_variant_stock(
  p_product_id uuid,
  p_size text,
  p_color text,
  p_sku text,
  p_delta integer
)
returns setof public.products
language plpgsql
security invoker
set search_path = public
as $$
declare
  product_row public.products%rowtype;
  variant_count integer;
  stock_count integer;
  next_stock integer;
  updated_variants jsonb;
begin
  if p_delta is null or p_delta not in (-1, 1) then
    raise exception 'Stock can only be adjusted by one unit at a time.';
  end if;

  select * into product_row
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found.';
  end if;

  select count(*), coalesce(max((variant->>'stock')::integer), 0)
    into variant_count, stock_count
  from jsonb_array_elements(product_row.variants) as variants(variant)
  where variant->>'size' = upper(p_size)
    and variant->>'color' = p_color
    and coalesce(variant->>'sku', '') = coalesce(p_sku, '');

  if variant_count <> 1 then
    raise exception 'The size/color/SKU variant is missing or ambiguous.';
  end if;

  next_stock := stock_count + p_delta;
  if next_stock < 0 or next_stock > 100000 then
    raise exception 'Stock must stay between 0 and 100000.';
  end if;

  select jsonb_agg(
    case
      when variant->>'size' = upper(p_size)
        and variant->>'color' = p_color
        and coalesce(variant->>'sku', '') = coalesce(p_sku, '')
      then jsonb_set(variant, '{stock}', to_jsonb(next_stock))
      else variant
    end
    order by position
  )
  into updated_variants
  from jsonb_array_elements(product_row.variants) with ordinality as variants(variant, position);

  return query
  update public.products
  set variants = updated_variants
  where id = p_product_id
  returning *;
end;
$$;

revoke all on function public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  to service_role;
revoke all on function public.adjust_variant_stock(uuid, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.adjust_variant_stock(uuid, text, text, text, integer)
  to service_role;
