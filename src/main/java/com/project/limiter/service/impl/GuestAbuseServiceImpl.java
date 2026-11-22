package com.project.limiter.service.impl;

import com.project.limiter.config.AbuseProperties;
import com.project.limiter.exception.AbuseDetectedException;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.model.enums.WatchReason;
import com.project.limiter.model.enums.WatchSubjectType;
import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.model.identity.GuestIdentity.TokenAnomaly;
import com.project.limiter.model.identity.RequestTraits;
import com.project.limiter.service.AbuseCounterService;
import com.project.limiter.service.AbuseCounterService.Count;
import com.project.limiter.service.AbuseCounterService.Counter;
import com.project.limiter.service.GuestAbuseService;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.service.WatchlistService;
import com.project.limiter.utils.IpBucketUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class GuestAbuseServiceImpl implements GuestAbuseService {

    private final AbuseProperties abuseProperties;
    private final AbuseCounterService counterService;
    private final WatchlistService watchlistService;
    private final SignalModeResolver signalModeResolver;

    @Override
    public void assess(GuestIdentity guest, RequestTraits traits) {
        SignalMode tamperMode = signalModeResolver.resolve(SignalName.TOKEN_TAMPERING, null, null);
        SignalMode churnMode = signalModeResolver.resolve(SignalName.IDENTITY_CHURN, null, null);
        String ipRange = IpBucketUtil.bucket(traits.clientIp());

        // Watch-only observations: legitimate causes exist (two tabs racing, a browser update), so they never block
        if (guest.copiesDisagree()) {
            watchlistService.mark(WatchSubjectType.DEVICE, guest.deviceKey(), WatchReason.TOKEN_COPIES_DISAGREE);
        }
        if (guest.foreignDevice()) {
            watchlistService.mark(WatchSubjectType.GUEST, guest.guestId(), WatchReason.TOKEN_FOREIGN_DEVICE);
        }

        List<Counter> counters = new ArrayList<>(4);
        boolean tampered = guest.anomaly() != TokenAnomaly.NONE && tamperMode != SignalMode.OFF;
        if (tampered) {
            AbuseProperties.Tampering t = abuseProperties.getTampering();
            counters.add(new Counter("abuse:tamper:device:" + guest.deviceKey(), t.getWindow(), t.getMaxPerDevice()));
        }
        boolean countChurn = guest.newIdentity() && churnMode != SignalMode.OFF;
        if (countChurn) {
            AbuseProperties.Churn c = abuseProperties.getChurn();
            counters.add(new Counter("abuse:churn:device:" + guest.deviceKey(), c.getWindow(), c.getMaxPerDevice()));
            counters.add(new Counter("abuse:churn:range:" + ipRange, c.getWindow(), c.getMaxPerIpRange()));
            if (!traits.deviceSignal().isEmpty()) {
                counters.add(new Counter("abuse:churn:signal:" + traits.deviceSignal(), c.getWindow(), c.getMaxPerDeviceSignal()));
            }
        }
        if (counters.isEmpty()) {
            return;
        }

        List<Count> counts = counterService.increment(counters);
        int index = 0;
        Count tamperCount = null;
        if (tampered && counts.size() > index) {
            tamperCount = counts.get(index++);
            watchlistService.mark(WatchSubjectType.DEVICE, guest.deviceKey(),
                    guest.anomaly() == TokenAnomaly.TAMPERED ? WatchReason.TOKEN_TAMPERED : WatchReason.TOKEN_MALFORMED);
        }
        Count churnExceeded = null;
        for (; index < counts.size(); index++) {
            Count count = counts.get(index);
            if (!count.exceeded()) {
                continue;
            }
            String key = count.counter().key();
            if (key.startsWith("abuse:churn:device:")) {
                watchlistService.mark(WatchSubjectType.DEVICE, guest.deviceKey(), WatchReason.IDENTITY_CHURN);
            } else if (key.startsWith("abuse:churn:range:")) {
                watchlistService.mark(WatchSubjectType.IP_RANGE, ipRange, WatchReason.IDENTITY_CHURN);
            } else {
                watchlistService.mark(WatchSubjectType.DEVICE_SIGNAL, traits.deviceSignal(), WatchReason.IDENTITY_CHURN);
            }
            if (churnExceeded == null || count.windowRemainingMs() > churnExceeded.windowRemainingMs()) {
                churnExceeded = count;
            }
        }

        if (tamperCount != null && tamperCount.exceeded() && tamperMode == SignalMode.ENFORCE) {
            throw new AbuseDetectedException("Repeated invalid visitor tokens from this device. Try again later.",
                    HttpStatus.TOO_MANY_REQUESTS, retryAfter(tamperCount), SignalName.TOKEN_TAMPERING.name());
        }
        if (churnExceeded != null && churnMode == SignalMode.ENFORCE) {
            throw new AbuseDetectedException("Too many new visitor sessions from this device or network. Try again later.",
                    HttpStatus.TOO_MANY_REQUESTS, retryAfter(churnExceeded), SignalName.IDENTITY_CHURN.name());
        }
    }

    private static long retryAfter(Count count) {
        return Math.max(1L, (long) Math.ceil(count.windowRemainingMs() / 1000.0));
    }
}
