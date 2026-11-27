package com.finance.personalinfo.service;

import com.finance.personalinfo.entity.AccessLog.ActionType;
import com.finance.personalinfo.repository.AdminAccessRepository.Log;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

final class AccessRisk {
    private AccessRisk() {}

    record Rule(String label, int weight, String desc) {}
    record Alert(String rule, String label, String description, int count, String detail,
                 LocalDateTime firstAt, LocalDateTime lastAt, List<Integer> logIds) {}
    record Analysis(Map<String, Integer> flags, List<Alert> alerts, int riskScore, int[] hourly) {}

    static final String EXCESSIVE = "excessive_access";
    static final String OFF_HOURS = "abnormal_time";
    static final String RAPID = "rapid_access";
    static final String DOWNLOAD = "bulk_download";
    static final String DELETE = "mass_deletion";

    private static final int DAILY_LIMIT = 10;
    private static final int RAPID_MINUTES = 1;
    private static final int RAPID_LIMIT = 3;
    private static final int DOWNLOAD_LIMIT = 2;
    private static final int DELETE_MINUTES = 2;
    private static final int DELETE_LIMIT = 2;

    static final Map<String, Rule> RULES = Map.of(
        EXCESSIVE, new Rule("일일 과다 접근", 20, "하루 " + DAILY_LIMIT + "건 이상 접근"),
        OFF_HOURS, new Rule("업무시간 외 접근", 15, "업무시간 외 또는 주말 접근"),
        RAPID, new Rule("단시간 연속 조회", 25, RAPID_MINUTES + "분 안에 " + RAPID_LIMIT + "건 이상 접근"),
        DOWNLOAD, new Rule("대량 다운로드", 30, "하루 " + DOWNLOAD_LIMIT + "건 이상 다운로드"),
        DELETE, new Rule("반복 고객 삭제", 35, DELETE_MINUTES + "분 안에 " + DELETE_LIMIT + "건 이상 삭제 시도")
    );

    static boolean offHours(LocalDateTime time) {
        return time.getDayOfWeek().getValue() >= 6 || time.getHour() < 7 || time.getHour() >= 22;
    }

    static boolean offHours(Log log) {
        return log.simulatedOffHours() || offHours(log.accessedAt());
    }

    static String blockingRule(List<Log> logs, ActionType action, int requested, LocalDateTime now) {
        if (offHours(now)) return OFF_HOURS;
        var allowed = logs.stream().filter(log -> !log.blocked()).toList();
        var today = allowed.stream().filter(log -> log.accessedAt().toLocalDate().equals(now.toLocalDate())).toList();
        if (today.size() + requested >= DAILY_LIMIT) return EXCESSIVE;
        if (allowed.stream().filter(log -> !log.accessedAt().isBefore(now.minusMinutes(RAPID_MINUTES))).count() + requested >= RAPID_LIMIT) {
            return RAPID;
        }
        if (action == ActionType.DOWNLOAD &&
            today.stream().filter(log -> log.actionType() == action).count() + requested >= DOWNLOAD_LIMIT) return DOWNLOAD;
        if (action == ActionType.DELETE && allowed.stream().filter(log -> log.actionType() == action &&
            !log.accessedAt().isBefore(now.minusMinutes(DELETE_MINUTES))).count() + requested >= DELETE_LIMIT) return DELETE;
        return null;
    }

    static Analysis analyze(List<Log> logs) {
        var sorted = logs.stream().sorted(Comparator.comparing(Log::accessedAt).thenComparing(Log::logId)).toList();
        var days = sorted.stream().collect(Collectors.groupingBy(log -> log.accessedAt().toLocalDate(),
            LinkedHashMap::new, Collectors.toList())).values();
        var alerts = new ArrayList<Alert>();
        var hourly = new int[24];
        sorted.forEach(log -> hourly[log.accessedAt().getHour()]++);
        add(alerts, EXCESSIVE, days.stream().filter(day -> day.size() >= DAILY_LIMIT).toList());
        add(alerts, OFF_HOURS, sorted.stream().filter(AccessRisk::offHours).map(List::of).toList());
        add(alerts, RAPID, bursts(sorted, RAPID_MINUTES, RAPID_LIMIT));
        add(alerts, DOWNLOAD, days.stream().map(day -> actions(day, ActionType.DOWNLOAD))
            .filter(day -> day.size() >= DOWNLOAD_LIMIT).toList());
        add(alerts, DELETE, bursts(actions(sorted, ActionType.DELETE), DELETE_MINUTES, DELETE_LIMIT));
        var flags = new LinkedHashMap<String, Integer>();
        int score = 0;
        for (Alert alert : alerts) {
            flags.put(alert.rule(), alert.count());
            score += RULES.get(alert.rule()).weight() + Math.min(10, alert.count() - 1);
        }
        return new Analysis(flags, alerts, Math.min(100, score), hourly);
    }

    private static List<Log> actions(List<Log> logs, ActionType type) {
        return logs.stream().filter(log -> log.actionType() == type).toList();
    }

    private static List<List<Log>> bursts(List<Log> logs, int minutes, int threshold) {
        var groups = new ArrayList<List<Log>>();
        for (int first = 0, end = 0; first < logs.size();) {
            var cutoff = logs.get(first).accessedAt().plusMinutes(minutes);
            end = Math.max(end, first + 1);
            while (end < logs.size() && !logs.get(end).accessedAt().isAfter(cutoff)) end++;
            if (end - first >= threshold) {
                groups.add(logs.subList(first, end));
                first = end;
            } else {
                first++;
            }
        }
        return groups;
    }

    private static void add(List<Alert> alerts, String key, List<List<Log>> groups) {
        if (groups.isEmpty()) return;
        Rule rule = RULES.get(key);
        var logs = groups.stream().flatMap(List::stream).toList();
        alerts.add(new Alert(key, rule.label(), rule.desc(), groups.size(),
            rule.desc() + " · " + groups.size() + "회 감지", logs.get(0).accessedAt(),
            logs.get(logs.size() - 1).accessedAt(), logs.stream().limit(50).map(Log::logId).toList()));
    }
}
