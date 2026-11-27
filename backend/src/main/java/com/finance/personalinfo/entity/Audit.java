package com.finance.personalinfo.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.time.LocalDateTime;

@Entity
@Table(name = "Audits", indexes = {
    @Index(name = "idx_user", columnList = "user_id"),
    @Index(name = "idx_audited_at", columnList = "audited_at")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Audit {
    
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer auditId;
    
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;
    
    @Enumerated(EnumType.STRING)
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(nullable = false, length = 32)
    private AuditAction action;
    
    @Column(columnDefinition = "LONGTEXT")
    private String auditNotes;
    
    @Column(nullable = false, updatable = false)
    private LocalDateTime auditedAt = LocalDateTime.now();
    
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "audited_by")
    private User auditedBy;
    
    public enum AuditAction {
        AUTO_BLOCK, APPROVE_AND_EXECUTE, KEEP_BLOCKED, EXECUTION_FAILED,
        ACCESS_RESTORED, ACCESS_SUSPENDED, EMPLOYEE_REMOVED, LEGACY
    }
}
