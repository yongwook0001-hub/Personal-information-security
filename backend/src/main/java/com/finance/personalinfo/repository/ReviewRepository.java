package com.finance.personalinfo.repository;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.finance.personalinfo.dto.CustomerDTO;
import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.entity.Customer;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
@RequiredArgsConstructor
public class ReviewRepository {
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public record Target(int customerId, long version) {}
    public record Input(List<Target> targets, CustomerDTO data) {}
    public record Entry(int id, int userId, String userName, ActionType action, String rule, String reason,
                        LocalDateTime createdAt, String status, String message,
                        LocalDateTime reviewedAt, LocalDateTime receivedAt, Input input) {}
    private static final String SELECT = """
        SELECT b.*, u.name AS user_name FROM BlockedRequests b JOIN Users u ON u.user_id = b.user_id
        """;
    private final RowMapper<Entry> row = (rs, i) -> new Entry(
        rs.getInt("request_id"), rs.getInt("user_id"), rs.getString("user_name"),
        ActionType.valueOf(rs.getString("action_type")), rs.getString("rule_name"), rs.getString("reason"),
        rs.getObject("created_at", LocalDateTime.class), rs.getString("status"),
        rs.getString("result_message"), rs.getObject("reviewed_at", LocalDateTime.class),
        rs.getObject("received_at", LocalDateTime.class), read(rs.getString("payload")));

    public void add(int userId, ActionType action, List<Customer> customers, CustomerDTO data, String rule,
                    String reason, LocalDateTime now) {
        var targets = customers.stream().map(c -> new Target(c.getCustomerId(), c.getRowVersion())).toList();
        jdbc.update("""
            INSERT INTO BlockedRequests (user_id, action_type, rule_name, reason, created_at, payload)
            VALUES (?, ?, ?, ?, ?, ?)
            """, userId, action.name(), rule, reason, now, write(new Input(targets, data)));
    }

    public List<Entry> pending() {
        return jdbc.query(SELECT + " WHERE b.status = 'PENDING' ORDER BY b.request_id DESC", row);
    }

    public int pendingCount() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM BlockedRequests WHERE status = 'PENDING'", Integer.class);
    }

    public boolean hasPending(int userId) {
        return jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM BlockedRequests WHERE user_id=? AND status='PENDING')",
            Boolean.class, userId);
    }

    public Optional<Entry> lock(int id) {
        return jdbc.query(SELECT + " WHERE b.request_id = ? FOR UPDATE OF b", row, id).stream().findFirst();
    }

    public List<Entry> forEmployee(int userId) {
        return jdbc.query(SELECT + """
            WHERE b.user_id = ? AND b.status <> 'PENDING'
              AND b.reviewed_at >= NOW() - INTERVAL 7 DAY
            ORDER BY b.request_id DESC LIMIT 30
            """, row, userId);
    }

    public void resolve(Entry entry, String status, String message, int admin, LocalDateTime now) {
        jdbc.update("""
            UPDATE BlockedRequests SET status = ?, result_message = ?, reviewed_by = ?, reviewed_at = ?, payload = ?
            WHERE request_id = ?
            """, status, message, admin, now, write(new Input(entry.input().targets(), null)), entry.id());
    }

    public void receive(int id) {
        jdbc.update("UPDATE BlockedRequests SET received_at = CURRENT_TIMESTAMP WHERE request_id = ?", id);
    }

    private Input read(String value) {
        try {
            return json.readValue(value, Input.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("차단 요청 데이터를 읽을 수 없습니다.", e);
        }
    }

    private String write(Input value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("차단 요청 데이터를 저장할 수 없습니다.", e);
        }
    }
}
