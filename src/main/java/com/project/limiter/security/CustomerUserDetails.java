package com.project.limiter.security;

import com.project.limiter.model.Customer;
import com.project.limiter.model.enums.CustomerAccountStatus;
import lombok.Getter;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;
import java.util.Collections;
import java.util.UUID;

@Getter
public class CustomerUserDetails implements UserDetails {

    private final Customer customer;
    /** Set when the request was authenticated with a MANAGE-scoped API key instead of a session. */
    private final String apiKeyPrefix;

    public CustomerUserDetails(Customer customer) {
        this(customer, null);
    }

    public CustomerUserDetails(Customer customer, String apiKeyPrefix) {
        this.customer = customer;
        this.apiKeyPrefix = apiKeyPrefix;
    }

    /** Who performs the current action, for createdBy / audit fields: the user email or key:<prefix>. */
    public String actorName() {
        return apiKeyPrefix != null ? "key:" + apiKeyPrefix : customer.getEmail();
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return Collections.singletonList(new SimpleGrantedAuthority("ROLE_CUSTOMER"));
    }

    @Override
    public String getPassword() {
        return customer.getPassword();
    }

    @Override
    public String getUsername() {
        return customer.getEmail();
    }

    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    public boolean isAccountNonLocked() {
        return customer.getStatus() != CustomerAccountStatus.TERMINATED
                && customer.getStatus() != CustomerAccountStatus.SUSPENDED;
    }

    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    public boolean isEnabled() {
        return customer.getStatus() == CustomerAccountStatus.ACTIVE;
    }
}
