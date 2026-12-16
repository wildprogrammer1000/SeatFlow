CREATE UNIQUE INDEX "Hold_one_active_per_account_show"
  ON "Hold" ("userId", "showtimeId") WHERE status = 'ACTIVE';
CREATE INDEX "Hold_show_expiry" ON "Hold" ("showtimeId", "expiresAt") WHERE status = 'ACTIVE';
