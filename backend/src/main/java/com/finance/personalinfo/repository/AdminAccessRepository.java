package com.finance.personalinfo.repository;

import com.finance.personalinfo.entity.AccessLog.ActionType;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

@Repository
public class AdminAccessRepository {
    private static final String JOINS = """
        FROM AccessLogs l JOIN Users u ON l.user_id = u.user_id
        LEFT JOIN Customers c ON l.customer_id = c.customer_id
        LEFT JOIN Users approver ON approver.user_id = l.approved_by
        """;
    private static final String COLUMNS = """
        SELECT l.log_id, l.user_id, u.username, u.name AS user_name,
               l.customer_id, c.name AS customer_name, l.action_type, l.access_reason,
               l.accessed_at, l.changed_fields, l.blocked, l.simulated_off_hours, approver.name AS approved_by_name
        """;
    private static final String ORDER = " ORDER BY l.accessed_at DESC, l.log_id DESC";
    private static final String OFF_HOURS = """
        (l.simulated_off_hours OR WEEKDAY(l.accessed_at) >= 5 OR HOUR(l.accessed_at) < 7 OR HOUR(l.accessed_at) >= 22)
        """;
    private static final RowMapper<Log> LOG = (rs, row) -> new Log(
        rs.getInt("log_id"), rs.getInt("user_id"), rs.getString("username"), rs.getString("user_name"),
        rs.getObject("customer_id", Integer.class), rs.getString("customer_name"),
        ActionType.valueOf(rs.getString("action_type")), rs.getString("access_reason"),
        rs.getObject("accessed_at", LocalDateTime.class),
        rs.getString("changed_fields"), rs.getBoolean("blocked"), rs.getBoolean("simulated_off_hours"), rs.getString("approved_by_name")
    );

    private final NamedParameterJdbcTemplate jdbc;

    public AdminAccessRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Log(
        int logId, int userId, String username, String userName, Integer customerId, String customerName,
        ActionType actionType, String accessReason, LocalDateTime accessedAt,
        String changedFields, boolean blocked, boolean simulatedOffHours, String approvedByName
    ) {}

    public record Filter(Integer userId, Integer customerId, ActionType action, LocalDate from,
                         LocalDate to, String q, Boolean offHours, String logIds) {}
    public record LogPage(List<Log> content, int number, long totalPages, long totalElements) {}

    public LogPage page(Filter filter, int page, int size) {
        var sql = query(filter);
        long count = jdbc.queryForObject("SELECT COUNT(*) " + JOINS + sql.where(), sql.params(), Long.class);
        sql.params().addValue("size", size).addValue("offset", (long) page * size);
        var logs = jdbc.query(COLUMNS + JOINS + sql.where() + ORDER + " LIMIT :size OFFSET :offset",
            sql.params(), LOG);
        return new LogPage(logs, page, (count + size - 1) / size, count);
    }

    public List<Log> export(Filter filter) {
        var sql = query(filter);
        return jdbc.query(COLUMNS + JOINS + sql.where() + ORDER, sql.params(), LOG);
    }

    public List<Log> since(LocalDateTime start) {
        return jdbc.query(COLUMNS + JOINS + " WHERE l.accessed_at >= :start" + ORDER,
            Map.of("start", start), LOG);
    }

    public List<Log> forUser(Integer userId, LocalDateTime start, LocalDateTime end) {
        return jdbc.query(COLUMNS + JOINS + """
             WHERE l.user_id = :userId AND l.accessed_at >= :start AND l.accessed_at <= :end
            """ + ORDER, Map.of("userId", userId, "start", start, "end", end), LOG);
    }

    public Map<Integer, LocalDateTime> lastByUser() {
        var result = new java.util.HashMap<Integer, LocalDateTime>();
        jdbc.query("SELECT user_id, MAX(accessed_at) AS last_at FROM AccessLogs GROUP BY user_id",
            rs -> { result.put(rs.getInt("user_id"), rs.getObject("last_at", LocalDateTime.class)); });
        return result;
    }

