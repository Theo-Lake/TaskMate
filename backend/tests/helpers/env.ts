// Runs before any application code is loaded, because some modules read these at import time.
process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/taskmate_test";
process.env.ACCESS_TOKEN_SECRET = "test-access-secret";
process.env.REFRESH_TOKEN_SECRET = "test-refresh-secret";
process.env.PLATFORM_USER_ID = "1";
process.env.SMTP_USER = "test@example.com";
