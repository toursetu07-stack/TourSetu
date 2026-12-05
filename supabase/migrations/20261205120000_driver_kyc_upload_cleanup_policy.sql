-- Permit a driver to remove their own incomplete KYC uploads when a multi-file submission fails.
-- Files remain private; ownership is restricted to the authenticated user's UID folder.
drop policy if exists "driver KYC owner delete" on storage.objects;
create policy "driver KYC owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'driver-verification-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
