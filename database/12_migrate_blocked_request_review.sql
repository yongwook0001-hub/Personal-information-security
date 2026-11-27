USE personal_info_system;

ALTER TABLE Customers ADD COLUMN row_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE AccessLogs ADD COLUMN approved_by INT NULL,
    ADD CONSTRAINT fk_accesslogs_approver FOREIGN KEY (approved_by) REFERENCES Users(user_id);

CREATE TABLE BlockedRequests (
    request_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    action_type VARCHAR(16) NOT NULL,
    rule_name VARCHAR(40) NOT NULL,
    reason VARCHAR(255) NOT NULL,
    ip_address VARCHAR(45),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status ENUM('PENDING', 'APPROVED', 'REJECTED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    payload JSON NOT NULL,
    result_message VARCHAR(255),
    reviewed_by INT,
    reviewed_at TIMESTAMP NULL,
    received_at TIMESTAMP NULL,
    INDEX idx_blocked_status (status, request_id),
    INDEX idx_blocked_user (user_id, status, reviewed_at),
    FOREIGN KEY (user_id) REFERENCES Users(user_id),
    FOREIGN KEY (reviewed_by) REFERENCES Users(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
