package com.project.limiter.service;

import com.project.limiter.dto.response.ProtectionSettingsResponse;
import com.project.limiter.model.protection.TenantProtection;

import com.project.limiter.dto.request.UpdateCustomerRequest;
import com.project.limiter.dto.response.CustomerResponse;

import java.util.UUID;

public interface CustomerService {

    CustomerResponse getCustomerProfile(UUID id);

    CustomerResponse updateCustomer(UUID id, UpdateCustomerRequest request);

    void deleteCustomer(UUID id);

    /** Tenant signal modes, global defaults, effective modes and the sensitive route registry. */
    ProtectionSettingsResponse getProtectionSettings(UUID id);

    /** Replaces the tenant's signal modes; takes effect without a deploy (cache evicted on this instance). */
    ProtectionSettingsResponse updateProtectionSettings(UUID id, TenantProtection protection);
}
