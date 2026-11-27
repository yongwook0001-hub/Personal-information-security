package com.finance.personalinfo.controller;

import com.finance.personalinfo.dto.EmployeeAccessLogDTO;
import com.finance.personalinfo.service.AccessLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/access-logs")
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:8000", "http://127.0.0.1:8000"})
public class AccessLogController {

    private final AccessLogService accessLogService;

    @GetMapping("/me")
    public ResponseEntity<List<EmployeeAccessLogDTO>> getMyAccessLogs(
            @RequestParam(defaultValue = "30") int days, Authentication authentication) {
        if (authentication == null || !(authentication.getCredentials() instanceof Integer userId)) {
            return ResponseEntity.status(401).build();
        }
        if (days < 1 || days > 30) {
            return ResponseEntity.badRequest().build();
        }
        return ResponseEntity.ok(accessLogService.getUserAccessLogs(userId, days));
    }
}
