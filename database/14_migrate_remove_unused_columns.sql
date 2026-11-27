USE personal_info_system;

ALTER TABLE AccessLogs DROP COLUMN ip_address;
ALTER TABLE BlockedRequests DROP COLUMN ip_address;
ALTER TABLE Audits
    DROP COLUMN audit_period_start,
    DROP COLUMN audit_period_end,
    DROP COLUMN access_count,
    DROP COLUMN alert_flags;
ALTER TABLE Users DROP COLUMN created_at, DROP COLUMN updated_at;
ALTER TABLE Customers DROP COLUMN registered_at;
