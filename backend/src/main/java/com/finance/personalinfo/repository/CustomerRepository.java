package com.finance.personalinfo.repository;

import com.finance.personalinfo.entity.Customer;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface CustomerRepository extends JpaRepository<Customer, Integer> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Customer c where c.customerId = :customerId and c.deleted = false")
    Optional<Customer> findActiveForUpdate(@Param("customerId") Integer customerId);

    List<Customer> findByDeletedFalse(Sort sort);

    Optional<Customer> findByCustomerIdAndDeletedFalse(Integer customerId);

    boolean existsByNameAndBirthDateAndPhoneAndDeletedFalse(
        String name,
        LocalDate birthDate,
        String phone
    );

    boolean existsByNameAndBirthDateAndPhoneAndCustomerIdNotAndDeletedFalse(
        String name,
        LocalDate birthDate,
        String phone,
        Integer customerId
    );
}