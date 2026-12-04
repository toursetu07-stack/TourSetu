-- Enable realtime delivery for every customer/vendor booking view.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'hotel_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hotel_bookings;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'agency_package_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agency_package_bookings;
  END IF;
END $$;
