package com.project.limiter.service.impl;

import com.project.limiter.config.AbuseProperties;
import com.project.limiter.exception.AbuseDetectedException;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.model.enums.WatchReason;
import com.project.limiter.model.enums.WatchSubjectType;
import com.project.limiter.model.identity.RequestTraits;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.service.AbuseCounterService;
import com.project.limiter.service.AbuseCounterService.Count;
import com.project.limiter.service.AbuseCounterService.Counter;
import com.project.limiter.service.EmailDomainService;
import com.project.limiter.service.EmailDomainService.Deliverability;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.service.SignupAbuseService;
import com.project.limiter.service.WatchlistService;
import com.project.limiter.utils.IpBucketUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class SignupAbuseServiceImpl implements SignupAbuseService {

    private final AbuseProperties abuseProperties;
    private final AbuseCounterService counterService;
    private final WatchlistService watchlistService;
    private final SignalModeResolver signalModeResolver;
    private final EmailDomainService emailDomainService;
    private final CustomerRepository customerRepository;

    @Override
    public void assess(String email, String normalizedEmail, String deviceKey, RequestTraits traits) {
        SignalMode mode = signalModeResolver.resolve(SignalName.SIGNUP_ABUSE, null, null);
        if (mode == SignalMode.OFF) {
            return;
        }
        AbuseProperties.Signup config = abuseProperties.getSignup();
        String ipRange = IpBucketUtil.bucket(traits.clientIp());

        // 1. Velocity: every attempt counts, so retrying a refused sign-up does not reset anything
        List<Counter> counters = new ArrayList<>(3);
        counters.add(new Counter("abuse:signup:range:" + ipRange, config.getWindow(), config.getMaxPerIpRange()));
        counters.add(new Counter("abuse:signup:device:" + deviceKey, config.getWindow(), config.getMaxPerDevice()));
        if (!traits.deviceSignal().isEmpty()) {
            counters.add(new Counter("abuse:signup:signal:" + traits.deviceSignal(), config.getWindow(), config.getMaxPerDeviceSignal()));
        }
        Count velocity = null;
        for (Count count : counterService.increment(counters)) {
            if (!count.exceeded()) {
                continue;
            }
            String key = count.counter().key();
            if (key.startsWith("abuse:signup:range:")) {
                watchlistService.mark(WatchSubjectType.IP_RANGE, ipRange, WatchReason.SIGNUP_VELOCITY);
            } else if (key.startsWith("abuse:signup:device:")) {
                watchlistService.mark(WatchSubjectType.DEVICE, deviceKey, WatchReason.SIGNUP_VELOCITY);
            } else {
                watchlistService.mark(WatchSubjectType.DEVICE_SIGNAL, traits.deviceSignal(), WatchReason.SIGNUP_VELOCITY);
            }
            if (velocity == null || count.windowRemainingMs() > velocity.windowRemainingMs()) {
                velocity = count;
            }
        }

        // 2. Email: disposable domain, undeliverable domain, alias of an existing account
        String domain = emailDomainService.domainOf(email);
        WatchReason emailReason = null;
        String emailMessage = null;
        if (emailDomainService.isDisposable(domain)) {
            emailReason = WatchReason.DISPOSABLE_EMAIL;
            emailMessage = "Disposable email addresses cannot be used. Sign up with a permanent address.";
        } else if (emailDomainService.deliverability(domain) == Deliverability.UNDELIVERABLE) {
            emailReason = WatchReason.UNDELIVERABLE_EMAIL;
            emailMessage = "This email domain cannot receive mail. Check the address.";
        } else if (customerRepository.existsByNormalizedEmail(normalizedEmail)) {
            emailReason = WatchReason.EMAIL_ALIAS;
            emailMessage = "An account already exists for this email address.";
        }
        if (emailReason != null) {
            watchlistService.mark(WatchSubjectType.EMAIL_DOMAIN, domain, emailReason);
            watchlistService.mark(WatchSubjectType.DEVICE, deviceKey, emailReason);
        }

        if (mode != SignalMode.ENFORCE) {
            return;
        }
        if (emailReason != null) {
            throw new AbuseDetectedException(emailMessage, HttpStatus.BAD_REQUEST, null, emailReason.name());
        }
        if (velocity != null) {
            throw new AbuseDetectedException("Too many sign-ups from this device or network. Try again later.",
                    HttpStatus.TOO_MANY_REQUESTS, Math.max(1L, (long) Math.ceil(velocity.windowRemainingMs() / 1000.0)),
                    WatchReason.SIGNUP_VELOCITY.name());
        }
    }

    @Override
    public void recordDeviceLimit(String deviceKey) {
        watchlistService.mark(WatchSubjectType.DEVICE, deviceKey, WatchReason.SIGNUP_DEVICE_LIMIT);
    }
}
