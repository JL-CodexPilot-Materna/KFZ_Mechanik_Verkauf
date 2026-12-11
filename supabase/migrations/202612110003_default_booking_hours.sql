-- Seed unconfigured weekdays once. Existing weekly windows (including split shifts)
-- take precedence. Subsequent admin edits use the same calendar rules as before.
select pg_advisory_xact_lock(827341, 1);

insert into workshop_private.booking_hours (weekday, opens_at, closes_at)
select d.weekday, time '08:00', time '17:00'
from generate_series(1, 7) as d(weekday)
where not exists (
  select 1 from workshop_private.booking_hours h where h.weekday = d.weekday
);
