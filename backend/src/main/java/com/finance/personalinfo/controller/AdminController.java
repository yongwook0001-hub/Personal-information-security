package com.finance.personalinfo.controller;

import com.finance.personalinfo.repository.AdminAccessRepository;
import com.finance.personalinfo.repository.AdminAccessRepository.Filter;
import com.finance.personalinfo.service.AdminAuditService;
import com.finance.personalinfo.service.AdminReportService;
import com.finance.personalinfo.service.DemoSettings;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {
    private final AdminReportService reports;
    private final AdminAuditService audits;
    private final AdminAccessRepository access;
    private final DemoSettings settings;
    private final com.finance.personalinfo.service.ReviewService reviews;

    public record Reason(String reason) {}
    public record Decision(Boolean approve, String reason) {}

    @GetMapping("/blocked-requests")
    public List<com.finance.personalinfo.service.ReviewService.Summary> pendingRequests() {
        return reviews.pending();
    }

    @PostMapping("/blocked-requests/{id}/decision")
    public com.finance.personalinfo.service.ReviewService.Summary decide(
            @PathVariable int id, @RequestBody Decision decision, Authentication authentication) {
        if (decision.approve() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "검토 결과를 선택하세요.");
        }
        return reviews.decide(id, adminId(authentication), decision.approve(), decision.reason());
    }
    public record OffHoursDemo(Boolean enabled) {}

    @ExceptionHandler(ResponseStatusException.class)
    @ResponseBody
    public org.springframework.http.ResponseEntity<Map<String, String>> handleRequestError(ResponseStatusException error) {
        return org.springframework.http.ResponseEntity.status(error.getStatusCode())
            .body(Map.of("message", error.getReason() == null ? "요청을 처리하지 못했습니다." : error.getReason()));
    }

    @GetMapping("/settings/off-hours-demo")
    public OffHoursDemo offHoursDemo() {
        return new OffHoursDemo(settings.isOffHoursDemo());
    }

    @PutMapping("/settings/off-hours-demo")
    public OffHoursDemo setOffHoursDemo(@RequestBody OffHoursDemo request) {
        if (request.enabled() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시연 상태를 선택하세요.");
        }
        settings.setOffHoursDemo(request.enabled());
        return request;
    }

    @GetMapping("/stats")
    public Map<String, Object> stats(@RequestParam(defaultValue = "14") int days) {
        return reports.stats(validateDays(days));
    }

    @GetMapping("/anomalies")
    public Map<String, Object> anomalies(@RequestParam(defaultValue = "7") int days) {
        return reports.anomalies(validateDays(days));
    }

    @GetMapping("/access-logs")
    public AdminAccessRepository.LogPage accessLogs(@ModelAttribute Filter filter,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 2000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "페이지 범위를 확인하세요.");
        }
        return access.page(filter, page, size);
    }

    @GetMapping("/access-logs/export")
    public List<AdminAccessRepository.Log> export(@ModelAttribute Filter filter) {
        return access.export(filter);
    }

    @GetMapping("/users")
    public List<AdminReportService.Employee> employees() {
        return reports.employees();
    }

    @PostMapping("/users")
    @ResponseStatus(HttpStatus.CREATED)
    public AdminReportService.Employee addEmployee(@RequestBody AdminReportService.NewEmployee request) {
        return reports.addEmployee(request);
    }

    @DeleteMapping("/users/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeEmployee(@PathVariable int id, @RequestBody Reason request, Authentication authentication) {
        reports.removeEmployee(id, adminId(authentication), request.reason());
    }

    @PostMapping("/users/{id}/deactivate")
    public AdminReportService.Employee deactivate(@PathVariable int id, @RequestBody Reason request,
                                                   Authentication authentication) {
        return reports.changeAccess(id, adminId(authentication), false, request.reason());
    }

    @PostMapping("/users/{id}/activate")
    public AdminReportService.Employee activate(@PathVariable int id, @RequestBody Reason request,
                                                 Authentication authentication) {
        return reports.changeAccess(id, adminId(authentication), true, request.reason());
    }

    @GetMapping("/audits")
    public List<AdminAuditService.Entry> audits(@RequestParam(required = false) Integer userId) {
        return audits.list(userId);
    }

    @GetMapping("/customers")
    public List<AdminReportService.CustomerHistory> customers(@RequestParam(required = false) String q) {
        return reports.customers(q, null);
    }

    @GetMapping("/customers/{id}")
    public AdminReportService.CustomerHistory customer(@PathVariable int id) {
        return reports.customers(null, id).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "고객을 찾을 수 없습니다."));
    }

    private int validateDays(int days) {
        if (days < 1 || days > 90) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "조회 기간은 1~90일입니다.");
        }
        return days;
    }

    private int adminId(Authentication authentication) {
        return (Integer) authentication.getCredentials();
    }
}
