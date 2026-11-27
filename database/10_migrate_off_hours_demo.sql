USE personal_info_system;

ALTER TABLE AccessLogs ADD COLUMN simulated_off_hours BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS AdminSettings (
    setting_id TINYINT PRIMARY KEY,
    off_hours_demo BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT IGNORE INTO AdminSettings (setting_id) VALUES (1);
