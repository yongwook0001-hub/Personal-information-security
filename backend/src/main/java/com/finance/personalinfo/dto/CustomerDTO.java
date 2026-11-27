package com.finance.personalinfo.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;
import java.time.LocalDate;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CustomerDTO {
    private Integer customerId;
    private String name;
    private LocalDate birthDate;
    private String phone;
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String reason;
}