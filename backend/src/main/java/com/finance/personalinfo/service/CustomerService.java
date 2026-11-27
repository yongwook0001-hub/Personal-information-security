
package com.finance.personalinfo.service;

import com.finance.personalinfo.dto.CustomerDTO;
import com.finance.personalinfo.dto.MaskedCustomerDTO;
import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Customer;
import com.finance.personalinfo.repository.CustomerRepository;
import com.finance.personalinfo.repository.ReviewRepository.Entry;
import com.finance.personalinfo.repository.UserRepository;

import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class CustomerService {

    private final CustomerRepository customerRepository;
    private final AccessLogService accessLogService;
    private final CustomerAccessGuard accessGuard;
    private final UserRepository users;

    // 전체 고객 조회
    public List<MaskedCustomerDTO> getAllCustomers() {
        return customerRepository.findByDeletedFalse(Sort.by("customerId"))
            .stream()
            .map(MaskedCustomerDTO::from)
            .collect(Collectors.toList());
    }

    // 고객 상세 조회
    public MaskedCustomerDTO getCustomerById(Integer customerId) {
        return customerRepository.findByCustomerIdAndDeletedFalse(customerId)
            .map(MaskedCustomerDTO::from)
            .orElseThrow(() ->
                new IllegalArgumentException("Customer not found"));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = CustomerAccessGuard.AccountDisabled.class)
    public CustomerDTO viewCustomer(Integer customerId, Integer userId, String reason) {
        Customer customer = getActiveCustomerForUpdate(customerId);
        accessGuard.check(userId, ActionType.VIEW, List.of(customer), reason, null);
        accessLogService.recordAccess(customer, userId, ActionType.VIEW, reason);
        return convertToDTO(customer);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = CustomerAccessGuard.AccountDisabled.class)
    public Map<String, String> downloadCustomers(List<Integer> ids, Integer userId, String reason) {
        List<Customer> customers = getActiveCustomersForUpdate(ids);
        accessGuard.check(userId, ActionType.DOWNLOAD, customers, reason, null);
        for (Customer customer : customers) {
            accessLogService.recordAccess(customer, userId, ActionType.DOWNLOAD, reason);
        }
        return csvResult(customers);
    }

    private Map<String, String> csvResult(List<Customer> customers) {
        StringBuilder csv = new StringBuilder("고객번호,이름,전화번호,생년월일\r\n");
        for (Customer customer : customers) {
            csv.append(customer.getCustomerId()).append(',')
                .append(csvField(customer.getName())).append(',')
                .append(csvField(customer.getPhone())).append(',')
                .append(customer.getBirthDate()).append("\r\n");
        }
        String fileName = customers.size() == 1
            ? "customer_" + customers.get(0).getCustomerId() + ".csv"
            : "selected_customers.csv";
        return Map.of("fileName", fileName, "mimeType", "text/csv;charset=utf-8", "content", csv.toString());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = CustomerAccessGuard.AccountDisabled.class)
    public void deleteCustomers(List<Integer> ids, Integer userId, String reason) {
        List<Customer> customers = getActiveCustomersForUpdate(ids);
        accessGuard.check(userId, ActionType.DELETE, customers, reason, null);
        delete(customers, userId, reason, null);
    }

    private void delete(List<Customer> customers, int userId, String reason, Integer approver) {
        for (Customer customer : customers) {
            accessLogService.recordAccess(customer, userId, ActionType.DELETE, reason, null, approver);
            customer.setDeleted(true);
        }
    }

    private List<Customer> getActiveCustomersForUpdate(List<Integer> ids) {
        if (ids == null || ids.isEmpty() || ids.stream().anyMatch(id -> id == null || id <= 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "고객을 선택하세요.");
        }
        return ids.stream().distinct().sorted().map(this::getActiveCustomerForUpdate).toList();
    }

    private Customer getActiveCustomerForUpdate(Integer customerId) {
        return customerRepository.findActiveForUpdate(customerId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "존재하지 않는 고객입니다."));
    }

    private String csvField(String value) {
        String field = Objects.toString(value, "");
        String trimmed = field.stripLeading();
        if (field.startsWith("\t") || field.startsWith("\r") || field.startsWith("\n")
                || (!trimmed.isEmpty() && "=+-@＝＋－＠".indexOf(trimmed.charAt(0)) >= 0)) {
            field = "'" + field;
        }
        return "\"" + field.replace("\"", "\"\"") + "\"";
    }

    // 고객 추가
    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = CustomerAccessGuard.AccountDisabled.class)
    public MaskedCustomerDTO createCustomer(CustomerDTO dto, Integer userId, String reason) {
        return create(dto, userId, reason, null);
    }

    private MaskedCustomerDTO create(CustomerDTO dto, Integer userId, String reason, Integer approver) {
        if (dto.getName() == null ||
            dto.getName().isBlank() || dto.getName().trim().length() > 100 ||
            (dto.getPhone() != null && dto.getPhone().trim().length() > 20) ||
            dto.getBirthDate() == null) {
            throw new IllegalArgumentException(
                "이름, 전화번호, 생년월일을 확인하세요.");
        }

        String name = dto.getName().trim();
        String phone = normalizePhone(dto.getPhone());

        if (approver == null) accessGuard.check(userId, ActionType.CREATE, List.of(), reason, dto);
        if (customerRepository.existsByNameAndBirthDateAndPhoneAndDeletedFalse(
                name, dto.getBirthDate(), phone)) {
            throw new IllegalArgumentException(
                "이미 등록된 고객입니다.");
        }

        Customer customer = Customer.builder()
            .name(name)
            .birthDate(dto.getBirthDate())
            .phone(phone)
            .build();

        Customer savedCustomer = customerRepository.save(customer);

        accessLogService.recordAccess(savedCustomer, userId, ActionType.CREATE, reason, null, approver);
        return MaskedCustomerDTO.from(savedCustomer);
    }

    // 고객 정보 수정
    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = CustomerAccessGuard.AccountDisabled.class)
    public UpdateResult updateCustomer(
            Integer customerId, CustomerDTO dto, Integer userId, String reason) {
        return edit(getActiveCustomerForUpdate(customerId), dto, userId, reason, null);
    }

    private UpdateResult edit(Customer customer, CustomerDTO dto, int userId, String reason, Integer approver) {
        int customerId = customer.getCustomerId();
        if (dto.getName() == null ||
            dto.getName().isBlank() || dto.getName().trim().length() > 100 ||
            (dto.getPhone() != null && dto.getPhone().trim().length() > 20) ||
            dto.getBirthDate() == null) {
            throw new IllegalArgumentException(
                "이름, 전화번호, 생년월일을 확인하세요.");
        }

        String name = dto.getName().trim();
        String phone = normalizePhone(dto.getPhone());
        var changedFields = new ArrayList<String>(3);
        if (!Objects.equals(customer.getName(), name)) changedFields.add("이름");
        if (!Objects.equals(normalizePhone(customer.getPhone()), phone)) changedFields.add("전화번호");
        if (!Objects.equals(customer.getBirthDate(), dto.getBirthDate())) changedFields.add("생년월일");
        if (changedFields.isEmpty()) {
            return new UpdateResult(MaskedCustomerDTO.from(customer), List.of());
        }

        if (approver == null) accessGuard.check(userId, ActionType.EDIT, List.of(customer), reason, dto);
        boolean duplicate =
            customerRepository.existsByNameAndBirthDateAndPhoneAndCustomerIdNotAndDeletedFalse(
                name,
                dto.getBirthDate(),
                phone,
                customerId
            );

        if (duplicate) {
            throw new IllegalArgumentException(
                "이미 등록된 고객입니다.");
        }

        customer.setName(name);
        customer.setBirthDate(dto.getBirthDate());
        customer.setPhone(phone);

        accessLogService.recordAccess(customer, userId, ActionType.EDIT, reason,
            String.join(", ", changedFields), approver);
        return new UpdateResult(MaskedCustomerDTO.from(customer), List.copyOf(changedFields));
    }

    static final class ReplayRejected extends RuntimeException {
        ReplayRejected(String message) { super(message); }
    }

    // Called only inside the administrator review transaction after the request row is locked.
    void executeApproved(Entry entry, int approver) {
        List<Customer> targets = approvedTargets(entry);
        var employee = users.findForUpdate(entry.userId()).orElseThrow();
        if (employee.isRetired()) throw new ReplayRejected("삭제된 직원 계정의 요청입니다.");
        try {
            switch (entry.action()) {
                case CREATE -> create(entry.input().data(), entry.userId(), entry.reason(), approver);
                case EDIT -> edit(targets.get(0), entry.input().data(), entry.userId(), entry.reason(), approver);
                case DELETE -> delete(targets, entry.userId(), entry.reason(), approver);
                case VIEW, DOWNLOAD -> {
                    for (Customer target : targets) {
                        accessLogService.recordAccess(target, entry.userId(), entry.action(), entry.reason(), null, approver);
                    }
                }
            }
        } catch (IllegalArgumentException failure) {
            throw new ReplayRejected(failure.getMessage());
        }
    }

    Object approvedResult(Entry entry) {
        List<Customer> targets = approvedTargets(entry);
        return entry.action() == ActionType.VIEW ? convertToDTO(targets.get(0)) : csvResult(targets);
    }

    private List<Customer> approvedTargets(Entry entry) {
        return entry.input().targets().stream().map(snapshot -> {
            Customer customer = customerRepository.findActiveForUpdate(snapshot.customerId())
                .orElseThrow(() -> new ReplayRejected("대상 고객이 삭제됐거나 존재하지 않습니다."));
            if (customer.getRowVersion() != snapshot.version()) {
                throw new ReplayRejected("요청 이후 고객 정보가 변경되어 실행할 수 없습니다.");
            }
            return customer;
        }).toList();
    }

    public record UpdateResult(MaskedCustomerDTO customer, List<String> changedFields) {}

    private String normalizePhone(String phone) {
        return phone == null || phone.isBlank() ? null : phone.trim();
    }

    // Entity -> DTO 변환
    private CustomerDTO convertToDTO(Customer customer) {
        return CustomerDTO.builder()
            .customerId(customer.getCustomerId())
            .name(customer.getName())
            .birthDate(customer.getBirthDate())
            .phone(customer.getPhone())
            .build();
    }
}
