package com.finance.personalinfo.dto;

import com.finance.personalinfo.entity.AccessLog.ActionType;

import java.time.LocalDateTime;

public record EmployeeAccessLogDTO(
    Integer logId, Integer customerId, Boolean deleted, ActionType actionType,
    String accessReason, LocalDateTime accessedAt, Boolean blocked, Boolean simulatedOffHours
) {
    public String getCustomerName() {
        return customerId == null ? "신규 고객" : "고객 #" + customerId;
    }
}
