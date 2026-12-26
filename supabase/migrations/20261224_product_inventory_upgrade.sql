create extension if not exists pgcrypto;

alter table public.products
  add column if not exists collection text not null default 'all-products',
  add column if not exists category text not null default 'Uncategorized',
  add column if not exists color text not null default 'Black',
  add column if not exists fit text not null default 'regular',
  add column if not exists sku text,
  add column if not exists mrp numeric(10, 2),
  add column if not exists selling_price numeric(10, 2),
  add column if not exists fabric_gsm integer,
  add column if not exists description text not null default '',
  add column if not exists is_active boolean not null default false;

update public.products
set mrp = coalesce(mrp, compare_at_price, price, 0),
    selling_price = coalesce(selling_price, price, 0),
    description = coalesce(nullif(description, ''), details, ''),
    is_active = coalesce(active, false)
where mrp is null or selling_price is null or description is null or description = '' or is_active is distinct from active;

alter table public.products
  alter column mrp set not null,
  alter column selling_price set not null,
  alter column mrp set default 0,
  alter column selling_price set default 0;

alter table public.products drop constraint if exists products_mrp_nonnegative;
alter table public.products add constraint products_mrp_nonnegative check (mrp >= 0);
alter table public.products drop constraint if exists products_selling_price_nonnegative;
alter table public.products add constraint products_selling_price_nonnegative check (selling_price >= 0);
alter table public.products drop constraint if exists products_fabric_gsm_nonnegative;
alter table public.products add constraint products_fabric_gsm_nonnegative check (fabric_gsm is null or fabric_gsm >= 0);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null check (upper(size) in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'FREE SIZE')),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  sku text,
  unique (product_id, size)
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null,
  sort_order integer not null default 0 check (sort_order >= 0),
  is_primary boolean not null default false
);

create unique index if not exists product_images_product_url_unique
  on public.product_images (product_id, image_url);
create unique index if not exists product_images_one_primary_per_product
  on public.product_images (product_id) where is_primary;
create index if not exists product_images_order_idx
  on public.product_images (product_id, sort_order, id);

create table if not exists public.stock_audit_logs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  delta integer not null,
  reason text not null default 'Stock adjustment',
  created_at timestamptz not null default now()
);

create index if not exists stock_audit_product_created_idx
  on public.stock_audit_logs (product_id, created_at desc);

insert into public.product_variants (product_id, size, stock_qty, sku)
select product.id,
       upper(variant.value->>'size'),
       greatest(0, coalesce((variant.value->>'stock_qty')::integer, (variant.value->>'stock')::integer, 0)),
       nullif(variant.value->>'sku', '')
from public.products as product
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(product.variants) = 'array' then product.variants else '[]'::jsonb end
) as variant(value)
where upper(variant.value->>'size') in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'FREE SIZE')
on conflict (product_id, size) do nothing;

insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
select variant.product_id, variant.id, variant.stock_qty, 'Initial stock migration'
from public.product_variants variant
where variant.stock_qty > 0
  and not exists (
    select 1 from public.stock_audit_logs log
    where log.variant_id = variant.id and log.reason = 'Initial stock migration'
  );

insert into public.product_images (product_id, image_url, sort_order, is_primary)
select product.id, image.url, (image.position - 1)::integer, image.position = 1
from public.products as product
cross join lateral unnest(coalesce(product.images, '{}'::text[])) with ordinality as image(url, position)
where nullif(image.url, '') is not null
on conflict (product_id, image_url) do nothing;

update public.store_settings
set value = jsonb_set(
  jsonb_set(
    jsonb_set(coalesce(value, '{}'::jsonb), '{free_shipping_threshold}', coalesce(value->'free_shipping_threshold', '999'::jsonb), true),
    '{low_stock_threshold}',
    coalesce(value->'low_stock_threshold', '3'::jsonb),
    true
  ),
  '{whatsapp_number}',
  coalesce(value->'whatsapp_number', '"917025319976"'::jsonb),
  true
)
where key = 'shipping';