    public record CustomerActivity(int customerId, String name, String phone, LocalDate birthDate,
                                   long accessCount7d, long distinctUsers7d, LocalDateTime lastAccessAt) {}

    public List<CustomerActivity> customers(String query, Integer customerId, LocalDateTime start) {
        var params = new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("start", start);
        String where = " WHERE (c.deleted = FALSE OR :includeDeleted = TRUE)";
        params.addValue("includeDeleted", customerId != null);
        if (customerId != null) {
            where += " AND c.customer_id = :id";
            params.addValue("id", customerId);
        }
        if (query != null && !query.isBlank()) {
            where += " AND (LOCATE(:q, c.name) > 0 OR LOCATE(:q, COALESCE(c.phone, '')) > 0"
                + " OR LOCATE(:q, CAST(c.customer_id AS CHAR)) > 0)";
            params.addValue("q", query.strip());
        }
        return jdbc.query("""
            SELECT c.customer_id, c.name, c.phone, c.birth_date,
                COUNT(CASE WHEN l.accessed_at >= :start THEN 1 END) AS access_count,
                COUNT(DISTINCT CASE WHEN l.accessed_at >= :start THEN l.user_id END) AS user_count,
                MAX(l.accessed_at) AS last_at
            FROM Customers c LEFT JOIN AccessLogs l ON l.customer_id = c.customer_id
            """ + where + """
             GROUP BY c.customer_id, c.name, c.phone, c.birth_date
             ORDER BY access_count DESC, c.customer_id
            """, params, (rs, row) -> new CustomerActivity(
                rs.getInt("customer_id"), rs.getString("name"), rs.getString("phone"),
                rs.getObject("birth_date", LocalDate.class), rs.getLong("access_count"),
                rs.getLong("user_count"), rs.getObject("last_at", LocalDateTime.class)
            ));
    }

    private record Query(String where, org.springframework.jdbc.core.namedparam.MapSqlParameterSource params) {}

    private Query query(Filter filter) {
        var where = new StringBuilder(" WHERE 1 = 1");
        var params = new org.springframework.jdbc.core.namedparam.MapSqlParameterSource();
        if (filter.userId() != null) {
            where.append(" AND l.user_id = :userId");
            params.addValue("userId", filter.userId());
        }
        if (filter.customerId() != null) {
            where.append(" AND l.customer_id = :customerId");
            params.addValue("customerId", filter.customerId());
        }
        if (filter.action() != null) {
            where.append(" AND l.action_type = :action");
            params.addValue("action", filter.action().name());
        }
        if (filter.from() != null) {
            where.append(" AND l.accessed_at >= :from");
            params.addValue("from", filter.from().atStartOfDay());
        }
        if (filter.to() != null) {
            where.append(" AND l.accessed_at < :to");
            params.addValue("to", filter.to().plusDays(1).atStartOfDay());
        }
        if (Boolean.TRUE.equals(filter.offHours())) {
            where.append(" AND ").append(OFF_HOURS);
        }
        if (filter.q() != null && !filter.q().isBlank()) {
            where.append("""
                 AND (LOCATE(:q, COALESCE(c.name, '')) > 0 OR LOCATE(:q, u.name) > 0
                      OR LOCATE(:q, COALESCE(l.access_reason, '')) > 0)
                """);
            params.addValue("q", filter.q().strip());
        }
        if (filter.logIds() != null && !filter.logIds().isBlank()) {
            try {
                var ids = Arrays.stream(filter.logIds().split(",")).map(String::strip).map(Integer::valueOf).toList();
                where.append(" AND l.log_id IN (:logIds)");
                params.addValue("logIds", ids);
            } catch (NumberFormatException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "접근 기록 번호를 확인하세요.");
            }
        }
        return new Query(where.toString(), params);
    }
}
