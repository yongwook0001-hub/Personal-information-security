-- ============================================================================
-- 고객 개인정보 처리·열람 관리 시스템 - 테이블 생성
-- ============================================================================

-- 데이터베이스 생성
DROP DATABASE IF EXISTS personal_info_system;
CREATE DATABASE IF NOT EXISTS personal_info_system;
USE personal_info_system;

-- ============================================================================
-- 1️⃣ Users (직원/사용자)
-- ============================================================================
CREATE TABLE Users (
    user_id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL COMMENT '로그인 ID',
    password VARCHAR(255) NOT NULL COMMENT '비밀번호 (해시)',
    name VARCHAR(100) NOT NULL COMMENT '직원 이름',
    role ENUM('EMPLOYEE', 'ADMIN') NOT NULL DEFAULT 'EMPLOYEE' COMMENT '권한',
    retired BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE COMMENT '활성 여부',
    INDEX idx_role (role),
    INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='직원 정보';

-- ============================================================================
-- 2️⃣ Customers (고객)
-- ============================================================================
CREATE TABLE Customers (
    customer_id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL COMMENT '고객 이름',
    phone VARCHAR(20) COMMENT '전화번호',
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    row_version BIGINT NOT NULL DEFAULT 0,
    birth_date DATE NOT NULL COMMENT '생년월일',
    INDEX idx_name (name),
    INDEX idx_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='고객 정보';

-- ============================================================================
-- ============================================================================

-- ============================================================================
-- ============================================================================

-- ============================================================================
-- 3️⃣ AccessLogs (개인정보 접근 기록) ⭐ 핵심 테이블
-- ============================================================================
CREATE TABLE AccessLogs (
    log_id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL COMMENT '접근한 직원',
    customer_id INT NULL COMMENT '고객 ID',
    action_type ENUM('VIEW', 'EDIT', 'DELETE', 'DOWNLOAD', 'CREATE') NOT NULL COMMENT '접근 유형',
    access_reason VARCHAR(255) COMMENT '접근 사유',
    accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '접근 시각',
    approved_by INT NULL,
    changed_fields VARCHAR(100) COMMENT '수정된 항목 이름',
    blocked BOOLEAN NOT NULL DEFAULT FALSE,
    simulated_off_hours BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (user_id) REFERENCES Users(user_id),
    FOREIGN KEY (customer_id) REFERENCES Customers(customer_id),
    CONSTRAINT fk_accesslogs_approver FOREIGN KEY (approved_by) REFERENCES Users(user_id),
    INDEX idx_user (user_id),
    INDEX idx_customer (customer_id),
    INDEX idx_accessed_at (accessed_at),
    INDEX idx_composite (user_id, accessed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='개인정보 접근 기록';

-- ============================================================================
-- ============================================================================

-- ============================================================================
-- 4️⃣ Audits (감사 기록 & 이상 탐지)
-- ============================================================================
CREATE TABLE Audits (
    audit_id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL COMMENT '대상 직원',
    action VARCHAR(32) NOT NULL DEFAULT 'LEGACY' COMMENT '실제 조치',
    audit_notes LONGTEXT COMMENT '감사 코멘트',
    audited_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT '감사 시각',
    audited_by INT NULL COMMENT '감사자 (NULL이면 시스템)',
    FOREIGN KEY (user_id) REFERENCES Users(user_id),
    FOREIGN KEY (audited_by) REFERENCES Users(user_id),
    INDEX idx_user (user_id),
    INDEX idx_audited_at (audited_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='감사 기록 및 이상 탐지';

-- ============================================================================
-- 테이블 생성 완료
-- ============================================================================
CREATE TABLE IF NOT EXISTS AdminSettings (
    setting_id TINYINT PRIMARY KEY,
    off_hours_demo BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT IGNORE INTO AdminSettings (setting_id) VALUES (1);

SELECT '테이블 생성 완료' AS status;

CREATE TABLE BlockedRequests (
    request_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    action_type VARCHAR(16) NOT NULL,
    rule_name VARCHAR(40) NOT NULL,
    reason VARCHAR(255) NOT NULL,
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
