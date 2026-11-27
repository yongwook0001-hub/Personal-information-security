package com.finance.personalinfo.service;

import com.finance.personalinfo.dto.EmployeeAccessLogDTO;
import com.finance.personalinfo.entity.AccessLog;
import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Customer;
import com.finance.personalinfo.repository.AccessLogRepository;
import com.finance.personalinfo.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class AccessLogService {
    
    private final AccessLogRepository accessLogRepository;
    private final UserRepository userRepository;
    
    public void recordAccess(Customer customer, Integer userId, ActionType action, String reason) {
        recordAccess(customer, userId, action, reason, null);
    }

    public void recordAccess(Customer customer, Integer userId, ActionType action, String reason, String changedFields) {
        recordAccess(customer, userId, action, reason, changedFields, null);
    }

    public void recordAccess(Customer customer, Integer userId, ActionType action, String reason, String changedFields, Integer approvedBy) {
        accessLogRepository.save(AccessLog.builder().user(userRepository.getReferenceById(userId))
            .customer(customer).actionType(action).accessReason(reason).changedFields(changedFields)
            .approvedBy(approvedBy == null ? null : userRepository.getReferenceById(approvedBy))
            .accessedAt(LocalDateTime.now()).build());
    }

    public List<EmployeeAccessLogDTO> getUserAccessLogs(Integer userId, int days) {
        return accessLogRepository.findRecentAccessLogs(userId, LocalDateTime.now().toLocalDate().minusDays(days - 1L).atStartOfDay());
    }
}
