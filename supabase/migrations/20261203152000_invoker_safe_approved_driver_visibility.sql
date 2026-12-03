-- Publish only an allow-listed driver ID, never KYC fields, for the invoker-secure marketplace view.
CREATE TABLE IF NOT EXISTS public.approved_driver_visibility (
  user_id uuid PRIMARY KEY REFERENCES public.driver_profiles(user_id) ON DELETE CASCADE,
  approved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.approved_driver_visibility ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can read approved driver visibility" ON public.approved_driver_visibility;
CREATE POLICY "Public can read approved driver visibility"
ON public.approved_driver_visibility FOR SELECT TO anon, authenticated
USING (true);
REVOKE ALL ON public.approved_driver_visibility FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.approved_driver_visibility TO anon, authenticated;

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

  IF NEW.status = 'approved' THEN
    INSERT INTO public.approved_driver_visibility(user_id, approved_at)
    VALUES (NEW.user_id, COALESCE(NEW.reviewed_at, now()))
    ON CONFLICT (user_id) DO UPDATE SET approved_at = EXCLUDED.approved_at;
  ELSE
    DELETE FROM public.approved_driver_visibility WHERE user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_driver_vehicle_approval() FROM PUBLIC, anon, authenticated;

INSERT INTO public.approved_driver_visibility(user_id, approved_at)
SELECT user_id, COALESCE(reviewed_at, now())
FROM public.driver_profiles
WHERE status = 'approved'
ON CONFLICT (user_id) DO UPDATE SET approved_at = EXCLUDED.approved_at;

DELETE FROM public.approved_driver_visibility v
WHERE NOT EXISTS (
  SELECT 1 FROM public.driver_profiles p
  WHERE p.user_id = v.user_id AND p.status = 'approved'
);

CREATE OR REPLACE VIEW public.active_driver_vehicles
WITH (security_invoker = true, security_barrier = true)
AS
SELECT v.id, v.driver_id, v.vehicle_type, v.make_model, v.seating_capacity,
       v.price_per_km, v.vehicle_photo_path, v.status, v.created_at,
       v.driver_name, v.registration_number, v.starting_location,
       v.tour_destination, v.fixed_package_price
  FROM public.driver_vehicles v
  JOIN public.approved_driver_visibility a ON a.user_id = v.driver_id
 WHERE v.status = 'active';

GRANT SELECT ON public.active_driver_vehicles TO anon, authenticated;
