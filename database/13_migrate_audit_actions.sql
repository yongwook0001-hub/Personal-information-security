USE personal_info_system;

ALTER TABLE Audits ADD COLUMN action VARCHAR(32) NOT NULL DEFAULT 'LEGACY';

UPDATE Audits a
LEFT JOIN BlockedRequests r ON a.audit_notes LIKE CONCAT('[요청 #', r.request_id, ' 검토]%')
SET a.action = CASE
    WHEN r.status = 'APPROVED' THEN 'APPROVE_AND_EXECUTE'
    WHEN r.status = 'REJECTED' THEN 'KEEP_BLOCKED'
    WHEN r.status = 'FAILED' THEN 'EXECUTION_FAILED'
    WHEN a.audit_notes LIKE '[자동 차단]%' THEN 'AUTO_BLOCK'
    WHEN a.audit_notes LIKE '[권한 복구]%' THEN 'ACCESS_RESTORED'
    WHEN a.audit_notes LIKE '[권한 해제]%' THEN 'ACCESS_SUSPENDED'
    WHEN a.audit_notes LIKE '[직원 삭제]%' THEN 'EMPLOYEE_REMOVED'
    ELSE 'LEGACY'
END;

ALTER TABLE Audits DROP COLUMN audit_type;
