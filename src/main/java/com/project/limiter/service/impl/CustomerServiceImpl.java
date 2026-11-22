package com.project.limiter.service.impl;

import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.config.ProtectionProperties;
import com.project.limiter.dto.request.UpdateCustomerRequest;
import com.project.limiter.dto.response.ProtectionSettingsResponse;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.exception.EmailAlreadyExistException;
import com.project.limiter.exception.UserNotFoundException;
import com.project.limiter.model.Customer;
import com.project.limiter.model.enums.CustomerAccountStatus;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.model.protection.TenantProtection;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.service.CustomerService;
import com.project.limiter.service.EmailDomainService;
import com.project.limiter.service.SensitiveRouteRegistry;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.service.PolicyTemplateSupport;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.EnumMap;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class CustomerServiceImpl implements CustomerService {

    private final CustomerRepository customerRepository;
    private final ProtectionProperties protectionProperties;
    private final SensitiveRouteRegistry sensitiveRouteRegistry;
    private final TenantProtectionCacheService tenantProtectionCacheService;
    private final PolicyTemplateSupport policyTemplateSupport;
    private final EmailDomainService emailDomainService;

    @Override
    public CustomerResponse getCustomerProfile(UUID id) {
        log.info("Fetching customer profile for ID: {}", id);
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new UserNotFoundException("Customer not found with ID: " + id));

        return EntityMapper.toCustomerResponse(customer);
    }

    @Override
    public CustomerResponse updateCustomer(UUID id, UpdateCustomerRequest request) {
        log.info("Updating customer profile for ID: {}", id);
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new UserNotFoundException("Customer not found with ID: " + id));

        if (!customer.getEmail().equalsIgnoreCase(request.getEmail())) {
            if (customerRepository.findByEmail(request.getEmail()).isPresent()) {
                throw new EmailAlreadyExistException("Email " + request.getEmail() + " is already taken");
            }
        }

        customer.setName(request.getName());
        customer.setEmail(request.getEmail());
        customer.setNormalizedEmail(emailDomainService.normalize(request.getEmail()));
        customer.markUpdatedAt();
        Customer savedCustomer = customerRepository.save(customer);
        return EntityMapper.toCustomerResponse(savedCustomer);
    }

    @Override
    public void deleteCustomer(UUID id) {
        log.info("Soft-deleting customer account for ID: {}", id);
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new UserNotFoundException("Customer not found with ID: " + id));

        customer.setStatus(CustomerAccountStatus.TERMINATED);
        customer.markUpdatedAt();
        customerRepository.save(customer);
    }

    @Override
    public ProtectionSettingsResponse getProtectionSettings(UUID id) {
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new UserNotFoundException("Customer not found with ID: " + id));
        return toProtectionSettings(customer.getProtection());
    }

    @Override
    public ProtectionSettingsResponse updateProtectionSettings(UUID id, TenantProtection protection) {
        log.info("Updating protection settings for customer ID: {}", id);
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new UserNotFoundException("Customer not found with ID: " + id));
        TenantProtection updated = protection != null ? protection : new TenantProtection();
        if (updated.getSignalModes() == null) {
            updated.setSignalModes(new EnumMap<>(SignalName.class));
        }
        SignalName.requireTenantScope(updated.getSignalModes());
        if (updated.getDefaultPolicyTemplate() != null) {
            policyTemplateSupport.validate(updated.getDefaultPolicyTemplate(), "defaultPolicyTemplate");
        }
        customer.setProtection(updated);
        customer.markUpdatedAt();
        customerRepository.save(customer);
        tenantProtectionCacheService.evict(id);
        return toProtectionSettings(updated);
    }

    private ProtectionSettingsResponse toProtectionSettings(TenantProtection protection) {
        Map<SignalName, SignalMode> tenantModes = new EnumMap<>(SignalName.class);
        if (protection != null && protection.getSignalModes() != null) {
            tenantModes.putAll(protection.getSignalModes());
        }
        Map<SignalName, SignalMode> defaults = new EnumMap<>(SignalName.class);
        protectionProperties.getSignalDefaults().forEach((signal, mode) -> {
            if (signal.scope() == SignalName.Scope.TENANT) {
                defaults.put(signal, mode);
            }
        });
        Map<SignalName, SignalMode> effective = new EnumMap<>(SignalName.class);
        for (SignalName signal : SignalName.values()) {
            if (signal.scope() != SignalName.Scope.TENANT) {
                continue;
            }
            effective.put(signal, tenantModes.getOrDefault(signal, defaults.getOrDefault(signal, SignalMode.OFF)));
        }
        return ProtectionSettingsResponse.builder()
                .signalModes(tenantModes)
                .globalDefaults(defaults)
                .effectiveModes(effective)
                .sensitiveRoutes(sensitiveRouteRegistry.entries())
                .deviceSignals(protection != null && Boolean.TRUE.equals(protection.getDeviceSignals()))
                .autoCreatePolicies(protection != null && Boolean.TRUE.equals(protection.getAutoCreatePolicies()))
                .defaultPolicyTemplate(protection != null ? protection.getDefaultPolicyTemplate() : null)
                .serverDefaultPolicyTemplate(PolicyTemplateSupport.serverDefault())
                .build();
    }
}
