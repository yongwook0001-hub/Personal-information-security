package com.finance.personalinfo.service;

import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Audit.AuditAction;
import com.finance.personalinfo.repository.ReviewRepository;
import com.finance.personalinfo.repository.ReviewRepository.Entry;
import com.finance.personalinfo.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class ReviewService {
    private final ReviewRepository reviews;
    private final CustomerService customers;
    private final UserRepository users;
    private final AdminAuditService audits;

    public record Summary(int id, int userId, String userName, ActionType action, String rule, String reason,
                          List<Integer> customerIds, String status, String message, LocalDateTime createdAt,
                          boolean available) {}

    public List<Summary> pending() {
        return reviews.pending().stream().map(this::summary).toList();
    }

    public List<Summary> employeeHistory(int userId) {
        return reviews.forEmployee(userId).stream().map(this::summary).toList();
    }

    @Transactional
    public Summary decide(int id, int adminId, boolean approve, String note) {
        if (note == null || note.strip().length() < 5 || note.strip().length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "검토 사유를 5~255자로 입력하세요.");
        }
        Entry entry = get(id);
        if (!entry.status().equals("PENDING")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 검토한 요청입니다.");
        }

        String status = "REJECTED";
        String message = "차단을 유지했습니다.";
        var now = LocalDateTime.now();
        if (approve) {
            try {
                customers.executeApproved(entry, adminId);
                status = "APPROVED";
                message = "권한을 복구하고 승인된 요청을 처리했습니다.";
            } catch (CustomerService.ReplayRejected error) {
                status = "FAILED";
                message = error.getMessage();
            }
        }
        var employee = users.findForUpdate(entry.userId()).orElseThrow();
        if (approve && !employee.isRetired()) {
            employee.setIsActive(true);
        }
        reviews.resolve(entry, status, message, adminId, now);
        AuditAction action = switch (status) {
            case "APPROVED" -> AuditAction.APPROVE_AND_EXECUTE;
            case "REJECTED" -> AuditAction.KEEP_BLOCKED;
            default -> AuditAction.EXECUTION_FAILED;
        };
        audits.save(employee, users.getReferenceById(adminId), action,
            "[요청 #" + entry.id() + " 검토] " + message + " " + note.strip(), now);
        return summary(get(id));
    }

    @Transactional
    public Object claim(int id, int userId) {
        Entry entry = get(id);
        if (entry.userId() != userId) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (!summary(entry).available()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다시 받을 수 없는 결과입니다.");
        }
        try {
            Object result = customers.approvedResult(entry);
            reviews.receive(id);
            return result;
        } catch (CustomerService.ReplayRejected error) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, error.getMessage());
        }
    }

    private Entry get(int id) {
        return reviews.lock(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private Summary summary(Entry e) {
        var rule = AccessRisk.RULES.get(e.rule());
        boolean available = e.status().equals("APPROVED") && e.receivedAt() == null
            && e.reviewedAt().isAfter(LocalDateTime.now().minusDays(7))
            && (e.action() == ActionType.VIEW || e.action() == ActionType.DOWNLOAD);
        return new Summary(e.id(), e.userId(), e.userName(), e.action(),
            rule == null ? e.rule() : rule.label(), e.reason(), e.input().targets().stream().map(ReviewRepository.Target::customerId).toList(),
            e.status(), e.message(), e.createdAt(), available);
    }
}
