do $$
declare
  target record;
  trigger_sql text;
begin
  for target in
    select c.relname as table_name, t.tgname as trigger_name, t.oid
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('agency_package_bookings', 'hotel_bookings')
      and t.tgname in ('email-agency-package', 'email-hotel-bookings')
      and not t.tgisinternal
  loop
    trigger_sql := pg_get_triggerdef(target.oid);
    trigger_sql := replace(trigger_sql, ' AFTER INSERT ON public.', ' AFTER INSERT OR UPDATE ON public.');
    if position('AFTER INSERT OR UPDATE' in trigger_sql) = 0 then
      raise exception 'Could not safely add UPDATE event to % on %', target.trigger_name, target.table_name;
    end if;
    execute format('drop trigger %I on public.%I', target.trigger_name, target.table_name);
    execute trigger_sql;
  end loop;
end $$;
