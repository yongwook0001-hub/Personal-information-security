package com.finance.personalinfo.controller;

import com.finance.personalinfo.service.ReviewService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/employee/blocked-requests")
@RequiredArgsConstructor
public class EmployeeReviewController {
    private final ReviewService reviews;

    @GetMapping
    public List<ReviewService.Summary> history(Authentication authentication) {
        return reviews.employeeHistory((Integer) authentication.getCredentials());
    }

    @PostMapping("/{id}/result")
    public ResponseEntity<Object> result(@PathVariable int id, Authentication authentication) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(reviews.claim(id, (Integer) authentication.getCredentials()));
    }
}
