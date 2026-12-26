do $$
declare
  target_product_id uuid;
  fallback_description text := '240 GSM combed cotton jersey with structured collar and Pose Clothing minimalist chest mark.';
begin
  select product.id
  into target_product_id
  from public.products product
  where product.legacy_id = 'pose-boxy-tee-black'
     or lower(btrim(product.name)) = lower('POSE HEAVYWEIGHT TEE BLACK')
  order by coalesce(product.legacy_id = 'pose-boxy-tee-black', false) desc, product.is_active desc, product.created_at
  limit 1
  for update;

  if target_product_id is null then
    insert into public.products (
      legacy_id, name, sku, collection, category, color, fit,
      price, compare_at_price, details, size_chart, active, images, variants,
      mrp, selling_price, fabric_gsm, description, is_active
    )
    values (
      'pose-boxy-tee-black',
      'POSE HEAVYWEIGHT TEE BLACK',
      null,
      'new-collection',
      't-shirts',
      'Black',
      'regular',
      349,
      799,
      fallback_description,
      'S: Chest 40in | M: Chest 42in | L: Chest 44in | XL: Chest 46in',
      true,
      array['/assets/tee-black.jpg']::text[],
      '[]'::jsonb,
      799,
      349,
      240,
      fallback_description,
      true
    )
    returning id into target_product_id;
  else
    update public.products product
    set legacy_id = 'pose-boxy-tee-black',
        name = 'POSE HEAVYWEIGHT TEE BLACK',
        collection = case when product.collection = 'all-products' then 'new-collection' else product.collection end,
        category = case when product.category = 'Uncategorized' then 't-shirts' else product.category end,
        price = case when product.price <= 0 then 349 else product.price end,
        compare_at_price = coalesce(product.compare_at_price, 799),
        details = case when btrim(product.details) = '' then fallback_description else product.details end,
        size_chart = case when btrim(product.size_chart) = '' then 'S: Chest 40in | M: Chest 42in | L: Chest 44in | XL: Chest 46in' else product.size_chart end,
        active = true,
        images = case when cardinality(product.images) = 0 then array['/assets/tee-black.jpg']::text[] else product.images end,
        mrp = case when product.mrp <= 0 then 799 else product.mrp end,
        selling_price = case when product.selling_price <= 0 then 349 else product.selling_price end,
        fabric_gsm = coalesce(product.fabric_gsm, 240),
        description = case when btrim(product.description) = '' then fallback_description else product.description end,
        is_active = true
    where product.id = target_product_id;
  end if;

  insert into public.product_variants (product_id, size, stock_qty)
  values
    (target_product_id, 'S', 0),
    (target_product_id, 'M', 0),
    (target_product_id, 'L', 0),
    (target_product_id, 'XL', 0),
    (target_product_id, 'XXL', 0)
  on conflict (product_id, size) do nothing;

  insert into public.product_images (product_id, image_url, sort_order, is_primary)
  select target_product_id, '/assets/tee-black.jpg', 0, true
  where not exists (
    select 1 from public.product_images image where image.product_id = target_product_id
  )
  on conflict (product_id, image_url) do nothing;

  update public.products product
  set images = coalesce((
        select array_agg(image.image_url order by image.sort_order, image.id)
        from public.product_images image
        where image.product_id = product.id
      ), '{}'::text[]),
      variants = coalesce((
        select jsonb_agg(jsonb_build_object(
          'size', variant.size,
          'color', product.color,
          'sku', coalesce(variant.sku, ''),
          'stock', variant.stock_qty
        ) order by array_position(array['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'FREE SIZE'], upper(variant.size)))
        from public.product_variants variant
        where variant.product_id = product.id
      ), '[]'::jsonb)
  where product.id = target_product_id;
end;
$$;
