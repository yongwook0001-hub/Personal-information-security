package com.finance.personalinfo.controller;

import com.finance.personalinfo.dto.CustomerDTO;
import com.finance.personalinfo.dto.MaskedCustomerDTO;
import com.finance.personalinfo.service.CustomerService;
import com.finance.personalinfo.service.CustomerAccessGuard.AccountDisabled;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.security.core.Authentication;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/customers")
@RequiredArgsConstructor
@CrossOrigin(origins = {
    "http://localhost:8000",
    "http://127.0.0.1:8000"
})
public class CustomerController {
    private final CustomerService customerService;

    @ExceptionHandler(AccountDisabled.class)
    public ResponseEntity<Map<String, String>> disabled(AccountDisabled error) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
            .body(Map.of("code", "ACCOUNT_DISABLED", "message", error.getMessage()));
    }

    // 전체 고객 조회
    @GetMapping
    public ResponseEntity<List<MaskedCustomerDTO>> getAllCustomers() {
        return ResponseEntity.ok(customerService.getAllCustomers());
    }

    // 고객 상세 조회
    @GetMapping("/{customerId}")
    public ResponseEntity<MaskedCustomerDTO> getCustomerById(
            @PathVariable Integer customerId) {

        try {
            return ResponseEntity.ok(
                customerService.getCustomerById(customerId)
            );
        } catch (IllegalArgumentException e) {
            return ResponseEntity.notFound().build();
        }
    }

    // 사유가 필요한 고객 원문 조회
    @PostMapping("/{customerId}/view")
    public ResponseEntity<CustomerDTO> viewCustomer(
            @PathVariable Integer customerId,
            @RequestBody(required = false) ProcessingRequest request,
            Authentication authentication) {
        CustomerDTO customer = customerService.viewCustomer(customerId, employeeId(authentication),
            reason(request == null ? null : request.reason()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(customer);
    }

    @PostMapping("/{customerId}/download")
    public ResponseEntity<Map<String, String>> downloadCustomer(
            @PathVariable Integer customerId, @RequestBody(required = false) ProcessingRequest request,
            Authentication authentication) {
        Map<String, String> csv = customerService.downloadCustomers(List.of(customerId), employeeId(authentication),
            reason(request == null ? null : request.reason()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(csv);
    }

    @PostMapping("/bulk-download")
    public ResponseEntity<Map<String, String>> bulkDownload(
            @RequestBody(required = false) ProcessingRequest request,
            Authentication authentication) {
        Map<String, String> csv = customerService.downloadCustomers(request == null ? null : request.ids(),
            employeeId(authentication), reason(request == null ? null : request.reason()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(csv);
    }

    @DeleteMapping("/{customerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteCustomer(
            @PathVariable Integer customerId, @RequestBody(required = false) ProcessingRequest request,
            Authentication authentication) {
        customerService.deleteCustomers(List.of(customerId), employeeId(authentication), reason(request == null ? null : request.reason()));
    }

    @PostMapping("/bulk-delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void bulkDelete(
            @RequestBody(required = false) ProcessingRequest request,
            Authentication authentication) {
        customerService.deleteCustomers(request == null ? null : request.ids(), employeeId(authentication),
            reason(request == null ? null : request.reason()));
    }

    public record ProcessingRequest(List<Integer> ids, String reason) {}

    private Integer employeeId(Authentication authentication) {
        if (authentication == null || !(authentication.getCredentials() instanceof Integer userId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return userId;
    }

    private String reason(String reason) {
        if (reason == null || reason.isBlank() || reason.strip().length() > 255) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, "처리 사유를 1~255자로 입력하세요."
            );
        }

        return reason.strip();
    }

    // 고객 추가
    @PostMapping
    public ResponseEntity<?> createCustomer(
            @RequestBody CustomerDTO dto, Authentication authentication) {

        try {
            MaskedCustomerDTO created = customerService.createCustomer(dto, employeeId(authentication), reason(dto.getReason()));

            return ResponseEntity
                .status(HttpStatus.CREATED)
                .body(created);

        } catch (IllegalArgumentException e) {
            return ResponseEntity
                .badRequest()
                .body(Map.of("message", e.getMessage()));
        }
    }
        // 고객 정보 수정
    @PutMapping("/{customerId}")
    public ResponseEntity<?> updateCustomer(
            @PathVariable Integer customerId,
            @RequestBody CustomerDTO dto, Authentication authentication) {

        try {
            CustomerService.UpdateResult updated =
                customerService.updateCustomer(customerId, dto, employeeId(authentication), reason(dto.getReason()));

            return ResponseEntity.ok(updated);

        } catch (IllegalArgumentException e) {
            return ResponseEntity
                .badRequest()
                .body(Map.of("message", e.getMessage()));
        }
    }
}