insert into public.store_settings (key, value)
select 'shipping',
       '{"kerala_fee":70,"rest_of_india_fee":100,"dispatch_window":"24–48 hours","kerala_delivery_window":"2–4 working days","rest_of_india_delivery_window":"4–7 working days","carrier":"India Post","free_shipping_threshold":999,"low_stock_threshold":3,"whatsapp_number":"917025319976"}'::jsonb
where not exists (select 1 from public.store_settings where key = 'shipping')
on conflict (key) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images enable row level security;
alter table public.stock_audit_logs enable row level security;

revoke all on public.product_variants, public.product_images, public.stock_audit_logs
  from anon, authenticated;
grant select on public.product_variants, public.product_images to anon, authenticated;
grant all on public.product_variants, public.product_images, public.stock_audit_logs to service_role;
grant select on public.products to anon, authenticated;

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select to anon, authenticated
  using (is_active = true);

drop policy if exists "Public can read active product variants" on public.product_variants;
create policy "Public can read active product variants"
  on public.product_variants for select to anon, authenticated
  using (exists (
    select 1 from public.products
    where products.id = product_variants.product_id and products.is_active = true
  ));

drop policy if exists "Public can read active product images" on public.product_images;
create policy "Public can read active product images"
  on public.product_images for select to anon, authenticated
  using (exists (
    select 1 from public.products
    where products.id = product_images.product_id and products.is_active = true
  ));

drop policy if exists "Store admins can upload product images" on storage.objects;
create policy "Store admins can upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

