-- Run once on an existing database initialized with the previous database/01_schema.sql.
USE personal_info_system;

ALTER TABLE Customers ADD COLUMN deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE AccessLogs MODIFY COLUMN action_type
    ENUM('VIEW', 'EDIT', 'DELETE', 'DOWNLOAD', 'CREATE') NOT NULL COMMENT '접근 유형';

INSERT INTO PersonalInfoTypes (type_name, sensitivity_level, description)
SELECT '전화번호', 2, '연락처'
WHERE NOT EXISTS (SELECT 1 FROM PersonalInfoTypes WHERE type_name = '전화번호');
