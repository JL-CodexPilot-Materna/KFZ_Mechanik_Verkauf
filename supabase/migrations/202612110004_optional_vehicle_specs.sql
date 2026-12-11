alter table workshop_private.vehicles
  alter column first_registration drop not null,
  alter column mileage drop not null,
  alter column power_kw drop not null,
  alter column fuel drop not null,
  alter column transmission drop not null;
