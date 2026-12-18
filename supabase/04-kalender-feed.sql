-- Kalenderlenke for Outlook/Google/iPhone (v0.7). Funksjonen «kalender-feed» leser
-- husstandens avtaler med service-nøkkelen, og prosjektet gir ikke den tilgang automatisk.
-- Lim inn i SQL Editor og trykk Run. Kan kjøres flere ganger.
grant usage on schema public to service_role;
grant select on public.items to service_role;
