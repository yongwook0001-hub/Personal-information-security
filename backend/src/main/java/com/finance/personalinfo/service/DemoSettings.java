package com.finance.personalinfo.service;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class DemoSettings {
    private final JdbcTemplate jdbc;

    public boolean isOffHoursDemo() {
        return Boolean.TRUE.equals(jdbc.queryForObject(
            "SELECT off_hours_demo FROM AdminSettings WHERE setting_id = 1", Boolean.class));
    }

    public void setOffHoursDemo(boolean enabled) {
        jdbc.update("UPDATE AdminSettings SET off_hours_demo = ? WHERE setting_id = 1", enabled);
    }
}
