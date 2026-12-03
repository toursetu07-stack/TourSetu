alter table private.manual_upi_utr_registry
  drop constraint if exists manual_upi_utr_registry_source_type_check;
alter table private.manual_upi_utr_registry
  add constraint manual_upi_utr_registry_source_type_check
  check (source_type in ('agency_package','hotel_booking','taxi_request'));
