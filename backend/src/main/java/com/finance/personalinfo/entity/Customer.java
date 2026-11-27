package com.finance.personalinfo.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDate;

@Entity
@Table(name = "Customers", indexes = {
    @Index(name = "idx_name", columnList = "name"),
    @Index(name = "idx_phone", columnList = "phone")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Customer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer customerId;

    @Column(nullable = false, length = 100)
    @JsonIgnore
    private String name;

    @Column(nullable = false)
    @JsonIgnore
    private LocalDate birthDate;

    @Column(length = 20)
    @JsonIgnore
    private String phone;

    @Column(nullable = false)
    private boolean deleted;

    @Version
    @Column(nullable = false)
    private long rowVersion;

}