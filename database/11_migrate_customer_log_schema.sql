USE personal_info_system;

-- Remove the audit-log foreign key before removing its former target.
SET @info_fk = (
    SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = 'accesslogs'
      AND COLUMN_NAME = 'info_id' AND REFERENCED_TABLE_NAME IS NOT NULL
    LIMIT 1
);
SET @drop_info_fk = IF(@info_fk IS NULL, 'SELECT 1',
    CONCAT('ALTER TABLE AccessLogs DROP FOREIGN KEY `', REPLACE(@info_fk, '`', '``'), '`'));
PREPARE remove_constraint FROM @drop_info_fk;
EXECUTE remove_constraint;
DEALLOCATE PREPARE remove_constraint;

ALTER TABLE AccessLogs DROP COLUMN info_id, DROP COLUMN device_info,
    ADD COLUMN changed_fields VARCHAR(100) NULL COMMENT '수정된 항목 이름';
ALTER TABLE Users DROP COLUMN email, DROP COLUMN position;
DROP TABLE DeletionRequests, PersonalInfo, PersonalInfoTypes;
