# Security policy

Please do not report security problems in public issues.

Use GitHub's **Report a vulnerability** button (Security tab of this repository) to send a private report. Include
what you found, how to reproduce it, and the version or commit. We aim to acknowledge reports within 3 working days
and will tell you when a fix ships.

In scope: this repository's code, and Relvista Cloud (relvista.mindforgetech.net) when testing with your own
workspace only. Do not access other customers' data, run denial-of-service tests or social-engineer staff.

Tenant isolation (row-level security, the `crm_runtime` role) is the property we care about most: a way to read or
change another workspace's data is the most valuable report you can send.
