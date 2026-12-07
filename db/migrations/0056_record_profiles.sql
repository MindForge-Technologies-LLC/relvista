-- Profile fields on accounts and people, from the Twenty CRM comparison.
--
-- Twenty's standard Company carries employees, LinkedIn, address, annual
-- recurring revenue and an "ideal customer profile" flag; its Person carries
-- LinkedIn and city. These were the fields a team kept asking a custom field
-- for, which works but is invisible to every built-in filter and report.
--
-- All nullable or defaulted, so this is additive: the live build keeps
-- serving against it (schema "ahead") and no existing row changes. Revenue is
-- in minor units like every other amount here (AGENTS.md rule 4). LinkedIn is
-- checked to be an https link on linkedin.com so the column cannot become a
-- place to store arbitrary URLs that the interface then renders as links.

ALTER TABLE companies
  ADD COLUMN employees integer CHECK (employees IS NULL OR employees BETWEEN 0 AND 10000000),
  ADD COLUMN linkedin_url text CHECK (linkedin_url IS NULL OR linkedin_url ~ '^https://([a-z]+\.)?linkedin\.com/' AND length(linkedin_url) <= 300),
  ADD COLUMN city text CHECK (city IS NULL OR length(city) <= 100),
  ADD COLUMN country text CHECK (country IS NULL OR length(country) <= 100),
  ADD COLUMN annual_revenue_minor bigint CHECK (annual_revenue_minor IS NULL OR annual_revenue_minor >= 0),
  ADD COLUMN ideal_customer boolean NOT NULL DEFAULT false;

ALTER TABLE contacts
  ADD COLUMN linkedin_url text CHECK (linkedin_url IS NULL OR linkedin_url ~ '^https://([a-z]+\.)?linkedin\.com/' AND length(linkedin_url) <= 300),
  ADD COLUMN city text CHECK (city IS NULL OR length(city) <= 100);
