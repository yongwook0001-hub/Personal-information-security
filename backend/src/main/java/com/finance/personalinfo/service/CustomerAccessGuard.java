package com.finance.personalinfo.service;

import com.finance.personalinfo.dto.CustomerDTO;
import com.finance.personalinfo.entity.AccessLog;
import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Audit.AuditAction;
import com.finance.personalinfo.entity.Customer;
import com.finance.personalinfo.entity.User.UserRole;
import com.finance.personalinfo.repository.AccessLogRepository;
import com.finance.personalinfo.repository.AdminAccessRepository;
import com.finance.personalinfo.repository.UserRepository;
import com.finance.personalinfo.repository.ReviewRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class CustomerAccessGuard {
    private final UserRepository users;
    private final AccessLogRepository accessLogs;
    private final AdminAccessRepository history;
    private final AdminAuditService audits;
    private final DemoSettings settings;
    private final ReviewRepository reviews;

    public static final class AccountDisabled extends RuntimeException {
        public AccountDisabled(String message) {
            super(message);
        }
    }

    public void check(Integer userId, ActionType action, List<Customer> targets, String reason, CustomerDTO data) {
        var user = users.findForUpdate(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (user.isRetired() || !Boolean.TRUE.equals(user.getIsActive())) {
            throw new AccountDisabled("접근 권한이 해제된 계정입니다. 관리자에게 문의하세요.");
        }
        if (user.getRole() == UserRole.ADMIN) return;

        LocalDateTime now = LocalDateTime.now();
        var start = AdminReportService.startOfPeriod(7);
        var recent = history.forUser(userId, start, now);
        int count = Math.max(1, targets.size());
        boolean demo = settings.isOffHoursDemo();
        String rule = demo ? AccessRisk.OFF_HOURS : AccessRisk.blockingRule(recent, action, count, now);
        if (rule == null) return;

        reviews.add(userId, action, targets, data, rule, reason, now);
        String label = AccessRisk.RULES.get(rule).label();
        String why = "[차단된 시도] " + label;
        if (targets.isEmpty()) {
            accessLogs.save(AccessLog.builder().user(user).actionType(action).accessReason(why)
                .accessedAt(now).blocked(true).simulatedOffHours(demo).build());
        } else {
            for (Customer target : targets) {
                accessLogs.save(AccessLog.builder().user(user).customer(target).actionType(action).accessReason(why)
                    .accessedAt(now).blocked(true).simulatedOffHours(demo).build());
            }
        }
        user.setIsActive(false);
        audits.save(user, null, AuditAction.AUTO_BLOCK,
            "[자동 차단] " + label + (demo ? " (발표 시연)" : ""), now);
        // The transaction commits the account change and audit even though the business operation is refused.
        throw new AccountDisabled("이상 접근이 감지되어 권한이 해제되었습니다. 사유: " + label);
    }
}
