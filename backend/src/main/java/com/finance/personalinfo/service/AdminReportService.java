package com.finance.personalinfo.service;

import com.finance.personalinfo.dto.MaskedCustomerDTO;
import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Audit.AuditAction;
import com.finance.personalinfo.entity.Customer;
import com.finance.personalinfo.entity.User;
import com.finance.personalinfo.entity.User.UserRole;
import com.finance.personalinfo.repository.AdminAccessRepository;
import com.finance.personalinfo.repository.AdminAccessRepository.Log;
import com.finance.personalinfo.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.nio.charset.StandardCharsets;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AdminReportService {
    private final AdminAccessRepository access;
    private final UserRepository users;
    private final AdminAuditService audits;
    private final PasswordEncoder passwords;
    private final com.finance.personalinfo.repository.ReviewRepository reviews;

    public record NewEmployee(String name, String username, String password) {}

    public record Employee(Integer userId, String username, String name,
                           UserRole role, Boolean isActive, int accessCount7d, LocalDateTime lastAccessAt,
                           int riskScore) {}

    public record CustomerHistory(int customerId, String name, String phone, String birthDate,
                                  long accessCount7d, long distinctUsers7d, LocalDateTime lastAccessAt) {}

    private record Suspect(Integer userId, String username, String name, Boolean isActive,
                           int accessCount, int riskScore, int[] hourly, List<AccessRisk.Alert> alerts) {}
    private record Day(LocalDate date, int count, long offHours) {}
    private record RankedUser(int userId, String name, int count) {}

    public Map<String, Object> stats(int days) {
        LocalDateTime start = startOfPeriod(days);
        var logs = access.since(startOfPeriod(Math.max(7, days)));
        var range = logs.stream().filter(log -> !log.accessedAt().isBefore(start)).toList();
        var groups = range.stream().collect(Collectors.groupingBy(log -> log.accessedAt().toLocalDate()));
        var daily = new ArrayList<Day>();
        for (int day = 0; day < days; day++) {
            LocalDate date = start.toLocalDate().plusDays(day);
            var entries = groups.getOrDefault(date, List.of());
            daily.add(new Day(date, entries.size(), offHoursCount(entries)));
        }
        var today = groups.getOrDefault(LocalDate.now(), List.of());
        int[] hourly = new int[24];
        var actionBreakdown = new EnumMap<ActionType, Integer>(ActionType.class);
        for (var log : range) {
            hourly[log.accessedAt().getHour()]++;
            actionBreakdown.merge(log.actionType(), 1, Integer::sum);
        }
        var topUsers = groupByUser(range).values().stream()
            .map(entries -> new RankedUser(entries.get(0).userId(), entries.get(0).userName(), entries.size()))
            .sorted(Comparator.comparingInt(RankedUser::count).reversed().thenComparingInt(RankedUser::userId))
            .limit(6).toList();
        int flagged = reviews.pendingCount();
        var recentHighRisk = range.stream().filter(log -> log.blocked() || AccessRisk.offHours(log)
            || log.actionType() == ActionType.DOWNLOAD).limit(8).toList();
        return Map.of(
            "today", Map.of("total", today.size(), "offHours", offHoursCount(today),
                "downloads", today.stream().filter(log -> log.actionType() == ActionType.DOWNLOAD).count()),
            "periodTotal", range.size(), "flaggedUsers", flagged, "daily", daily, "hourly", hourly,
            "actionBreakdown", actionBreakdown, "topUsers", topUsers, "recentHighRisk", recentHighRisk
        );
    }

    public Map<String, Object> anomalies(int days) {
        return Map.of("days", days, "rules", AccessRisk.RULES, "users", suspects(access.since(startOfPeriod(days))));
    }

    public List<Employee> employees() {
        var byUser = groupByUser(access.since(startOfPeriod(7)));
        var last = access.lastByUser();
        return users.findAll(Sort.by("userId")).stream().filter(user -> !user.isRetired()).map(user -> {
            var logs = byUser.getOrDefault(user.getUserId(), List.of());
            return employee(user, logs, last.get(user.getUserId()));
        }).toList();
    }

    @Transactional
    public Employee addEmployee(NewEmployee request) {
        String name = request.name() == null ? "" : request.name().strip();
        String username = request.username() == null ? "" : request.username().strip();
        String password = request.password() == null ? "" : request.password();
        if (name.isBlank() || name.length() > 100 || !username.matches("[A-Za-z0-9._-]{3,50}")
                || password.length() < 8 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름, 아이디, 비밀번호을 확인하세요.");
        }
        try {
            User user = users.saveAndFlush(User.builder().name(name).username(username)
                .password(passwords.encode(password))
                .role(UserRole.EMPLOYEE).build());
            return employee(user, List.of(), null);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용된 직원 아이디입니다.", e);
        }
    }

    @Transactional
    public void removeEmployee(int userId, int adminId, String reason) {
        String why = validateReason(reason);
        User user = employeeForUpdate(userId);
        LocalDateTime now = LocalDateTime.now();
        user.setIsActive(false);
        user.setRetired(true);
        audits.save(user, users.getReferenceById(adminId), AuditAction.EMPLOYEE_REMOVED,
            "[직원 삭제] " + why, now);
    }

    @Transactional
    public Employee changeAccess(int userId, int adminId, boolean active, String reason) {
        String why = validateReason(reason);
        User user = employeeForUpdate(userId);
        if (active && reviews.hasPending(userId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이상 탐지 화면에서 미검토 요청을 처리하세요.");
        }
        var now = LocalDateTime.now();
        var start = startOfPeriod(7);
        var logs = access.forUser(userId, start, now);
        if (Boolean.TRUE.equals(user.getIsActive()) != active) {
            user.setIsActive(active);
            audits.save(user, users.getReferenceById(adminId), active ? AuditAction.ACCESS_RESTORED : AuditAction.ACCESS_SUSPENDED,
            (active ? "[권한 복구] " : "[권한 해제] ") + why, now);
        }
        return employee(user, logs, logs.isEmpty() ? access.lastByUser().get(userId) : logs.get(0).accessedAt());
    }

    private String validateReason(String reason) {
        if (reason == null || reason.strip().length() < 5 || reason.strip().length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "처리 사유를 5~255자로 입력하세요.");
        }
        return reason.strip();
    }

    private User employeeForUpdate(int userId) {
        User user = users.findForUpdate(userId).filter(account -> !account.isRetired())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "직원을 찾을 수 없습니다."));
        if (user.getRole() != UserRole.EMPLOYEE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "관리자 계정의 권한은 변경할 수 없습니다.");
        }
        return user;
    }

    public List<CustomerHistory> customers(String query, Integer id) {
        return access.customers(query, id, startOfPeriod(7)).stream().map(customer -> {
            var masked = MaskedCustomerDTO.from(Customer.builder().customerId(customer.customerId())
                .name(customer.name()).phone(customer.phone()).birthDate(customer.birthDate()).build());
            return new CustomerHistory(customer.customerId(), customer.name(), masked.phone(), masked.birthDate(),
                customer.accessCount7d(), customer.distinctUsers7d(), customer.lastAccessAt());
        }).toList();
    }

    static LocalDateTime startOfPeriod(int days) {
        return LocalDate.now().minusDays(days - 1L).atStartOfDay();
    }

    private static long offHoursCount(List<Log> logs) {
        return logs.stream().filter(log -> AccessRisk.offHours(log)).count();
    }

    private static Map<Integer, List<Log>> groupByUser(List<Log> logs) {
        return logs.stream().collect(Collectors.groupingBy(Log::userId));
    }

    private List<Suspect> suspects(List<Log> logs) {
        var byUser = groupByUser(logs);
        return users.findAll().stream().filter(user -> user.getRole() == UserRole.EMPLOYEE && !user.isRetired()).map(user -> {
            var activity = byUser.getOrDefault(user.getUserId(), List.of());
            var risk = AccessRisk.analyze(activity);
            return new Suspect(user.getUserId(), user.getUsername(), user.getName(),
                Boolean.TRUE.equals(user.getIsActive()), activity.size(), risk.riskScore(), risk.hourly(), risk.alerts());
        }).sorted(Comparator.comparingInt(Suspect::riskScore).reversed()
            .thenComparing(Comparator.comparingInt(Suspect::accessCount).reversed())
            .thenComparingInt(Suspect::userId)).toList();
    }

    private Employee employee(User user, List<Log> logs, LocalDateTime last) {
        int score = user.getRole() == UserRole.EMPLOYEE ? AccessRisk.analyze(logs).riskScore() : 0;
        return new Employee(user.getUserId(), user.getUsername(), user.getName(),
            user.getRole(), Boolean.TRUE.equals(user.getIsActive()), logs.size(), last, score);
    }
}
