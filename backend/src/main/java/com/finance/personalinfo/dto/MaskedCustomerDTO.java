package com.finance.personalinfo.dto;

import com.finance.personalinfo.entity.Customer;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record MaskedCustomerDTO(Integer customerId, String name, String birthDate, String phone) {
    private static final Pattern PHONE_NUMBER = Pattern.compile(
        "^(02|0[0-9]{2})[- ]?[0-9]{3,4}[- ]?([0-9]{4})$"
    );

    public static MaskedCustomerDTO from(Customer customer) {
        return new MaskedCustomerDTO(
            customer.getCustomerId(),
            maskName(customer.getName()),
            customer.getBirthDate() == null ? null : customer.getBirthDate().getYear() + "-**-**",
            maskPhone(customer.getPhone())
        );
    }

    private static String maskName(String name) {
        if (name == null || name.isBlank()) {
            return null;
        }
        String trimmed = name.strip();
        int second = trimmed.offsetByCodePoints(0, 1);
        if (second == trimmed.length()) {
            return "*";
        }
        int afterSecond = trimmed.offsetByCodePoints(second, 1);
        return trimmed.substring(0, second) + "*" + trimmed.substring(afterSecond);
    }

    private static String maskPhone(String phone) {
        if (phone == null || phone.isBlank()) {
            return null;
        }
        Matcher match = PHONE_NUMBER.matcher(phone.strip());
        if (!match.matches()) {
            return "****";
        }
        return match.group(1) + "-****-" + match.group(2);
    }
}
