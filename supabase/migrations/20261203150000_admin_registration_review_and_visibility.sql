-- Admin-only access to private partner KYC files and approval-driven driver visibility.
CREATE POLICY "TourSetu admins read agency verification documents"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'agency-verification-documents' AND public.is_toursetu_admin());

CREATE POLICY "TourSetu admins read hotel verification documents"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'hotel-verification-documents' AND public.is_toursetu_admin());

CREATE POLICY "TourSetu admins read business documents"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'business-docs' AND public.is_toursetu_admin());

CREATE OR REPLACE FUNCTION public.sync_driver_vehicle_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE public.driver_vehicles
     SET status = CASE WHEN NEW.status = 'approved' THEN 'active' ELSE 'inactive' END
   WHERE driver_id = NEW.user_id;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_driver_vehicle_approval() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS driver_profile_vehicle_approval_sync ON public.driver_profiles;
CREATE TRIGGER driver_profile_vehicle_approval_sync
AFTER INSERT OR UPDATE OF status ON public.driver_profiles
FOR EACH ROW EXECUTE FUNCTION public.sync_driver_vehicle_approval();

-- Keep existing records consistent with the driver's review state.
UPDATE public.driver_vehicles v
   SET status = CASE WHEN p.status = 'approved' THEN 'active' ELSE 'inactive' END
  FROM public.driver_profiles p
 WHERE p.user_id = v.driver_id
   AND v.status IS DISTINCT FROM CASE WHEN p.status = 'approved' THEN 'active' ELSE 'inactive' END;

-- The public marketplace view exposes only active vehicles belonging to approved drivers.
CREATE OR REPLACE VIEW public.active_driver_vehicles
WITH (security_invoker = true, security_barrier = true)
AS
SELECT v.id,
       v.driver_id,
       v.vehicle_type,
       v.make_model,
       v.seating_capacity,
       v.price_per_km,
       v.vehicle_photo_path,
       v.status,
       v.created_at,
       v.driver_name,
       v.registration_number,
       v.starting_location,
       v.tour_destination,
       v.fixed_package_price
  FROM public.driver_vehicles v
  JOIN public.driver_profiles p ON p.user_id = v.driver_id
 WHERE v.status = 'active'
   AND p.status = 'approved';

GRANT SELECT ON public.active_driver_vehicles TO anon, authenticated;