drop policy if exists "Store admins can update product images" on storage.objects;
create policy "Store admins can update product images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  )
  with check (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

drop policy if exists "Store admins can delete product images" on storage.objects;
create policy "Store admins can delete product images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

create or replace function public.save_product(
  p_product_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_images jsonb
)
returns setof public.products
language plpgsql
security invoker
set search_path = public
as $$
declare
  saved_product public.products%rowtype;
  variant_item jsonb;
  image_item jsonb;
  current_variant public.product_variants%rowtype;
  image_url_value text;
  variant_size text;
  variant_stock integer;
  variant_sku text;
  image_order integer := 0;
  image_primary boolean;
begin
  if jsonb_typeof(p_product) <> 'object'
     or jsonb_typeof(p_variants) <> 'array'
     or jsonb_typeof(p_images) <> 'array'
     or jsonb_array_length(p_variants) > 20
     or jsonb_array_length(p_images) > 8 then
    raise exception 'Product details, variants, or images are invalid.';
  end if;

  if p_product_id is null then
    insert into public.products (
      legacy_id, name, sku, collection, category, color, fit,
      price, compare_at_price, details, size_chart, active, images,
      mrp, selling_price, fabric_gsm, description, is_active
    )
    values (
      nullif(p_product->>'legacy_id', ''),
      p_product->>'name',
      nullif(p_product->>'sku', ''),
      coalesce(p_product->>'collection', 'all-products'),
      p_product->>'category',
      coalesce(p_product->>'color', 'Black'),
      coalesce(p_product->>'fit', 'regular'),
      (p_product->>'selling_price')::numeric,
      nullif(p_product->>'mrp', '')::numeric,
      coalesce(p_product->>'description', ''),
      coalesce(p_product->>'size_chart', ''),
      coalesce((p_product->>'is_active')::boolean, false),
      '{}'::text[],
      coalesce(nullif(p_product->>'mrp', '')::numeric, (p_product->>'selling_price')::numeric),
      (p_product->>'selling_price')::numeric,
      nullif(p_product->>'fabric_gsm', '')::integer,
      coalesce(p_product->>'description', ''),
      coalesce((p_product->>'is_active')::boolean, false)
    )
    returning * into saved_product;
  else
    update public.products
    set legacy_id = nullif(p_product->>'legacy_id', ''),
        name = p_product->>'name',
        sku = nullif(p_product->>'sku', ''),
        collection = coalesce(p_product->>'collection', 'all-products'),
        category = p_product->>'category',
        color = coalesce(p_product->>'color', 'Black'),
        fit = coalesce(p_product->>'fit', 'regular'),
        price = (p_product->>'selling_price')::numeric,
        compare_at_price = nullif(p_product->>'mrp', '')::numeric,
        details = coalesce(p_product->>'description', ''),
        size_chart = coalesce(p_product->>'size_chart', ''),
        active = coalesce((p_product->>'is_active')::boolean, false),
        mrp = coalesce(nullif(p_product->>'mrp', '')::numeric, (p_product->>'selling_price')::numeric),
        selling_price = (p_product->>'selling_price')::numeric,
        fabric_gsm = nullif(p_product->>'fabric_gsm', '')::integer,
        description = coalesce(p_product->>'description', ''),
        is_active = coalesce((p_product->>'is_active')::boolean, false)
    where id = p_product_id
    returning * into saved_product;
    if not found then
      raise exception 'Product not found.';
    end if;
  end if;

  for variant_item in select value from jsonb_array_elements(p_variants)
  loop
    variant_size := upper(variant_item->>'size');
    variant_stock := coalesce((variant_item->>'stock_qty')::integer, 0);
    variant_sku := nullif(variant_item->>'sku', '');
    if variant_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'FREE SIZE')
       or variant_stock < 0 then
      raise exception 'A product size or stock quantity is invalid.';
    end if;

    select * into current_variant
    from public.product_variants
    where product_id = saved_product.id and size = variant_size
    for update;

    if found then
      update public.product_variants
      set stock_qty = variant_stock, sku = variant_sku
      where id = current_variant.id;
      if current_variant.stock_qty <> variant_stock then
        insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
        values (saved_product.id, current_variant.id, variant_stock - current_variant.stock_qty, 'Product inventory edit');
      end if;
    else
      insert into public.product_variants (product_id, size, stock_qty, sku)
      values (saved_product.id, variant_size, variant_stock, variant_sku)
      returning * into current_variant;
      if variant_stock <> 0 then
        insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
        values (saved_product.id, current_variant.id, variant_stock, 'Initial stock');
      end if;
    end if;
  end loop;

  update public.product_images
  set is_primary = false
  where product_id = saved_product.id;

  for image_item in select value from jsonb_array_elements(p_images)
  loop
    image_order := image_order + 1;
    image_url_value := coalesce(image_item->>'image_url', image_item #>> '{}');
    image_primary := coalesce((image_item->>'is_primary')::boolean, image_order = 1);
    if nullif(image_url_value, '') is null then
      raise exception 'An image URL is empty.';
    end if;
    if image_primary then
      update public.product_images
      set is_primary = false
      where product_id = saved_product.id and image_url <> image_url_value;
    end if;
    insert into public.product_images (product_id, image_url, sort_order, is_primary)
    values (saved_product.id, image_url_value, image_order - 1, image_primary)
    on conflict (product_id, image_url) do update
    set sort_order = excluded.sort_order,
        is_primary = excluded.is_primary;
  end loop;

  update public.products
  set images = coalesce((select array_agg(image_url order by sort_order, id)
                         from public.product_images where product_id = saved_product.id), '{}'::text[]),
      variants = coalesce((select jsonb_agg(jsonb_build_object(
                           'size', size, 'color', saved_product.color, 'sku', coalesce(sku, ''), 'stock', stock_qty
                         ) order by size)
                           from public.product_variants where product_id = saved_product.id), '[]'::jsonb)
  where id = saved_product.id;

  return query select * from public.products where id = saved_product.id;
end;
$$;

create or replace function public.adjust_variant_stock(
  p_product_id uuid,
  p_size text,
  p_sku text,
  p_delta integer default null,
  p_stock_qty integer default null,
  p_reason text default 'Manual stock adjustment'
)
returns setof public.product_variants
language plpgsql
security invoker
set search_path = public
as $$
declare
  variant_row public.product_variants%rowtype;
  next_stock integer;
  stock_delta integer;
begin
  if (p_delta is null) = (p_stock_qty is null)
     or (p_delta is not null and p_delta not in (-1, 1))
     or (p_stock_qty is not null and p_stock_qty < 0) then
    raise exception 'Provide an exact non-negative stock value or a +1/-1 adjustment.';
  end if;

  select * into variant_row
  from public.product_variants
  where product_id = p_product_id
    and size = upper(p_size)
    and (p_sku is null or coalesce(sku, '') = coalesce(p_sku, ''))
  for update;
  if not found then
    raise exception 'The requested size/SKU variant was not found.';
  end if;

  next_stock := coalesce(p_stock_qty, variant_row.stock_qty + p_delta);
  if next_stock < 0 or next_stock > 100000 then
    raise exception 'Stock must stay between 0 and 100000.';
  end if;

  stock_delta := next_stock - variant_row.stock_qty;
  update public.product_variants
  set stock_qty = next_stock
  where id = variant_row.id
  returning * into variant_row;
  if stock_delta <> 0 then
    insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
    values (p_product_id, variant_row.id, stock_delta, left(coalesce(p_reason, 'Stock adjustment'), 160));
  end if;

  update public.products
  set variants = coalesce((select jsonb_agg(jsonb_build_object(
                       'size', size, 'color', products.color, 'sku', coalesce(product_variants.sku, ''), 'stock', stock_qty
                     ) order by size)
                       from public.product_variants where product_id = p_product_id), '[]'::jsonb)
  where id = p_product_id;
  return next variant_row;
end;
$$;

create or replace function public.delete_product_image(p_product_id uuid, p_image_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  image_row public.product_images%rowtype;
  remaining_image public.product_images%rowtype;
  image_position integer := 0;
begin
  select * into image_row
  from public.product_images
  where id = p_image_id and product_id = p_product_id
  for update;
  if not found then raise exception 'Product image not found.'; end if;

  delete from public.product_images where id = p_image_id;
  update public.product_images set is_primary = false where product_id = p_product_id;
  for remaining_image in
    select * from public.product_images
    where product_id = p_product_id
    order by sort_order, id
    for update
  loop
    update public.product_images
    set sort_order = image_position,
        is_primary = image_position = 0
    where id = remaining_image.id;
    image_position := image_position + 1;
  end loop;

  update public.products
  set images = coalesce((
    select array_agg(image_url order by sort_order, id)
    from public.product_images where product_id = p_product_id
  ), '{}'::text[])
  where id = p_product_id;
  return to_jsonb(image_row);
end;
$$;

create or replace function public.adjust_variant_stock_batch(p_product_id uuid, p_updates jsonb)
returns setof public.product_variants
language plpgsql
security invoker
set search_path = public
as $$
declare
  update_item jsonb;
  variant_row public.product_variants%rowtype;
  variant_size text;
  next_stock integer;
begin
  if jsonb_typeof(p_updates) <> 'array'
     or jsonb_array_length(p_updates) = 0
     or jsonb_array_length(p_updates) > 20 then
    raise exception 'Provide one or more valid size stock values.';
  end if;

  for update_item in select value from jsonb_array_elements(p_updates)
  loop
    variant_size := upper(update_item->>'size');
    next_stock := (update_item->>'stock_qty')::integer;
    if next_stock < 0 or next_stock > 100000 then
      raise exception 'Stock must stay between 0 and 100000.';
    end if;
    select * into variant_row
    from public.product_variants
    where product_id = p_product_id
      and size = variant_size
      and coalesce(sku, '') = coalesce(update_item->>'sku', '')
    for update;
    if not found then raise exception 'A requested size/SKU variant was not found.'; end if;
    update public.product_variants set stock_qty = next_stock where id = variant_row.id;
    if variant_row.stock_qty <> next_stock then
      insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
      values (p_product_id, variant_row.id, next_stock - variant_row.stock_qty, 'Inventory Save All');
    end if;
  end loop;

  update public.products
  set variants = coalesce((select jsonb_agg(jsonb_build_object(
                       'size', product_variants.size, 'color', products.color,
                       'sku', coalesce(product_variants.sku, ''), 'stock', product_variants.stock_qty
                     ) order by product_variants.size)
                       from public.product_variants
                       where product_variants.product_id = p_product_id), '[]'::jsonb)
  where id = p_product_id;
  return query select * from public.product_variants
    where product_id = p_product_id order by size;
end;
$$;

create or replace function public.confirm_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
  item jsonb;
  variant_row public.product_variants%rowtype;
  quantity integer;
begin
  select * into order_row from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if order_row.status <> 'pending' then raise exception 'Only pending orders can be confirmed.'; end if;
  if jsonb_array_length(order_row.items) = 0 then raise exception 'Order has no items.'; end if;

  for item in select value from jsonb_array_elements(order_row.items)
  loop
    quantity := (item->>'quantity')::integer;
    select * into variant_row
    from public.product_variants
    where product_id = (item->>'product_id')::uuid
      and size = upper(item->>'size')
    for update;
    if not found then raise exception 'An order size/SKU variant is no longer available.'; end if;
    if variant_row.stock_qty < quantity then raise exception 'Not enough stock to confirm this order.'; end if;
    update public.product_variants set stock_qty = stock_qty - quantity where id = variant_row.id;
    insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
    values (variant_row.product_id, variant_row.id, -quantity, 'Order confirmed ' || order_row.order_number);
  end loop;

  update public.products product
  set variants = coalesce((select jsonb_agg(jsonb_build_object(
                       'size', variant.size, 'color', product.color, 'sku', coalesce(variant.sku, ''), 'stock', variant.stock_qty
                     ) order by variant.size)
                       from public.product_variants variant where variant.product_id = product.id), '[]'::jsonb)
  where product.id in (select distinct (value->>'product_id')::uuid from jsonb_array_elements(order_row.items));

  return query update public.orders
  set status = 'confirmed', inventory_committed = true
  where id = p_order_id returning *;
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
  variant_row public.product_variants%rowtype;
  quantity integer;
begin
  select * into order_row from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if order_row.status not in ('pending', 'confirmed', 'packed') then
    raise exception 'Only pending, confirmed, or packed orders can be cancelled.';
  end if;

  if order_row.inventory_committed then
    for item in select value from jsonb_array_elements(order_row.items)
    loop
      quantity := (item->>'quantity')::integer;
      select * into variant_row
      from public.product_variants
      where product_id = (item->>'product_id')::uuid
        and size = upper(item->>'size')
      for update;
      if not found then raise exception 'An order size/SKU variant no longer exists; stock was not restored.'; end if;
      update public.product_variants set stock_qty = stock_qty + quantity where id = variant_row.id;
      insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
      values (variant_row.product_id, variant_row.id, quantity, 'Order cancelled ' || order_row.order_number);
    end loop;
  end if;

  update public.products product
  set variants = coalesce((select jsonb_agg(jsonb_build_object(
                       'size', variant.size, 'color', product.color, 'sku', coalesce(variant.sku, ''), 'stock', variant.stock_qty
                     ) order by variant.size)
                       from public.product_variants variant where variant.product_id = product.id), '[]'::jsonb)
  where product.id in (select distinct (value->>'product_id')::uuid from jsonb_array_elements(order_row.items));

  return query update public.orders
  set status = 'cancelled', inventory_committed = false
  where id = p_order_id returning *;
end;
$$;

revoke all on function public.save_product(uuid, jsonb, jsonb, jsonb),
  public.adjust_variant_stock(uuid, text, text, integer, integer, text),
  public.adjust_variant_stock_batch(uuid, jsonb),
  public.delete_product_image(uuid, uuid),
  public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.save_product(uuid, jsonb, jsonb, jsonb),
  public.adjust_variant_stock(uuid, text, text, integer, integer, text),
  public.adjust_variant_stock_batch(uuid, jsonb),
  public.delete_product_image(uuid, uuid),
  public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  to service_role;
