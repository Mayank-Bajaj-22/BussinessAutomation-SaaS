-- This is an empty migration.

CREATE UNIQUE INDEX "services_org_name_ci_unique"
ON "services" (
    "organizationId",
    LOWER(TRIM("name"))
);