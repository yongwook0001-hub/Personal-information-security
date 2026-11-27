package com.finance.personalinfo.service;

import com.finance.personalinfo.entity.Audit;
import com.finance.personalinfo.entity.Audit.AuditAction;
import com.finance.personalinfo.entity.User;
import com.finance.personalinfo.repository.AuditRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class AdminAuditService {
    private final AuditRepository audits;

    public record Entry(Integer auditId, Integer userId, String userName, AuditAction action,
                        String auditNotes, LocalDateTime auditedAt,
                        String auditedByName) {}

    @Transactional(readOnly = true)
    public List<Entry> list(Integer userId) {
        var sort = Sort.by(Sort.Direction.DESC, "auditedAt", "auditId");
        var records = userId == null ? audits.findAll(sort) : audits.findByUserUserId(userId, sort);
        return records.stream().map(this::entry).toList();
    }

    Audit save(User target, User actor, AuditAction action, String notes, LocalDateTime now) {
        return audits.save(Audit.builder().user(target).auditedBy(actor).action(action)
            .auditNotes(notes).auditedAt(now).build());
    }

    private Entry entry(Audit audit) {
        return new Entry(audit.getAuditId(), audit.getUser().getUserId(), audit.getUser().getName(),
            audit.getAction(), audit.getAuditNotes(), audit.getAuditedAt(),
            audit.getAuditedBy() == null ? "시스템 자동 탐지" : audit.getAuditedBy().getName());
    }
}
