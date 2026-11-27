-- Run once on an existing database after 07_migrate_employee_customer_actions.sql.
USE personal_info_system;

ALTER TABLE AccessLogs
    MODIFY COLUMN info_id INT NULL,
    MODIFY COLUMN customer_id INT NULL,
    ADD COLUMN blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE Audits MODIFY COLUMN audited_by INT NULL;
