-- One-time local setup for DraftSpace development and test databases.
-- Run as the PostgreSQL superuser after replacing both passwords:
--   psql -U postgres -h localhost -f server/scripts/create-local-dbs.sql
--
-- Each database gets its own role, and CONNECT is revoked from PUBLIC, so the test role cannot
-- reach development data (and vice versa). CREATEDB lets `prisma migrate dev` create its
-- temporary shadow database.

CREATE ROLE draftspace_dev_user  LOGIN PASSWORD 'REPLACE_WITH_DEV_PASSWORD'  CREATEDB;
CREATE ROLE draftspace_test_user LOGIN PASSWORD 'REPLACE_WITH_TEST_PASSWORD';

CREATE DATABASE draftspace_dev  OWNER draftspace_dev_user;
CREATE DATABASE draftspace_test OWNER draftspace_test_user;

REVOKE CONNECT ON DATABASE draftspace_dev  FROM PUBLIC;
REVOKE CONNECT ON DATABASE draftspace_test FROM PUBLIC;
